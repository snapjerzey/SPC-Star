using System.Text.Json;
using Microsoft.Data.Sqlite;
using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;
namespace SPCStar.Core.Tests;

public sealed class JobMachineCounterCorrectionTests
{
    private static readonly DateTimeOffset Time=DateTimeOffset.Parse("2026-11-24T12:00:00Z");
    private static InMemorySpcRepository Fixture()
    {
        var r=new InMemorySpcRepository();
        foreach(var (name,permissions) in new[]{("operator",new[]{PermissionNames.CanEnterInspections}), ("other",new[]{PermissionNames.CanEnterInspections}), ("qa",new[]{PermissionNames.CanEnterInspections,PermissionNames.CanEditInspectionHistory}), ("readonly",Array.Empty<string>())})
        {
            var role=new Role{Name=name};foreach(var p in permissions)role.Permissions.Add(p);r.Roles.Add(role);
            var user=new User{UserName=name,PasswordHash="",PasswordSalt=""};user.Roles.Add(role);r.Users.Add(user);
        }
        var c=new JobPhaseCompletion{JobNum="J",PartNum="P",ProcessCode="Driller",OperationSeq=10,ResourceId="M",InspectionPhase="In Process",CompletedByUserId="operator",CompletedAt=Time,MachineCounter=100000};
        c.MeasurementIds.Add(Guid.NewGuid());r.JobPhaseCompletions.Add(c);
        var f=new FailedInspection{JobNum="J",PartNum="P",ProcessCode="Driller",OperationSeq=10,ResourceId="M",InspectionPhase="In Process",FailedByUserId="operator",FailedAt=Time.AddMinutes(1),MachineCounter=110000,Reason="Out of spec",FailureDetail="Below LSL",CauseText="Tool wear",SolutionText="Adjust tooling"};
        f.MeasurementIds.Add(Guid.NewGuid());r.FailedInspections.Add(f);return r;
    }
    [Theory]
    [InlineData(false)] [InlineData(true)]
    public void OwnCountCorrectionPreservesInspectionAndWritesAudit(bool failed)
    {
        var r=Fixture();var id=failed?r.FailedInspections[0].Id:r.JobPhaseCompletions[0].Id;
        var before=JsonSerializer.Serialize(failed?(object)r.FailedInspections[0]:r.JobPhaseCompletions[0]);
        var old=failed?110000:100000;var corrected=failed?105000:99000;
        Assert.True(new JobMachineCounterCorrectionService(r).Correct("J",id,"operator",new(corrected,"Typing mistake",old,failed)).Succeeded);
        var audit=Assert.Single(r.MachineCounterEditAudits);
        Assert.Equal(old,audit.OldMachineCounter);Assert.Equal(corrected,audit.NewMachineCounter);Assert.Equal("operator",audit.EditedByUserId);
        if(failed){Assert.Equal(id,audit.FailedInspectionId);r.FailedInspections[0].MachineCounter=old;}
        else{Assert.Equal(id,audit.CompletionId);r.JobPhaseCompletions[0].MachineCounter=old;}
        Assert.Equal(before,JsonSerializer.Serialize(failed?(object)r.FailedInspections[0]:r.JobPhaseCompletions[0]));
    }
    [Theory]
    [InlineData("other")] [InlineData("readonly")] [InlineData("missing")]
    public void CannotCorrectSomeoneElsesInspectionOrWithoutAccess(string actor)
    {
        var r=Fixture();Assert.False(new JobMachineCounterCorrectionService(r).Correct("J",r.JobPhaseCompletions[0].Id,actor,new(99000,"Correction",100000,false)).Succeeded);
        Assert.Equal(100000,r.JobPhaseCompletions[0].MachineCounter);Assert.Empty(r.MachineCounterEditAudits);
    }
    [Theory]
    [InlineData(120000,100000,"Correction","J")]
    [InlineData(-1,100000,"Correction","J")]
    [InlineData(99000,100000,"","J")]
    [InlineData(99000,99999,"Correction","J")]
    [InlineData(99000,100000,"Correction","OtherJob")]
    public void InvalidCorrectionsAreRejectedWithoutChanges(long value,long expected,string reason,string job)
    {
        var r=Fixture();Assert.False(new JobMachineCounterCorrectionService(r).Correct(job,r.JobPhaseCompletions[0].Id,"operator",new(value,reason,expected,false)).Succeeded);
        Assert.Equal(100000,r.JobPhaseCompletions[0].MachineCounter);Assert.Empty(r.MachineCounterEditAudits);
    }
    [Fact]
    public void ExistingHistoryEditorsCanCorrectOtherUsersCountAndSameCountIsNoOp()
    {
        var r=Fixture();var service=new JobMachineCounterCorrectionService(r);var id=r.JobPhaseCompletions[0].Id;
        Assert.True(service.Correct("J",id,"qa",new(99000,"Correction",100000,false)).Succeeded);
        Assert.True(service.Correct("J",id,"qa",new(99000,"Correction",99000,false)).Succeeded);
        Assert.Single(r.MachineCounterEditAudits);
        Assert.Contains(new JobHistoryService(r).GetForJob("J"),entry=>entry.EntryType=="PhaseComplete"&&entry.MachineCounter==99000);
    }
    [Fact]
    public void CorrectedCompletedCountBecomesTheSchedulingBaseline()
    {
        var r=Fixture();var c=r.JobPhaseCompletions[0];
        r.Measurements.Add(new InspectionMeasurement{Id=c.MeasurementIds[0],JobNum="J",PartNum="P",ProcessCode="Driller",OperationSeq=10,ResourceId="M",CharacteristicName="Width",OperatorUserId="operator",Value=1});
        Assert.Equal(120000,new MachineCounterSchedule(r).NextDue("J","P","Driller",10,"Width",20000,null));
        Assert.True(new JobMachineCounterCorrectionService(r).Correct("J",c.Id,"operator",new(99000,"Typing mistake",100000,false)).Succeeded);
        Assert.Equal(119000,new MachineCounterSchedule(r).NextDue("J","P","Driller",10,"Width",20000,null));
    }

    [Fact]
    public void DiskFailureDoesNotPublishCounterOrAudit()
    {
        var path=Path.Combine(Path.GetTempPath(),$"spc-counter-{Guid.NewGuid():N}.db");
        try {
            var r=new SqliteBackedSpcRepository(path);var fixture=Fixture();
            r.Roles.AddRange(fixture.Roles);r.Users.AddRange(fixture.Users);r.JobPhaseCompletions.AddRange(fixture.JobPhaseCompletions);r.FailedInspections.AddRange(fixture.FailedInspections);r.SaveChanges();
            using var connection=new SqliteConnection($"Data Source={path};Pooling=False");connection.Open();using var command=connection.CreateCommand();
            command.CommandText="CREATE TRIGGER reject_counter BEFORE UPDATE ON repository_snapshots BEGIN SELECT RAISE(ABORT, 'Test rejection'); END;";command.ExecuteNonQuery();
            Assert.Throws<SqliteException>(()=>r.SaveOperational("J",staged=>new JobMachineCounterCorrectionService(staged).Correct("J",fixture.JobPhaseCompletions[0].Id,"operator",new(99000,"Correction",100000,false))));
            Assert.Equal(100000,r.JobPhaseCompletions[0].MachineCounter);Assert.Empty(r.MachineCounterEditAudits);
            Assert.Equal(100000,new SqliteBackedSpcRepository(path).JobPhaseCompletions[0].MachineCounter);
        }finally{foreach(var suffix in new[]{"","-wal","-shm"})File.Delete(path+suffix);}
    }
}
