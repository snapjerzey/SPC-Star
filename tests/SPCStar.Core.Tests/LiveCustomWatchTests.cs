using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class LiveCustomWatchTests
{
    private readonly InMemorySpcRepository repository = new();
    private readonly InspectionMeasurementService entry;
    private readonly WorkContextService context;
    private readonly InspectionPlan plan;
    private readonly WorkContextRequest request = new("NORMAL-JOB", "P100", "MOLD", 10, "PRESS1", "Diameter", DateTimeOffset.UtcNow);

    public LiveCustomWatchTests()
    {
        SeedData.SeedSecurity(repository); TestSeedData.SeedUsers(repository); SeedData.SeedSampleInspectionPlans(repository);
        repository.SpecLimits.Clear();
        var characteristic = repository.Characteristics.Single(c => c.Name == "Diameter");
        plan = repository.InspectionPlans.First(p => p.CharacteristicId == characteristic.Id);
        plan.SampleSize = 6; plan.Lsl = 0; plan.Usl = 10; plan.Nominal = 5; plan.AlertRuleSet = "GlobalDefault";
        repository.Settings.GlobalAlertRuleSet = "Custom";
        repository.Settings.CustomDriftRule.WindowSize = 4;
        entry = new(repository, new WesternElectricRuleService());
        context = new(repository, new SetupQueryService(repository), new InspectionFrequencyService(repository), new ChartDataService(repository));
    }

    private InspectionMeasurement Save(decimal value)
    {
        var result = entry.EnterMeasurement(new(request.JobNum, request.PartNum, request.ProcessCode, 10, request.ResourceId,
            request.CharacteristicName, value, DateTimeOffset.Parse("2026-12-02T12:00:00Z").AddSeconds(repository.Measurements.Count),
            "operator1", ClientRecordId: Guid.NewGuid().ToString(), SampleIndex: repository.Measurements.Count % plan.SampleSize));
        Assert.True(result.Succeeded, string.Join("; ", result.Errors));
        return result.Value!;
    }
    private WorkContextDto Current() => context.Build(request);

    [Fact]
    public void NearLimitWarnsBeforeCompletion_AndTwoSamplesMovingBackRecoverWithoutErasingHistory()
    {
        var trigger = Save(9.5m);
        Assert.NotNull(Current().ProcessWarning);
        Save(8m); Assert.Equal(1, Current().SampleWatches![0].RecoverySamples);
        Save(6m); Assert.Null(Current().ProcessWarning);
        Assert.Contains("Near upper", trigger.WatchReason);
        Assert.Empty(repository.JobPhaseCompletions);
        Assert.Empty(repository.Alerts); // Advisory sample state never creates a lockout event.
    }

    [Theory]
    [InlineData(1)] [InlineData(2)] [InlineData(3)] [InlineData(6)]
    public void FourSamplesTriggerImmediately_RegardlessOfInspectionSampleQuantity(int quantity)
    {
        plan.SampleSize = quantity;
        foreach (var value in new[] { 5m, 6m, 7m }) { Save(value); Assert.Null(Current().ProcessWarning); }
        Save(8m); Assert.Contains("4 consecutive samples", Current().ProcessWarning!.Detail);
        Save(7m); Assert.NotNull(Current().ProcessWarning);
        Save(6m); Assert.Null(Current().ProcessWarning);
    }

    [Fact]
    public void CompletionAndReloadDoNotSupplyRecoverySamplesOrResetLiveWatch()
    {
        Save(9.5m); Save(8m);
        var run = new JobPhaseCompletion { JobNum = request.JobNum, PartNum = request.PartNum, ProcessCode = request.ProcessCode,
            OperationSeq = 10, ResourceId = request.ResourceId, InspectionPhase = "In Process", CompletedByUserId = "operator1" };
        run.MeasurementIds.AddRange(repository.Measurements.Select(m => m.Id));
        repository.JobPhaseCompletions.Add(run);
        Assert.Equal(1, Current().SampleWatches![0].RecoverySamples);
        Assert.Equal(1, Current().SampleWatches![0].RecoverySamples);
        Save(6m); Assert.Null(Current().ProcessWarning);
    }

    [Fact]
    public void RepeatedNearLimitCountsIndividualSamplesAndKeepsUpperAndLowerSeparate()
    {
        var options = repository.Settings.CustomDriftRule.Options;
        options.TrendEnabled = false; options.NearLimitEnabled = false;
        options.RepeatedNearLimitEnabled = true; options.RepeatedWindow = 3; options.RepeatedCount = 2;
        Save(9.5m); Save(.5m); Save(5m); Assert.Null(Current().ProcessWarning);
        Save(9.3m); Assert.Null(Current().ProcessWarning);
        Save(9.2m); Assert.Contains("2 of 3 samples", Current().ProcessWarning!.Detail);
    }

    [Fact]
    public void AllCombinationRequiresBothTrendAndNearLimit()
    {
        repository.Settings.CustomDriftRule.Options.Combination = "All";
        foreach (var value in new[] { 4m, 5m, 6m }) { Save(value); Assert.Null(Current().ProcessWarning); }
        Save(9.5m); Assert.NotNull(Current().ProcessWarning);
    }

    [Fact]
    public void ConfiguredResetTogglesApplyToSamples()
    {
        var options = repository.Settings.CustomDriftRule.Options;
        options.NearLimitEnabled = false; options.ResetOnEqual = false; options.ResetOnReversal = false;
        foreach (var value in new[] { 2m, 3m, 3m, 2m, 4m, 5m }) Save(value);
        Assert.NotNull(Current().ProcessWarning);
    }

    [Theory]
    [InlineData(3, 3, 4)] [InlineData(3, 2, 4)]
    public void EqualOrReversingSampleBreaksConsecutiveTrend(int a, int b, int c)
    {
        repository.Settings.CustomDriftRule.Options.NearLimitEnabled = false;
        foreach (var value in new[] { 2m, a, b, c }) Save(value);
        Assert.Null(Current().ProcessWarning);
    }

    [Theory]
    [InlineData("Above", true, false)] [InlineData("Below", true, true)]
    [InlineData("SameSide", true, true)] [InlineData("Above", false, true)]
    public void OneSidedTrendsRespectDirection(string direction, bool lowerOnly, bool expected)
    {
        repository.Settings.CustomDriftRule.Direction = direction;
        repository.Settings.CustomDriftRule.Options.NearLimitEnabled = false;
        if (lowerOnly) plan.Usl = null; else plan.Lsl = null;
        foreach (var value in lowerOnly ? new[] { 7m, 6m, 5m, 4m } : new[] { 2m, 3m, 4m, 5m }) Save(value);
        Assert.Equal(expected, Current().ProcessWarning is not null);
    }

    [Theory]
    [InlineData(true)] [InlineData(false)]
    public void EqualityAtOneSidedLimitWarnsAndDoesNotLock(bool upperOnly)
    {
        plan.Lsl = upperOnly ? null : .165m; plan.Usl = upperOnly ? .165m : null;
        repository.Settings.CustomDriftRule.Options.TrendEnabled = false;
        Save(.165m);
        Assert.Contains(upperOnly ? "Near upper" : "Near lower", Current().ProcessWarning!.Detail);
        Assert.Null(Current().ActiveLock);
    }

    [Fact]
    public void OneSidedPercentDoesNotInventSpan_ButConfiguredDistanceWarns()
    {
        plan.Lsl = null;
        repository.Settings.CustomDriftRule.Options.TrendEnabled = false;
        Save(9.5m); Assert.Null(Current().ProcessWarning);
        repository.Settings.CustomDriftRule.Options.ZoneMode = "Distance";
        repository.Settings.CustomDriftRule.Options.ZoneDistance = .5m;
        Save(9.5m); Assert.NotNull(Current().ProcessWarning);
    }

    [Fact]
    public void DisabledWatchStillLocksOutOfSpec_AndExplicitOtherRuleSetsAreUnchanged()
    {
        repository.Settings.CustomDriftRule.Options.Enabled = false;
        foreach (var value in new[] { 5m, 6m, 7m, 8m }) Save(value);
        Assert.Null(Current().ProcessWarning);
        Save(11m); Assert.NotNull(Current().ActiveLock);
        plan.AlertRuleSet = "SpecLimitOnly";
        Assert.Null(Current().SampleWatches);
    }
}
