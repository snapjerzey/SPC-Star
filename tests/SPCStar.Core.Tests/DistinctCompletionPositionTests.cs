using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class DistinctCompletionPositionTests
{
    [Theory]
    [InlineData("70123", "Contact Centered On Arm", "Schneider", 2)]
    [InlineData("70123", "Terminal Legs Bend", "Schneider", 2)]
    [InlineData("61033", "Semi Shears to Spring Top - Lower", "Schneider", 6)]
    [InlineData("61033", "Semi Shears to Spring Top - Upper", "Schneider", 6)]
    [InlineData("70306", "Weld Nub Dia. (2x)", "Schneider", 6)]
    [InlineData("61046", "L3", "Cutting Edge Polished", 6)]
    [InlineData("70305", "Jaw Height", "Schneider", 4)]
    [InlineData("OTHER", "Ordinary dimension", "General Production", 3)]
    public void DuplicatePositionCannotReplaceMissingPosition(string part, string name, string group, int count)
    {
        foreach (var useClientIds in new[] { true, false })
        {
            var repo = Configure(part, name, group, count);
            var service = new InspectionMeasurementService(repo, new WesternElectricRuleService());
            var ids = new List<string>();
            for (var index = 0; index < count - 1; index++)
            {
                ids.Add($"position-{index}");
                Assert.True(service.EnterMeasurement(Entry(part, name, index, ids[^1])).Succeeded);
            }
            ids.Add("duplicate");
            Assert.True(service.EnterMeasurement(Entry(part, name, 0, ids[^1])).Succeeded);
            var rejected = service.CompleteInspection(new("J", part, "PROC", 10, "M", "Setup", 100,
                useClientIds ? ids : null));
            Assert.False(rejected.Succeeded);
            Assert.Empty(repo.JobPhaseCompletions);
            if (useClientIds) Assert.Contains(rejected.Errors, error => error.Contains("1 more sample"));

            ids.Add("last-position");
            Assert.True(service.EnterMeasurement(Entry(part, name, count - 1, ids[^1])).Succeeded);
            var completed = service.CompleteInspection(new("J", part, "PROC", 10, "M", "Setup", 100,
                useClientIds ? ids : null));
            Assert.True(completed.Succeeded, string.Join(";", completed.Errors));
            var linked = repo.JobPhaseCompletions.Single().MeasurementIds;
            Assert.Equal(count, linked.Count);
            Assert.Equal(Enumerable.Range(0, count), repo.Measurements.Where(m => linked.Contains(m.Id))
                .Select(m => m.SampleIndex!.Value).OrderBy(index => index));
            Assert.Equal(count + 1, repo.Measurements.Count);
        }
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData(0, null)]
    public void MissingIndicesCannotCompleteAKnownMultiPlaceCheck(int? first, int? second)
    {
        var repo = Configure("70123", "Contact Centered On Arm", "Schneider", 2);
        var service = new InspectionMeasurementService(repo, new WesternElectricRuleService());
        Assert.True(service.EnterMeasurement(Entry("70123", "Contact Centered On Arm", first, "a")).Succeeded);
        Assert.True(service.EnterMeasurement(Entry("70123", "Contact Centered On Arm", second, "b")).Succeeded);
        Assert.False(service.CompleteInspection(new("J", "70123", "PROC", 10, "M", "Setup", 100, ["a", "b"])).Succeeded);
        Assert.Empty(repo.JobPhaseCompletions);
    }

    [Fact]
    public void OrdinaryLegacyUnindexedReadingsRemainUsable()
    {
        var repo = Configure("OTHER", "Ordinary dimension", "General Production", 2);
        var service = new InspectionMeasurementService(repo, new WesternElectricRuleService());
        Assert.True(service.EnterMeasurement(Entry("OTHER", "Ordinary dimension", null, "a")).Succeeded);
        Assert.True(service.EnterMeasurement(Entry("OTHER", "Ordinary dimension", null, "b")).Succeeded);
        Assert.True(service.CompleteInspection(new("J", "OTHER", "PROC", 10, "M", "Setup", 100, ["a", "b"])).Succeeded);
    }

    private static InMemorySpcRepository Configure(string part, string name, string group, int count)
    {
        var repo = new InMemorySpcRepository();
        SeedData.SeedSecurity(repo);
        var setup = new SetupManagementService(repo);
        Assert.True(setup.UpsertUser(new("tester", "test-password", [RoleNames.QA])).Succeeded);
        repo.Resources.Add(new() { ResourceId = "M" });
        Assert.True(setup.UpsertInspectionSetup(new(part, "Test", group, "PROC", "PROC", 10,
            name, CharacteristicType.Variable, null, .049m, .061m, null, null, "in", count,
            FrequencyType.Event, 1, FrequencyUnit.ToolChange, "SpecLimitOnly", InspectionPhase: "Setup")).Succeeded);
        return repo;
    }

    private static InspectionMeasurementEntry Entry(string part, string name, int? index, string id) =>
        new("J", part, "PROC", 10, "M", name, .055m, DateTimeOffset.UtcNow, "tester",
            DeviceId: "position-test", ClientRecordId: id, InspectionPhase: "Setup", SampleIndex: index);
}
