using System.Text.Json;
using Microsoft.Data.Sqlite;
using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class AtomicOperationalSaveTests : IDisposable
{
    private readonly string path=Path.Combine(Path.GetTempPath(),$"spc-ops-{Guid.NewGuid():N}.db");
    private readonly SqliteBackedSpcRepository repo;
    public AtomicOperationalSaveTests()
    {
        repo=new(path);SeedData.SeedSecurity(repo);
        var setup=new SetupManagementService(repo);
        Assert.True(setup.UpsertUser(new("tester","test-password",[RoleNames.QA])).Succeeded);
        repo.Resources.Add(new(){ResourceId="M"});
        Assert.True(setup.UpsertInspectionSetup(new("P","Test part","General Production","PROC","PROC",10,
            "Width",CharacteristicType.Variable,null,.30m,.32m,null,null,"in",1,FrequencyType.Event,1,
            FrequencyUnit.StartOfJob,"SpecLimitOnly",InspectionPhase:"Setup")).Succeeded);
        Assert.True(Measurement(repo,"COMPLETE",.31m,"pass").Succeeded);
        Assert.True(Measurement(repo,"FAIL",.40m,"fail").Succeeded);
        Assert.True(Measurement(repo,"LOCK",.40m,"lock").Succeeded);
        Assert.True(new JobNoteService(repo).Add(new("REPLY","P","M","tester","Original note")).Succeeded);
        repo.PartMaterialFields.Add(new() { PartId=repo.Parts.Single(p=>p.PartNum=="P").Id,
            MaterialName="Raw Material", MaterialPartNum="RAW" });
        repo.SaveChanges();
    }
    private static InspectionMeasurementService Inspection(ISpcRepository r)=>new(r,new WesternElectricRuleService());
    private static ServiceResult<InspectionMeasurement> Measurement(ISpcRepository r,string job,decimal value,string id)=>
        Inspection(r).EnterMeasurement(new(job,"P","PROC",10,"M","Width",value,DateTimeOffset.UtcNow,"tester",
            DeviceId:"test",ClientRecordId:id,InspectionPhase:"Setup"));
    private static ServiceResult Result<T>(ServiceResult<T> result)=>result.Succeeded?ServiceResult.Ok():ServiceResult.Fail(result.Errors);
    private static string State(ISpcRepository r)=>JsonSerializer.Serialize(r,typeof(ISpcRepository));
    private ServiceResult Change(ISpcRepository r,string kind)=>kind switch
    {
        "measurement"=>Result(Measurement(r,"NEW",.31m,"new")),
        "completion"=>Result(Inspection(r).CompleteInspection(new("COMPLETE","P","PROC",10,"M","Setup",100,["pass"]))),
        "failure"=>Result(Inspection(r).FailInspectionWithSignoff(new("FAIL","P","PROC",10,"M","Setup","tester",100,["fail"],
            r.Alerts.Single(a=>a.JobNum=="FAIL").Id,CauseCategory:"Machine",CauseText:"Fixture issue",SolutionText:"Fixed fixture",
            SignOffUserName:"tester",SignOffPassword:"test-password",RequiredCharacteristicNames:["Width"]))),
        "material"=>Result(new MaterialChangeLogService(r).Record(new("MATERIAL","P","RAW","","LOT1",null,"M","tester",DateTimeOffset.UtcNow,"Material issue at job start",ClientRecordId:"material"))),
        "note"=>Result(new JobNoteService(r).Add(new("NOTE","P","M","tester","New note"))),
        "reply"=>Result(new JobNoteService(r).AddReply(r.JobNotes.Single().Id,"tester",new("Reply",Guid.Parse("00000000-0000-4000-8000-000000000001")))),
        "tags"=>Result(new JobTagService(r).Save(new("TAGS","P","M","tester",new(){["Shipment"]="ABC"}))),
        "override"=>Result(new AlertOverrideService(r,new PermissionService(r),new CredentialService(r)).Override(new(
            r.Alerts.Single(a=>a.JobNum=="LOCK").Id,"tester","test-password","Entry mistake","Correct entry",null,DateTimeOffset.UtcNow,CauseCategory:"User Error"))),
        _=>throw new ArgumentException(kind)
    };
    private static string Job(string kind)=>kind switch{"measurement"=>"NEW","completion"=>"COMPLETE","failure"=>"FAIL","material"=>"MATERIAL","note"=>"NOTE","reply"=>"REPLY","tags"=>"TAGS",_=>"LOCK"};

    [Theory]
    [InlineData("measurement")][InlineData("completion")][InlineData("failure")][InlineData("material")]
    [InlineData("note")][InlineData("reply")][InlineData("tags")][InlineData("override")]
    public void FailedWriteLeavesNoPendingChangesAndExplicitRetryCommits(string kind)
    {
        var before=State(repo);
        using var connection=new SqliteConnection($"Data Source={path};Pooling=False");connection.Open();
        using var command=connection.CreateCommand();
        command.CommandText="CREATE TRIGGER reject_ops BEFORE UPDATE ON repository_snapshots BEGIN SELECT RAISE(ABORT, 'Rejected'); END;";
        command.ExecuteNonQuery();
        Assert.Throws<SqliteException>(()=>repo.SaveOperational(Job(kind),r=>{
            var result=Change(r,kind);Assert.True(result.Succeeded,string.Join(";",result.Errors));return result;
        }));
        Assert.Equal(before,State(repo));
        Assert.Equal(before,State(new SqliteBackedSpcRepository(path)));
        command.CommandText="DROP TRIGGER reject_ops;";command.ExecuteNonQuery();
        repo.SaveChanges();
        Assert.Equal(before,State(new SqliteBackedSpcRepository(path)));
        Assert.True(repo.SaveOperational(Job(kind),r=>Change(r,kind)).Succeeded);
        Assert.NotEqual(before,State(repo));
        Assert.Equal(State(repo),State(new SqliteBackedSpcRepository(path)));
    }

    [Fact]
    public void ValidationRejectionDiscardsAllBatchChangesAndKeepsOtherJobsIntact()
    {
        var before=State(repo);
        Assert.False(repo.SaveOperational(null,r=>{
            Assert.True(Change(r,"material").Succeeded);
            Assert.True(Change(r,"completion").Succeeded);
            return ServiceResult.Fail("Another entry was rejected");
        }).Succeeded);
        Assert.Equal(before,State(repo));
        var unrelated=repo.Measurements.Single(m=>m.JobNum=="FAIL");
        var oldNotes=repo.JobNotes;
        Assert.True(repo.SaveOperational("REPLY",r=>Change(r,"reply")).Succeeded);
        Assert.Empty(Assert.Single(oldNotes).Replies);
        Assert.Single(Assert.Single(repo.JobNotes).Replies);
        Assert.Same(unrelated,repo.Measurements.Single(m=>m.JobNum=="FAIL"));
    }
    public void Dispose(){foreach(var suffix in new[]{"","-wal","-shm"})File.Delete(path+suffix);}
}
