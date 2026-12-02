using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class FrontBackLayoutTests
{
    [Theory]
    [InlineData("70305")]
    [InlineData("70307")]
    [InlineData("70310")]
    public void CombinedVisualNeedsBothSidesAndPreservesTheirIdentityInLedgerAndExport(string part)
    {
        var repo = Configure(part, true);
        var service = new InspectionMeasurementService(repo, new WesternElectricRuleService());
        Assert.False(service.EnterMeasurement(Entry(part, true, null, "missing")).Succeeded);
        Assert.True(service.EnterMeasurement(Entry(part, true, 0, "front")).Succeeded);
        Assert.False(service.CompleteInspection(new("J", part, "PROC", 10, "M", "Setup", 100, ["front"])).Succeeded);
        Assert.True(service.EnterMeasurement(Entry(part, true, 0, "front-again")).Succeeded);
        Assert.False(service.CompleteInspection(new("J", part, "PROC", 10, "M", "Setup", 100, ["front", "front-again"])).Succeeded);
        Assert.True(service.EnterMeasurement(Entry(part, true, 1, "back")).Succeeded);
        Assert.False(service.EnterMeasurement(Entry(part, true, 2, "invalid")).Succeeded);
        var completed = service.CompleteInspection(new("J", part, "PROC", 10, "M", "Setup", 100, ["front", "back"]));
        Assert.True(completed.Succeeded, string.Join(";", completed.Errors));
        Assert.Single(repo.Characteristics); Assert.Single(repo.InspectionPlans);
        Assert.Equal(1, repo.InspectionPlans[0].SampleSize);
        var result = new JobReviewService(repo, new QaSummaryExportService(repo), new JobHistoryService(repo)).Build(part, "J");
        Assert.Equal(2, result.Value!.Measurements.Count);
        Assert.All(result.Value.Measurements, r => Assert.Equal("Overall Visual", r.CharacteristicName));
        Assert.Contains(result.Value.Measurements, r => r.SampleLabel == "Front - Sample 1");
        Assert.Contains(result.Value.Measurements, r => r.SampleLabel == "Back - Sample 1");
        var csv = new HistoryExportService(repo).ExportInspectionCsv(new([part], ["J"], [], [], null, null));
        Assert.Contains("Front - Sample 1", csv); Assert.Contains("Back - Sample 1", csv);
        Assert.Equal("FrontBack", new SetupQueryService(repo).GetInspectionPlans(part).Single().SampleLayout);
    }

    [Fact]
    public void NumericOnePerSideRemainsTwoTotalAndMissingSideCannotComplete()
    {
        var repo = Configure("70305", false);
        var service = new InspectionMeasurementService(repo, new WesternElectricRuleService());
        Assert.True(service.EnterMeasurement(Entry("70305", false, 0, "front")).Succeeded);
        Assert.False(service.CompleteInspection(new("J", "70305", "PROC", 10, "M", "Setup", 100, ["front"])).Succeeded);
        Assert.True(service.EnterMeasurement(Entry("70305", false, 1, "back")).Succeeded);
        Assert.True(service.CompleteInspection(new("J", "70305", "PROC", 10, "M", "Setup", 100, ["front", "back"])).Succeeded);
        Assert.Equal(2, repo.InspectionPlans.Single().SampleSize);
        Assert.All(repo.Measurements, r => Assert.Equal("Jaw Width", r.CharacteristicName));
    }

    [Fact]
    public void BackRejectUsesTheSameVariableWithBackPositionAndLocksNormally()
    {
        var repo = Configure("70305", true);
        var service = new InspectionMeasurementService(repo, new WesternElectricRuleService());
        var result = service.EnterMeasurement(Entry("70305", true, 1, "back") with { Value = 0 });
        Assert.True(result.Succeeded);
        Assert.Equal("Back - Sample 1", result.Value!.SampleLabel);
        Assert.Equal("Overall Visual", Assert.Single(repo.Alerts).CharacteristicName);
        Assert.Contains("Back - Sample 1", repo.Alerts.Single().Detail);
    }

    [Fact]
    public void DimensionalFailureMessageIdentifiesTheSavedSideAndSample()
    {
        var repo = Configure("70305", false);
        var result = new InspectionMeasurementService(repo, new WesternElectricRuleService()).EnterMeasurement(
            Entry("70305", false, 1, "back-bad") with { Value = .476m });
        Assert.True(result.Succeeded);
        Assert.Contains("Back - Sample 1", Assert.Single(repo.Alerts).Detail);
        Assert.Contains("0.476", repo.Alerts.Single().Detail);
        Assert.Contains("0.475", repo.Alerts.Single().Detail);
    }

    private static InMemorySpcRepository Configure(string part, bool attribute)
    {
        var repo = new InMemorySpcRepository(); SeedData.SeedSecurity(repo);
        var setup = new SetupManagementService(repo);
        Assert.True(setup.UpsertUser(new("tester", "test-password", [RoleNames.QA])).Succeeded);
        repo.Resources.Add(new() { ResourceId = "M" });
        Assert.True(setup.UpsertInspectionSetup(new(part, "Test", "Schneider", "PROC", "PROC", 10,
            attribute ? "Overall Visual" : "Jaw Width", attribute ? CharacteristicType.Attribute : CharacteristicType.Variable,
            null, attribute ? null : .465m, attribute ? null : .475m, null, null, "in", attribute ? 1 : 2,
            FrequencyType.Event, 1, FrequencyUnit.StartOfJob, "SpecLimitOnly", InspectionPhase: "Setup")).Succeeded);
        repo.Characteristics.Single().SampleLayout = "FrontBack";
        return repo;
    }
    private static InspectionMeasurementEntry Entry(string part, bool attribute, int? index, string id) =>
        new("J", part, "PROC", 10, "M", attribute ? "Overall Visual" : "Jaw Width", attribute ? 1 : .470m,
            DateTimeOffset.UtcNow, "tester", DeviceId: "layout-test", ClientRecordId: id, InspectionPhase: "Setup", SampleIndex: index);
}
