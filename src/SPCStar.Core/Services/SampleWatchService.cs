using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;

namespace SPCStar.Core.Services;

public sealed record SampleWatchStatusDto(string Lane, bool IsWatch, string Detail, int RecoverySamples,
    int SampleCount, Guid? LastMeasurementId, int RecoveryRequired = 2);

public static class SampleWatchService
{
    public static IReadOnlyList<SampleWatchStatusDto>? Build(ISpcRepository repository, WorkContextRequest request,
        InspectionPlanSetupDto? plan)
    {
        if (plan?.CharacteristicType != CharacteristicType.Variable ||
            plan.Lsl is null && plan.Usl is null) return null;
        var ruleSet = plan.AlertRuleSet == "GlobalDefault" ? repository.Settings.GlobalAlertRuleSet : plan.AlertRuleSet;
        if (!ruleSet.Equals("Custom", StringComparison.OrdinalIgnoreCase)) return null;
        var lanes = Enumerable.Range(0, plan.SampleSize).Select(index => Lane(
            InspectionSamplePositionRules.CreateLabel(plan.PartNum, plan.CharacteristicName, plan.InspectionPhase,
                plan.SampleSize, index, plan.SampleLayout, plan.ProductGroup))).Distinct().ToArray();
        var partitioned = lanes.Length > 1;
        var readings = repository.Measurements.Where(item =>
            item.JobNum.Equals(request.JobNum, StringComparison.OrdinalIgnoreCase) &&
            item.PartNum.Equals(request.PartNum, StringComparison.OrdinalIgnoreCase) &&
            item.ProcessCode.Equals(request.ProcessCode, StringComparison.OrdinalIgnoreCase) &&
            item.OperationSeq == request.OperationSeq &&
            item.ResourceId.Equals(request.ResourceId, StringComparison.OrdinalIgnoreCase) &&
            item.InspectionPhase.Equals(request.InspectionPhase, StringComparison.OrdinalIgnoreCase) &&
            item.CharacteristicName.Equals(request.CharacteristicName, StringComparison.OrdinalIgnoreCase))
            .OrderBy(item => item.Timestamp).ThenBy(item => item.SubmittedAt).ToArray();
        return lanes.Select(lane => EvaluateLane(lane, readings.Where(item =>
            (!partitioned || !string.IsNullOrWhiteSpace(item.SampleLabel)) && Lane(item.SampleLabel) == lane),
            plan, repository.Settings.CustomDriftRule)).ToArray();
    }

    public static void RecordCurrentWatch(ISpcRepository repository, InspectionMeasurement measurement)
    {
        var plan = new SetupQueryService(repository).GetInspectionPlans(measurement.PartNum).FirstOrDefault(item =>
            item.ProcessCode.Equals(measurement.ProcessCode, StringComparison.OrdinalIgnoreCase) &&
            item.OperationSeq == measurement.OperationSeq && item.InspectionPhase == measurement.InspectionPhase &&
            item.CharacteristicName.Equals(measurement.CharacteristicName, StringComparison.OrdinalIgnoreCase));
        var states = Build(repository, new(measurement.JobNum, measurement.PartNum, measurement.ProcessCode,
            measurement.OperationSeq, measurement.ResourceId, measurement.CharacteristicName, measurement.Timestamp,
            measurement.InspectionPhase), plan);
        var lane = states?.FirstOrDefault(item => item.Lane == Lane(measurement.SampleLabel));
        measurement.WatchReason = lane?.IsWatch == true ? $"{lane.Lane}: {lane.Detail}" : "";
    }

    private static string Lane(string? label)
    {
        if (string.IsNullOrWhiteSpace(label)) return "Samples";
        var parts = label.Split(" - ");
        var locations = parts.Where(part => !part.StartsWith("Sample ", StringComparison.OrdinalIgnoreCase)).ToArray();
        return locations.Length > 0 ? string.Join(" / ", locations) : "Samples";
    }

    private static SampleWatchStatusDto EvaluateLane(string lane, IEnumerable<InspectionMeasurement> readings,
        InspectionPlanSetupDto plan, CustomDriftRuleSettings rule)
    {
        decimal? previous = null;
        var recovery = 0; var count = 0;
        var sequence = new CustomWatchEvaluator.Sequence(plan.Lsl, plan.Usl, rule);
        var watching = false; var detail = ""; Guid? last = null;
        var target = plan.Nominal ?? (plan.Lsl.HasValue && plan.Usl.HasValue ? (plan.Lsl + plan.Usl) / 2 : null);
        foreach (var item in readings)
        {
            count++; last = item.Id;
            var value = item.Value;
            if (!rule.Options.Enabled || (plan.Lsl.HasValue && value < plan.Lsl) || (plan.Usl.HasValue && value > plan.Usl))
            {
                previous = null; recovery = 0; sequence.Reset();
                if (!rule.Options.Enabled) { watching = false; detail = ""; }
                continue;
            }
            var evaluation = sequence.Push(value);
            var reasons = evaluation.Reasons;
            if (reasons.Count > 0)
            {
                watching = true; recovery = 0; detail = string.Join(" ", reasons);
            }
            else if (watching)
            {
                var movingBack = previous.HasValue && (target.HasValue
                    ? Math.Abs(value - target.Value) < Math.Abs(previous.Value - target.Value) || value == target.Value
                    : plan.Usl.HasValue ? value < previous.Value : value > previous.Value);
                recovery = movingBack && evaluation.IsNormal ? recovery + 1 : 0;
                if (recovery >= rule.Options.RecoveryInspections) { watching = false; recovery = 0; detail = ""; }
            }
            previous = value;
        }
        return new(lane, watching, watching && recovery > 0 ? $"{detail} Recovery: {recovery} of {rule.Options.RecoveryInspections} samples." : detail,
            recovery, count, last, rule.Options.RecoveryInspections);
    }
}
