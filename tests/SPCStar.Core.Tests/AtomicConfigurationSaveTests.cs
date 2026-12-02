using System.Text.Json;
using Microsoft.Data.Sqlite;
using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class AtomicConfigurationSaveTests : IDisposable
{
    private readonly string path = Path.Combine(Path.GetTempPath(), $"spc-config-{Guid.NewGuid():N}.db");
    private readonly SqliteBackedSpcRepository repository;
    public AtomicConfigurationSaveTests()
    {
        repository = new(path);
        SeedData.SeedSecurity(repository);
        Assert.True(new SetupManagementService(repository).UpsertUser(new("test-operator", "original-password", [RoleNames.Operator])).Succeeded);
        repository.Resources.Add(new() { ResourceId="Test machine", Description="Original" });
        repository.Parts.Add(new() { PartNum="Test part", Description="Original" });
        repository.SaveChanges();
    }

    private static string State(ISpcRepository repo) => JsonSerializer.Serialize(repo, typeof(ISpcRepository));
    private static ServiceResult Change(ISpcRepository repo, ConfigurationArea area)
    {
        var history = new ChangeHistoryService(repo);
        var before = history.Capture();
        if (area==ConfigurationArea.Users)
        {
            var user = repo.Users.Single(u=>u.UserName=="test-operator");
            user.Shift="5 Day";
            var (hash,salt)=PasswordHasher.HashPassword("changed-password");
            user.PasswordHash=hash;user.PasswordSalt=salt;
            user.Roles.Clear(); user.Roles.Add(repo.Roles.Single(r=>r.Name==RoleNames.LineTech));
        }
        if (area==ConfigurationArea.Machines) repo.Resources.Single().Description="Changed";
        if (area==ConfigurationArea.Rules) repo.Settings.CustomDriftRule.Name="Changed rule";
        history.RecordSaved(before,"tester","Configuration test");
        return ServiceResult.Ok();
    }

    [Theory]
    [InlineData(ConfigurationArea.Users)]
    [InlineData(ConfigurationArea.Machines)]
    [InlineData(ConfigurationArea.Rules)]
    public void DatabaseFailureLeavesConfigurationAndHistoryUnchangedIncludingLaterSaves(ConfigurationArea area)
    {
        var before=State(repository);
        using var connection=new SqliteConnection($"Data Source={path};Pooling=False");
        connection.Open();
        using var command=connection.CreateCommand();
        command.CommandText="CREATE TRIGGER reject_test_save BEFORE UPDATE ON repository_snapshots BEGIN SELECT RAISE(ABORT, 'Test failure'); END;";
        command.ExecuteNonQuery();
        Assert.Throws<SqliteException>(()=>repository.SaveConfiguration(area, staged=>Change(staged,area)));
        Assert.Equal(before,State(repository));
        Assert.Equal(before,State(new SqliteBackedSpcRepository(path)));
        Assert.True(new CredentialService(repository).ValidateCredential("test-operator","original-password"));
        command.CommandText="DROP TRIGGER reject_test_save;";command.ExecuteNonQuery();
        repository.SaveChanges();
        Assert.Equal(before,State(new SqliteBackedSpcRepository(path)));
    }

    [Theory]
    [InlineData(ConfigurationArea.Users)]
    [InlineData(ConfigurationArea.Machines)]
    [InlineData(ConfigurationArea.Rules)]
    public void RejectedValidationAndThrownCallbacksPublishNothing(ConfigurationArea area)
    {
        var before=State(repository);
        Assert.False(repository.SaveConfiguration(area, staged=>{
            Change(staged,area);return ServiceResult.Fail("Later validation failed");
        }).Succeeded);
        Assert.Throws<InvalidOperationException>(()=>repository.SaveConfiguration(area, staged=>{
            Change(staged,area);throw new InvalidOperationException("Later step failed");
        }));
        Assert.Equal(before,State(repository));
        Assert.Equal(before,State(new SqliteBackedSpcRepository(path)));
    }

    [Theory]
    [InlineData(ConfigurationArea.Users)]
    [InlineData(ConfigurationArea.Machines)]
    [InlineData(ConfigurationArea.Rules)]
    public void SuccessfulSaveCommitsWithHistoryAndPreservesUnrelatedData(ConfigurationArea area)
    {
        var part=repository.Parts.Single();
        var machine=repository.Resources.Single();
        var users=JsonSerializer.Serialize(repository.Users);
        var settings=JsonSerializer.Serialize(repository.Settings);
        Assert.True(repository.SaveConfiguration(area, staged=>Change(staged,area)).Succeeded);
        Assert.Single(repository.ChangeHistory);
        Assert.Equal(State(repository),State(new SqliteBackedSpcRepository(path)));
        Assert.Same(part,repository.Parts.Single());
        if(area!=ConfigurationArea.Machines) Assert.Same(machine,repository.Resources.Single());
        if(area!=ConfigurationArea.Users) Assert.Equal(users,JsonSerializer.Serialize(repository.Users));
        if(area!=ConfigurationArea.Rules) Assert.Equal(settings,JsonSerializer.Serialize(repository.Settings));
        if(area==ConfigurationArea.Users)
        {
            var user=repository.Users.Single(u=>u.UserName=="test-operator");
            Assert.Same(repository.Roles.Single(r=>r.Name==RoleNames.LineTech),Assert.Single(user.Roles));
            Assert.True(new CredentialService(repository).ValidateCredential(user.UserName,"changed-password"));
        }
    }

    [Fact]
    public void FailedPasswordSaveDoesNotInvalidateExistingSession()
    {
        var credentials=new CredentialService(repository);
        var auth=new AuthSessionService(repository,credentials);
        var login=auth.Login(new("test-operator","original-password"));
        Assert.True(login.Succeeded);
        Assert.False(repository.SaveConfiguration(ConfigurationArea.Users, staged=>{
            Assert.True(new AuthSessionService(staged,new CredentialService(staged)).ChangePassword(
                new("test-operator","original-password","changed-password","changed-password")).Succeeded);
            return ServiceResult.Fail("Rejected");
        }).Succeeded);
        Assert.True(auth.ValidateSession("test-operator",login.Value!.SessionToken));
        Assert.True(repository.SaveConfiguration(ConfigurationArea.Users, staged=>
            new AuthSessionService(staged,new CredentialService(staged)).ChangePassword(
                new("test-operator","original-password","changed-password","changed-password"))).Succeeded);
        Assert.False(auth.ValidateSession("test-operator",login.Value.SessionToken));
    }

    [Theory]
    [InlineData(ConfigurationArea.Users)]
    [InlineData(ConfigurationArea.Machines)]
    [InlineData(ConfigurationArea.Rules)]
    public void JsonProviderAlsoRejectsPartialEditsAndCommitsValidChanges(ConfigurationArea area)
    {
        var jsonPath=path+".json";
        try
        {
            var file=new FileBackedSpcRepository(jsonPath);
            SeedData.SeedSecurity(file);
            Assert.True(new SetupManagementService(file).UpsertUser(new("test-operator","original-password",[RoleNames.Operator])).Succeeded);
            file.Resources.Add(new(){ResourceId="Test machine",Description="Original"});
            file.SaveChanges();
            var before=State(file);
            Assert.False(file.SaveConfiguration(area,staged=>{
                Change(staged,area);return ServiceResult.Fail("Rejected");
            }).Succeeded);
            Assert.Equal(before,State(file));
            Assert.Equal(before,State(new FileBackedSpcRepository(jsonPath)));
            Assert.True(file.SaveConfiguration(area,staged=>Change(staged,area)).Succeeded);
            Assert.Single(file.ChangeHistory);
            Assert.Equal(State(file),State(new FileBackedSpcRepository(jsonPath)));
        }
        finally { File.Delete(jsonPath);File.Delete(jsonPath+".tmp"); }
    }

    [Fact]
    public async Task SavingUsersDoesNotEmptyOrInvalidateActiveReadersLists()
    {
        var permissions=new PermissionService(repository);
        var oldUsers=repository.Users;
        var oldRoles=repository.Roles;
        var oldUserCount=oldUsers.Count;
        using var started=new ManualResetEventSlim();
        var stop=0;
        var failures=0;
        long reads=0;
        var reader=Task.Run(()=>{
            started.Set();
            while(Volatile.Read(ref stop)==0)
            {
                try
                {
                    if(!permissions.UserHasPermission("test-operator",PermissionNames.CanEnterInspections))Interlocked.Increment(ref failures);
                    if(oldUsers.Count!=oldUserCount || oldRoles.Count==0)Interlocked.Increment(ref failures);
                }
                catch(Exception){Interlocked.Increment(ref failures);}
                Interlocked.Increment(ref reads);
            }
        });
        started.Wait();
        try
        {
            for(var i=0;i<100;i++)Assert.True(repository.SaveConfiguration(ConfigurationArea.Users,staged=>{
                staged.Users.Single(u=>u.UserName=="test-operator").Shift=i.ToString();return ServiceResult.Ok();
            }).Succeeded);
        }
        finally{Volatile.Write(ref stop,1);await reader;}
        Assert.True(reads>0);
        Assert.Equal(0,failures);
        Assert.Equal(oldUserCount,oldUsers.Count);
    }

    public void Dispose()
    {
        foreach(var suffix in new[]{"","-wal","-shm"})File.Delete(path+suffix);
    }
}
