using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class JobTagServiceTests
{
    [Fact]
    public void Save_StoresAndUpdatesPersistentJobTags()
    {
        var repository = new InMemorySpcRepository();
        var service = new JobTagService(repository);

        var first = service.Save(new SaveJobTagsRequest(
            "J100",
            "P100",
            "PRESS1",
            "operator1",
            new Dictionary<string, string>
            {
                ["Wire Shipment"] = "WIRE-1",
                ["Coil Number"] = "COIL-1"
            },
            DateTimeOffset.Parse("2026-05-13T08:00:00Z")));
        var second = service.Save(new SaveJobTagsRequest(
            "J100",
            "P100",
            "PRESS2",
            "linetech1",
            new Dictionary<string, string>
            {
                ["Wire Shipment"] = "WIRE-2"
            },
            DateTimeOffset.Parse("2026-05-13T09:00:00Z")));

        Assert.True(first.Succeeded);
        Assert.True(second.Succeeded);
        Assert.Equal(2, repository.JobTags.Count);
        var wire = Assert.Single(repository.JobTags, tag => tag.TagName == "Wire Shipment");
        Assert.Equal("WIRE-2", wire.TagValue);
        Assert.Equal("PRESS2", wire.ResourceId);
        Assert.Equal("linetech1", wire.OperatorUserId);
        Assert.Contains(service.GetForJob("J100"), tag => tag.TagName == "Coil Number" && tag.TagValue == "COIL-1");
    }

    [Fact]
    public void UpstreamJobNumbersRemainUntilExplicitlyChangedAndAreIsolatedByJob()
    {
        var repository=new InMemorySpcRepository();var service=new JobTagService(repository);
        foreach(var name in new[]{"NM Job #","Polisher Job #"})
        {
            Assert.True(service.Save(new("DRILL-1","71096","D-1","operator",new(){[name]="UPSTREAM-123"})).Succeeded);
            for(var inspection=1;inspection<=3;inspection++)
            {
                Assert.True(service.Save(new("DRILL-1","71096","D-2","operator",new(){["Box #"]=inspection.ToString()})).Succeeded);
                Assert.Equal("UPSTREAM-123",Assert.Single(service.GetForJob("DRILL-1"),t=>t.TagName==name).TagValue);
            }
            Assert.DoesNotContain(service.GetForJob("DRILL-2"),t=>t.TagName==name);
            Assert.True(service.Save(new("DRILL-1","71096","D-2","operator",new(){[name]="UPSTREAM-456"})).Succeeded);
            Assert.Equal("UPSTREAM-456",Assert.Single(service.GetForJob("DRILL-1"),t=>t.TagName==name).TagValue);
            Assert.Single(repository.JobTags,t=>t.JobNum=="DRILL-1"&&t.TagName==name);
        }
    }

    [Fact]
    public void Save_StoresBoxNumberAsPerInspectionHistoryInsteadOfPersistentTag()
    {
        var repository = new InMemorySpcRepository();
        var service = new JobTagService(repository);

        service.Save(new SaveJobTagsRequest(
            "J100",
            "P100",
            "PRESS1",
            "operator1",
            new Dictionary<string, string> { ["Box #"] = "45" },
            DateTimeOffset.Parse("2026-05-13T08:00:00Z")));
        service.Save(new SaveJobTagsRequest(
            "J100",
            "P100",
            "PRESS1",
            "operator1",
            new Dictionary<string, string> { ["Box #"] = "46" },
            DateTimeOffset.Parse("2026-05-13T09:00:00Z")));

        Assert.Equal(2, repository.JobTags.Count);
        Assert.Equal(["45", "46"], repository.JobTags.OrderBy(tag => tag.UpdatedAt).Select(tag => tag.TagValue).ToArray());
        Assert.DoesNotContain(service.GetForJob("J100"), tag => tag.TagName == "Box #");
    }
}
