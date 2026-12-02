using System.Text.Json;
using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class UserMaintenanceTests
{
    private static MaintenanceUser Input(string name, string role, string password = "local-password")
    {
        var (hash, salt) = PasswordHasher.HashPassword(password);
        return new(name, [role], "5 Day", ["General Production"], hash, salt);
    }

    [Fact]
    public void MergePreservesPilotPasswordsIdsAndPilotOnlyAccountsAndAddsNewUsers()
    {
        var repository = new InMemorySpcRepository();
        SeedData.SeedSecurity(repository);
        var setup = new SetupManagementService(repository);
        Assert.True(setup.UpsertUser(new("existing", "pilot-password", [RoleNames.Operator])).Succeeded);
        Assert.True(setup.UpsertUser(new("pilot-only", "pilot-only-password", [RoleNames.LineTech])).Succeeded);
        var existing = repository.Users.Single(u => u.UserName == "existing");
        var id = existing.Id;
        var hash = existing.PasswordHash;
        var salt = existing.PasswordSalt;
        var untouched = JsonSerializer.Serialize(repository.Users.Single(u => u.UserName == "pilot-only"));
        var payload = new UserMaintenanceManifest(1,
            [Input("EXISTING", RoleNames.QAReadOnly), Input("new-user", RoleNames.QA, "new-user-password")]);
        var service = new UserMaintenanceService(repository);
        var result = service.Merge(payload, "Windows updater");
        Assert.True(result.Succeeded);
        Assert.Equal(new UserMaintenanceResult(1, 1), result.Value);
        Assert.Equal(id, existing.Id);
        Assert.Equal(hash, existing.PasswordHash);
        Assert.Equal(salt, existing.PasswordSalt);
        Assert.Equal(RoleNames.QAReadOnly, Assert.Single(existing.Roles).Name);
        Assert.Equal("5 Day", existing.Shift);
        Assert.Equal("General Production", Assert.Single(existing.ProductGroups));
        Assert.Equal(untouched, JsonSerializer.Serialize(repository.Users.Single(u => u.UserName == "pilot-only")));
        var credential = new CredentialService(repository);
        Assert.True(credential.ValidateCredential("existing", "pilot-password"));
        Assert.False(credential.ValidateCredential("existing", "local-password"));
        Assert.True(credential.ValidateCredential("new-user", "new-user-password"));
        var count = repository.Users.Count;
        Assert.True(service.Merge(payload, "Windows updater").Succeeded);
        Assert.Equal(count, repository.Users.Count);
        Assert.Equal(hash, existing.PasswordHash);
        Assert.All(repository.ChangeHistory, entry => Assert.Empty(entry.Changes));
        Assert.DoesNotContain("PasswordHash", JsonSerializer.Serialize(repository.ChangeHistory));
    }

    [Theory]
    [InlineData("unknown")]
    [InlineData("duplicate")]
    [InlineData("credentials")]
    [InlineData("manager")]
    public void InvalidInputChangesNothing(string failure)
    {
        var repository = new InMemorySpcRepository();
        SeedData.SeedSecurity(repository);
        var before = JsonSerializer.Serialize(repository);
        var user = Input("new-user", RoleNames.Operator);
        var users = failure switch
        {
            "unknown" => new[] { user with { Roles = ["InvalidRole"] } },
            "duplicate" => new[] { user, user with { UserName = "NEW-USER" } },
            "credentials" => new[] { user with { PasswordHash = "invalid" } },
            _ => new[] { user with { UserName = "Archon" } }
        };
        Assert.False(new UserMaintenanceService(repository).Merge(new(1, users), "Windows updater").Succeeded);
        Assert.Equal(before, JsonSerializer.Serialize(repository));
    }

    [Fact]
    public void ExistingUserDoesNotRequireOrReplaceIncomingPassword()
    {
        var repository = new InMemorySpcRepository();
        SeedData.SeedSecurity(repository);
        var hash = repository.Users[0].PasswordHash;
        var result = new UserMaintenanceService(repository).Merge(new(1,
            [Input("Archon", RoleNames.GOD) with { PasswordHash = null, PasswordSalt = null }]), "Windows updater");
        Assert.True(result.Succeeded);
        Assert.Equal(hash, repository.Users[0].PasswordHash);
    }

    [Fact]
    public void InvalidUserInputPreventsWorkbookImportAndDatabaseSave()
    {
        var repository = new InMemorySpcRepository();
        SeedData.SeedSecurity(repository);
        var before = JsonSerializer.Serialize(repository);
        var path = Path.Combine(Path.GetTempPath(), $"spc-users-{Guid.NewGuid():N}.json");
        try
        {
            File.WriteAllText(path, JsonSerializer.Serialize(new UserMaintenanceManifest(1,
                [Input("new-user", "InvalidRole")])));
            var result = new SetupWorkbookMaintenanceService(repository, new NoSave())
                .Apply("not-opened.xlsx", "Windows updater", path);
            Assert.False(result.Succeeded);
            Assert.Equal(before, JsonSerializer.Serialize(repository));
        }
        finally { File.Delete(path); }
    }

    private sealed class NoSave : IRepositoryPersistence
    {
        public string StoragePath => "unused";
        public void SaveChanges() => throw new InvalidOperationException("Must not save invalid input");
        public void BackupTo(string path) => throw new NotSupportedException();
        public void RestoreFrom(string path) => throw new NotSupportedException();
    }
}
