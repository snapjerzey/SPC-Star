using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public class JobPartMaterialBindingTests
{
    private static InMemorySpcRepository Configure()
    {
        var repo=new InMemorySpcRepository();
        foreach(var number in new[]{"70307","70310"}) {
            var part=new Part{PartNum=number,Description="Test part"};repo.Parts.Add(part);
            for(var i=0;i<3;i++) repo.PartMaterialFields.Add(new(){PartId=part.Id,MaterialName=$"Material {i}",MaterialPartNum=$"RAW-{number}-{i}"});
        }
        return repo;
    }
    private static MaterialChangeLogEntry Entry(string part="70307",int field=0,string job="J")=>
        new(job,part,$"RAW-{part}-{field}","","LOT-1",null,"M","tester",DateTimeOffset.UtcNow,
            "Material issue at job start",MaterialName:$"Material {field}");

    [Fact]
    public void FirstMaterialBindsJobAndRejectsAllMaterialsForAnotherPart()
    {
        var repo=Configure();var service=new MaterialChangeLogService(repo);
        Assert.True(service.Record(Entry()).Succeeded);
        Assert.Equal("70307",Assert.Single(repo.Jobs).PartNum);
        for(var i=0;i<3;i++) {
            var result=service.Record(Entry("70310",i));
            Assert.False(result.Succeeded);Assert.Contains(result.Errors,e=>e.Contains("70307"));
        }
        Assert.Equal("70307",Assert.Single(repo.MaterialChanges).PartNum);
        Assert.Single(repo.Jobs);
        Assert.True(service.Record(Entry("70310",job:"OTHER-JOB")).Succeeded);
    }

    [Fact]
    public void ExistingJobRejectsAnotherPartsMaterialsBeforeAnythingIsSaved()
    {
        var repo=Configure();repo.Jobs.Add(new(){JobNum="J",PartNum="70307"});
        Assert.False(new MaterialChangeLogService(repo).Record(Entry("70310")).Succeeded);
        Assert.Empty(repo.MaterialChanges);Assert.Equal("70307",Assert.Single(repo.Jobs).PartNum);
    }

    [Fact]
    public void InvalidMaterialDoesNotReserveAJob()
    {
        var repo=Configure();
        Assert.False(new MaterialChangeLogService(repo).Record(Entry() with{MaterialPartNum="WRONG"}).Succeeded);
        Assert.Empty(repo.Jobs);Assert.Empty(repo.MaterialChanges);
    }

    [Fact]
    public void LegacyMaterialWithoutJobRowProtectsItsOriginalPart()
    {
        var repo=Configure();var service=new MaterialChangeLogService(repo);
        Assert.True(service.Record(Entry()).Succeeded);repo.Jobs.Clear();
        var original=Assert.Single(repo.MaterialChanges);
        Assert.False(service.Record(Entry("70310")).Succeeded);Assert.Empty(repo.Jobs);
        Assert.True(service.Record(Entry(field:1)).Succeeded);
        Assert.Equal("70307",Assert.Single(repo.Jobs).PartNum);
        Assert.Same(original,repo.MaterialChanges[0]);
    }

    [Fact]
    public void ConflictingLegacyRecordsAreNotGuessedDeletedOrReassigned()
    {
        var repo=Configure();
        foreach(var part in new[]{"70307","70310"})repo.MaterialChanges.Add(new(){JobNum="J",PartNum=part,
            MaterialPartNum=$"RAW-{part}-0",MaterialName="Material 0",OldLotNum="",NewLotNum="OLD",
            ResourceId="M",OperatorUserId="tester",Reason="Existing history"});
        var existing=repo.MaterialChanges.ToArray();
        var result=new MaterialChangeLogService(repo).Record(Entry());
        Assert.False(result.Succeeded);Assert.Contains(result.Errors,e=>e.Contains("multiple parts"));
        Assert.Equal(existing,repo.MaterialChanges);Assert.Empty(repo.Jobs);
        repo.Jobs.Add(new(){JobNum="J",PartNum="70307"});
        Assert.True(new MaterialChangeLogService(repo).Record(Entry(field:1)).Succeeded);
        Assert.All(existing,row=>Assert.Contains(row,repo.MaterialChanges));
    }

    [Fact]
    public void WrongPartIsRejectedAtMeasurementEntryAndCompletion()
    {
        var repo=Configure();Assert.True(new MaterialChangeLogService(repo).Record(Entry()).Succeeded);
        var service=new InspectionMeasurementService(repo,new WesternElectricRuleService());
        var reading=service.EnterMeasurement(new("J","70310","PROC",10,"M","Width",.31m,DateTimeOffset.UtcNow,"tester",InspectionPhase:"Setup"));
        Assert.False(reading.Succeeded);Assert.Contains(reading.Errors,e=>e.Contains("70307"));
        var completed=service.CompleteInspection(new("J","70310","PROC",10,"M","Setup",100));
        Assert.False(completed.Succeeded);Assert.Contains(completed.Errors,e=>e.Contains("70307"));
        Assert.Empty(repo.Measurements);Assert.Empty(repo.JobPhaseCompletions);
    }

    [Fact]
    public void MaterialAndPartAssignmentPersistTogetherAndRejectAnotherPartAfterReload()
    {
        var path=Path.Combine(Path.GetTempPath(),$"job-material-binding-{Guid.NewGuid():N}.db");
        try {
            var fixture=Configure();var repo=new SqliteBackedSpcRepository(path);
            repo.Parts.AddRange(fixture.Parts);repo.PartMaterialFields.AddRange(fixture.PartMaterialFields);repo.SaveChanges();
            var saved=repo.SaveOperational("J",staged=>{
                var result=new MaterialChangeLogService(staged).Record(Entry());
                return result.Succeeded?ServiceResult.Ok():ServiceResult.Fail(result.Errors);
            });
            Assert.True(saved.Succeeded);
            var loaded=new SqliteBackedSpcRepository(path);
            Assert.Equal("70307",Assert.Single(loaded.Jobs).PartNum);
            Assert.Equal("70307",Assert.Single(loaded.MaterialChanges).PartNum);
            var rejected=loaded.SaveOperational("J",staged=>{
                var result=new MaterialChangeLogService(staged).Record(Entry("70310"));
                return result.Succeeded?ServiceResult.Ok():ServiceResult.Fail(result.Errors);
            });
            Assert.False(rejected.Succeeded);
            var final=new SqliteBackedSpcRepository(path);
            Assert.Equal("70307",Assert.Single(final.Jobs).PartNum);
            Assert.Equal("70307",Assert.Single(final.MaterialChanges).PartNum);
        } finally {
            foreach(var suffix in new[]{"","-wal","-shm"})if(File.Exists(path+suffix))File.Delete(path+suffix);
        }
    }
}
