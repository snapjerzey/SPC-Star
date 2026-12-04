using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public class JobLoadServiceTests
{
    private static InMemorySpcRepository Configure()
    {
        var r=new InMemorySpcRepository();
        foreach(var number in new[]{"70307","70310"})r.Parts.Add(new(){PartNum=number,Description="Test part"});
        return r;
    }
    [Fact]
    public void FirstLoadCreatesTheAssignmentBeforeAnyMaterialOrReading()
    {
        var r=Configure();var service=new JobLoadService(r);
        var result=service.Load(" JOB ",new("70307"));
        Assert.True(result.Succeeded);Assert.Equal("70307",Assert.Single(r.Jobs).PartNum);
        Assert.Empty(r.MaterialChanges);Assert.Empty(r.Measurements);Assert.Empty(r.JobPhaseCompletions);
        var again=service.Load("JOB",new("70307"));Assert.True(again.Succeeded);
        Assert.Same(result.Value,again.Value);Assert.Single(r.Jobs);
        var changed=service.Load("JOB",new("70310"));
        Assert.False(changed.Succeeded);Assert.Contains(changed.Errors,e=>e.Contains("70307"));
        Assert.Equal("70307",Assert.Single(r.Jobs).PartNum);
        Assert.True(service.Load("DIFFERENT JOB",new("70310")).Succeeded);
    }
    [Theory]
    [InlineData("","70307")][InlineData("JOB","")][InlineData("JOB","UNKNOWN")]
    public void InvalidLoadDoesNotCreateAJob(string job,string part)
    {
        var r=Configure();Assert.False(new JobLoadService(r).Load(job,new(part)).Succeeded);Assert.Empty(r.Jobs);
    }
    [Fact]
    public void AssignmentSurvivesReloadWithoutAnyInspectionData()
    {
        var path=Path.Combine(Path.GetTempPath(),$"job-load-{Guid.NewGuid():N}.db");
        try {
            var r=new SqliteBackedSpcRepository(path);r.Parts.AddRange(Configure().Parts);r.SaveChanges();
            var result=r.SaveOperational("J",staged=>{
                var load=new JobLoadService(staged).Load("J",new("70307"));
                return load.Succeeded?ServiceResult.Ok():ServiceResult.Fail(load.Errors);
            });Assert.True(result.Succeeded);
            var loaded=new SqliteBackedSpcRepository(path);
            Assert.Equal("70307",Assert.Single(loaded.Jobs).PartNum);
            Assert.False(new JobLoadService(loaded).Load("J",new("70310")).Succeeded);
            Assert.Empty(loaded.MaterialChanges);Assert.Empty(loaded.Measurements);
        } finally {foreach(var suffix in new[]{"","-wal","-shm"})if(File.Exists(path+suffix))File.Delete(path+suffix);}
    }
}
