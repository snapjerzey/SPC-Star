using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class SampleWatchServiceTests
{
    private readonly InMemorySpcRepository repository = new();
    private readonly WorkContextRequest request = new("SCH-TEST-20261018-70305", "70305", "SCH", 10, "4S-1",
        "Jaw Width", DateTimeOffset.UtcNow);
    private readonly InspectionPlanSetupDto plan = new("70305", "", "Schneider", "SCH", "", 10, "Jaw Width",
        CharacteristicType.Variable, null, .465m, .475m, "in", "", "Caliper", "In Process", 6, 1,
        FrequencyType.Quantity, 5000, FrequencyUnit.Pieces, null, "Custom", SampleLayout: "FrontBack");

    public SampleWatchServiceTests()
    {
        var rule = repository.Settings.CustomDriftRule;
        rule.WindowSize = 4; rule.Direction = "SameSide";
        rule.Options.Enabled = true; rule.Options.TrendEnabled = true; rule.Options.NearLimitEnabled = true;
        rule.Options.ZonePercent = 10;
    }

    private InspectionMeasurement Add(decimal value, int index, InspectionPlanSetupDto? selected = null)
    {
        var p = selected ?? plan;
        var m = new InspectionMeasurement { JobNum = request.JobNum, PartNum = p.PartNum, ProcessCode = request.ProcessCode,
            OperationSeq = 10, ResourceId = request.ResourceId, CharacteristicName = p.CharacteristicName,
            InspectionPhase = p.InspectionPhase, Value = value, OperatorUserId = "operator1", SampleIndex = index,
            SampleLabel = InspectionSamplePositionRules.CreateLabel(p.PartNum, p.CharacteristicName, p.InspectionPhase,
                p.SampleSize, index, p.SampleLayout, p.ProductGroup), Timestamp = DateTimeOffset.Parse("2026-12-01T12:00:00Z").AddSeconds(repository.Measurements.Count) };
        repository.Measurements.Add(m); return m;
    }

    private IReadOnlyList<SampleWatchStatusDto> States() => SampleWatchService.Build(repository, request, plan)!;

    [Theory]
    [InlineData("Overall Width", 1)]
    [InlineData("Semi Shears to Spring Top", 2)]
    public void Recombined61033PreservesIndependentLegacySidesAndPlacesWithoutEditingHistory(string name, int places)
    {
        var combined = plan with { PartNum = "61033", CharacteristicName = name, SampleLayout = "LowerUpper",
            SampleSize = 6 * places, SamplesPerSection = 3, MeasurementsPerSample = places };
        var context = request with { PartNum = "61033", CharacteristicName = name };
        var lower = Add(.475m, 0, combined);
        lower.CharacteristicName += " - Lower";
        lower.SampleLabel = places == 2 ? "Sample 1 - Place 1" : null;
        var upper = Add(.470m, 3 * places, combined);
        upper.CharacteristicName += " - Upper";
        upper.SampleLabel = places == 2 ? "Sample 1 - Place 1" : null;
        var before = System.Text.Json.JsonSerializer.Serialize(repository.Measurements);
        var states = SampleWatchService.Build(repository, context, combined)!;
        Assert.True(states.Single(x => x.Lane == (places == 2 ? "Lower / Place 1" : "Lower")).IsWatch);
        Assert.False(states.Single(x => x.Lane == (places == 2 ? "Upper / Place 1" : "Upper")).IsWatch);
        Assert.Equal(2, states.Sum(x => x.SampleCount));
        Assert.Equal(before, System.Text.Json.JsonSerializer.Serialize(repository.Measurements));
        Assert.All(SampleWatchService.Build(repository, context with { PartNum = "OTHER" }, combined)!, x => Assert.Equal(0, x.SampleCount));
    }

    [Fact]
    public void TwoMovingBackSamplesRecoverWithinInspection_WithoutBackClearingFront()
    {
        var original = Add(.475m, 0); original.WatchReason = "Original near-limit evidence";
        Assert.True(States().Single(x => x.Lane == "Front").IsWatch);
        Add(.470m, 3); Add(.470m, 4);
        Assert.True(States().Single(x => x.Lane == "Front").IsWatch);
        Assert.False(States().Single(x => x.Lane == "Back").IsWatch);
        Add(.473m, 1);
        Assert.Equal(1, States().Single(x => x.Lane == "Front").RecoverySamples);
        Add(.471m, 2);
        Assert.All(States(), x => Assert.False(x.IsWatch));
        Assert.Empty(repository.JobPhaseCompletions);
        Assert.Equal("Original near-limit evidence", original.WatchReason);
    }

    [Fact]
    public void FourSameSideSamplesTriggerTrend_AlternatingSidesDoNotMix()
    {
        Add(.470m, 0); Add(.473m, 3); Add(.471m, 1); Add(.472m, 4); Add(.472m, 2); Add(.471m, 5);
        Assert.All(States(), x => Assert.False(x.IsWatch));
        Add(.473m, 0);
        var front = States().Single(x => x.Lane == "Front");
        Assert.True(front.IsWatch); Assert.Contains("4 consecutive samples", front.Detail);
        Assert.False(States().Single(x => x.Lane == "Back").IsWatch);
        Add(.472m, 1); Add(.471m, 2);
        Assert.False(States().Single(x => x.Lane == "Front").IsWatch);
    }

    [Fact]
    public void MeasuringPlacesHaveIndependentSequencesAndRecovery()
    {
        var height = plan with { CharacteristicName = "Jaw Height", SampleSize = 8 };
        var heightRequest = request with { CharacteristicName = height.CharacteristicName };
        Add(.475m, 0, height);
        Add(.470m, 1, height); Add(.470m, 3, height);
        var states = SampleWatchService.Build(repository, heightRequest, height)!;
        Assert.Equal(4, states.Count);
        Assert.True(states.Single(x => x.Lane == "Front / Place 1").IsWatch);
        Assert.False(states.Single(x => x.Lane == "Front / Place 2").IsWatch);
        Add(.473m, 2, height); Add(.471m, 0, height);
        Assert.All(SampleWatchService.Build(repository, heightRequest, height)!, x => Assert.False(x.IsWatch));
    }

    [Fact]
    public void RecoveryMustBeConsecutiveAndMovingBack_AndNewNearLimitResetsIt()
    {
        Add(.475m, 0); Add(.473m, 1); Add(.4735m, 2);
        Assert.Equal(0, States()[0].RecoverySamples);
        Add(.472m, 0); Assert.Equal(1, States()[0].RecoverySamples);
        Add(.474m, 1); Assert.Equal(0, States()[0].RecoverySamples);
        Assert.True(States()[0].IsWatch);
    }

    [Fact]
    public void EditingSameReadingDoesNotCountTwice_ReloadDoesNotAdvanceRecovery()
    {
        Add(.475m, 0); var correction = Add(.473m, 1);
        Assert.Equal(1, States()[0].RecoverySamples);
        correction.Value = .472m;
        Assert.Equal(1, States()[0].RecoverySamples);
        Assert.Equal(1, States()[0].RecoverySamples);
        Assert.Equal(2, States()[0].SampleCount);
    }

    [Fact]
    public void OtherJobsPartsMachinesPhasesOperationsAndUnlabelledHistoryDoNotLeakIn()
    {
        Add(.475m, 0).ResourceId = "OTHER";
        Add(.475m, 0).InspectionPhase = "Setup";
        Add(.475m, 0).OperationSeq = 20;
        Add(.475m, 0).SampleLabel = null;
        Assert.All(States(), x => Assert.Equal(0, x.SampleCount));
        Assert.NotNull(SampleWatchService.Build(repository, request with { JobNum = "PRODUCTION" }, plan));
        Assert.NotNull(SampleWatchService.Build(repository, request with { PartNum = "70307" }, plan));
        Assert.Null(SampleWatchService.Build(repository, request, plan with { CharacteristicType = CharacteristicType.Attribute }));
    }

    [Fact]
    public void DisabledRulesDoNotWarn_AndOneSidedLimitStillWarnsAtEquality()
    {
        Add(.475m, 0);
        Assert.True(SampleWatchService.Build(repository, request, plan with { Lsl = null })![0].IsWatch);
        repository.Settings.CustomDriftRule.Options.Enabled = false;
        Assert.False(States()[0].IsWatch);
    }

    [Theory]
    [InlineData("70306", "Weld Nub Dia. (2x)", "Schneider", "Weld nub 1", "Weld nub 2")]
    [InlineData("CE-TEST", "L3 Dimension", "Ethicon Cutting Edge - Needles", "Left", "Right")]
    public void PairedNubsAndLeftRightUseIndependentSampleSequences(string part, string name, string group, string firstLane, string secondLane)
    {
        var paired = plan with { PartNum = part, CharacteristicName = name, ProductGroup = group, SampleLayout = null };
        var pairedRequest = request with { PartNum = part, CharacteristicName = name };
        Add(.475m, 0, paired);
        Add(.470m, 1, paired); Add(.470m, 3, paired);
        var states = SampleWatchService.Build(repository, pairedRequest, paired)!;
        Assert.Equal(2, states.Count);
        Assert.True(states.Single(x => x.Lane == firstLane).IsWatch);
        Assert.False(states.Single(x => x.Lane == secondLane).IsWatch);
        Add(.473m, 2, paired); Add(.471m, 4, paired);
        Assert.All(SampleWatchService.Build(repository, pairedRequest, paired)!, x => Assert.False(x.IsWatch));
    }

    [Theory]
    [InlineData("Setup")] [InlineData("Startup")] [InlineData("In Process")]
    [InlineData("Coil Change")] [InlineData("Spool")] [InlineData("End of Spool")]
    public void EveryConfiguredPhaseUsesTheSameSampleRecovery(string phase)
    {
        var selected = plan with { InspectionPhase = phase };
        var selectedRequest = request with { InspectionPhase = phase };
        Add(.475m, 0, selected); Add(.473m, 1, selected);
        Assert.Equal(1, SampleWatchService.Build(repository, selectedRequest, selected)![0].RecoverySamples);
        Add(.471m, 2, selected);
        Assert.All(SampleWatchService.Build(repository, selectedRequest, selected)!, x => Assert.False(x.IsWatch));
    }

    [Fact]
    public void SavedEntriesExposeLiveSideStatusAndPreserveWatchEvidence_WhileOutOfSpecStillLocks()
    {
        var r = new InMemorySpcRepository();
        SeedData.SeedSecurity(r); TestSeedData.SeedUsers(r); SeedData.SeedSampleInspectionPlans(r);
        r.Parts.Single(p => p.PartNum == "P100").PartNum = "70305";
        var characteristic = r.Characteristics.Single(c => c.Name == "Diameter");
        characteristic.SampleLayout = "FrontBack";
        var configured = r.InspectionPlans.First(p => p.CharacteristicId == characteristic.Id);
        configured.SampleSize = 6; configured.AlertRuleSet = "Custom"; configured.Nominal = null;
        configured.Lsl = .465m; configured.Usl = .475m;
        r.Settings.CustomDriftRule.Options.Enabled = true;
        r.Settings.CustomDriftRule.Options.NearLimitEnabled = true;
        r.Settings.CustomDriftRule.Options.ZonePercent = 10;
        var entryService = new InspectionMeasurementService(r, new WesternElectricRuleService());
        var query = new WorkContextService(r, new SetupQueryService(r), new InspectionFrequencyService(r), new ChartDataService(r));
        var contextRequest = new WorkContextRequest("SCH-TEST-20261018-70305", "70305", "MOLD", 10, "PRESS1", "Diameter", DateTimeOffset.UtcNow);
        InspectionMeasurement Save(decimal value, int sample)
        {
            var result = entryService.EnterMeasurement(new(contextRequest.JobNum, "70305", "MOLD", 10, "PRESS1", "Diameter",
                value, DateTimeOffset.UtcNow.AddSeconds(r.Measurements.Count), "operator1", SampleIndex: sample));
            Assert.True(result.Succeeded, string.Join("; ", result.Errors));
            return result.Value!;
        }
        var first = Save(.475m, 0);
        Assert.Contains("Front", first.WatchReason);
        var initial = query.Build(contextRequest);
        Assert.NotNull(initial.ProcessWarning);
        Assert.True(initial.SampleWatches!.Single(x => x.Lane == "Front").IsWatch);
        Save(.473m, 1);
        Assert.Equal(1, query.Build(contextRequest).SampleWatches![0].RecoverySamples);
        Save(.471m, 2);
        var recovered = query.Build(contextRequest);
        Assert.Null(recovered.ProcessWarning);
        Assert.False(recovered.SampleWatches![0].IsWatch);
        Assert.Contains("Near upper", first.WatchReason);
        Assert.Empty(r.JobPhaseCompletions);
        Save(.476m, 3);
        Assert.NotNull(query.Build(contextRequest).ActiveLock);
    }
}
