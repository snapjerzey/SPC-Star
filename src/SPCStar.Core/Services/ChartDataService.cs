using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using System.Globalization;

namespace SPCStar.Core.Services;

public sealed record ChartDataRequest(
    ChartType ChartType,
    string? JobNum,
    string? PartNum,
    string? ResourceId,
    string? CharacteristicName,
    DateTimeOffset? From,
    DateTimeOffset? To,
    string? InspectionPhase = null,
    string? ProcessCode = null,
    int? OperationSeq = null,
    string? OperatorShift = null);

public sealed record ChartPoint(
    Guid MeasurementId,
    DateTimeOffset Timestamp,
    decimal Value,
    decimal? MovingRange,
    bool HasRuleViolation,
    IReadOnlyList<RuleTriggered> RuleViolations,
    bool IsFailed = false,
    bool IsWatch = false,
    string WatchReason = "");

public sealed record ChartDataSet(
    ChartType ChartType,
    IReadOnlyList<ChartPoint> Points,
    decimal? Mean,
    decimal? LowerControlLimit,
    decimal? UpperControlLimit,
    decimal? LowerSpecLimit,
    decimal? UpperSpecLimit,
    string? LowerSpecLimitText = null,
    string? UpperSpecLimitText = null);

public sealed class ChartDataService(ISpcRepository repository)
{
    public ChartDataSet Build(ChartDataRequest request)
    {
        var measurements = repository.Measurements
            .Where(measurement =>
                Matches(request.JobNum, measurement.JobNum) &&
                Matches(request.PartNum, measurement.PartNum) &&
                Matches(request.ProcessCode, measurement.ProcessCode) &&
                (!request.OperationSeq.HasValue || measurement.OperationSeq == request.OperationSeq.Value) &&
                Matches(request.ResourceId, measurement.ResourceId) &&
                Matches(request.OperatorShift, measurement.OperatorShift) &&
                Matches(request.CharacteristicName, measurement.CharacteristicName) &&
                Matches(request.InspectionPhase, measurement.InspectionPhase) &&
                (!request.From.HasValue || measurement.Timestamp >= request.From.Value) &&
                (!request.To.HasValue || measurement.Timestamp <= request.To.Value))
            .OrderBy(measurement => measurement.Timestamp)
            .ToArray();

        var violationLookup = repository.RuleViolations
            .SelectMany(violation => violation.MeasurementIds.Select(id => new { MeasurementId = id, violation.RuleTriggered }))
            .GroupBy(item => item.MeasurementId)
            .ToDictionary(
                group => group.Key,
                group => (IReadOnlyList<RuleTriggered>)group.Select(item => item.RuleTriggered).Distinct().ToArray());

        var points = new List<ChartPoint>();
        var modernCustomAlertIds = repository.Alerts.Where(alert => alert.RuleTriggered == RuleTriggered.CustomRuleTriggered &&
            !string.IsNullOrEmpty(alert.WatchScope)).Select(alert => alert.Id).ToHashSet();
        var legacyWarningIds = repository.RuleViolations.Where(violation =>
            violation.RuleTriggered is not (RuleTriggered.SpecLimitViolation or RuleTriggered.AttributeRejected) &&
            !modernCustomAlertIds.Contains(violation.AlertId)).SelectMany(violation => violation.MeasurementIds).ToHashSet();
        decimal? previousValue = null;
        foreach (var measurement in measurements)
        {
            var violations = violationLookup.GetValueOrDefault(measurement.Id) ?? [];
            var movingRange = previousValue.HasValue ? Math.Abs(measurement.Value - previousValue.Value) : (decimal?)null;
            var isFailed = violations.Any(rule => rule is RuleTriggered.SpecLimitViolation or RuleTriggered.AttributeRejected);
            var isWatch = !isFailed && (!string.IsNullOrWhiteSpace(measurement.WatchReason) || legacyWarningIds.Contains(measurement.Id));
            points.Add(new ChartPoint(measurement.Id, measurement.Timestamp, measurement.Value, movingRange, violations.Count > 0, violations,
                isFailed, isWatch, isWatch ? measurement.WatchReason : ""));
            previousValue = measurement.Value;
        }

        var first = measurements.FirstOrDefault();
        var limits = first is null ? null : FindControlLimits(first);
        var specs = first is null ? null : FindSpecLimits(first);
        var mean = measurements.Length == 0 ? null : (decimal?)measurements.Average(measurement => measurement.Value);

        return new ChartDataSet(
            request.ChartType,
            points,
            mean,
            limits?.Lcl,
            limits?.Ucl,
            specs?.Lsl,
            specs?.Usl,
            specs?.Lsl?.ToString(CultureInfo.InvariantCulture),
            specs?.Usl?.ToString(CultureInfo.InvariantCulture));
    }

    private ControlLimitSet? FindControlLimits(InspectionMeasurement measurement)
    {
        return repository.ControlLimits.FirstOrDefault(limit =>
            limit.PartNum.Equals(measurement.PartNum, StringComparison.OrdinalIgnoreCase) &&
            limit.ProcessCode.Equals(measurement.ProcessCode, StringComparison.OrdinalIgnoreCase) &&
            limit.OperationSeq == measurement.OperationSeq &&
            limit.CharacteristicName.Equals(measurement.CharacteristicName, StringComparison.OrdinalIgnoreCase));
    }

    private (decimal? Lsl, decimal? Usl)? FindSpecLimits(InspectionMeasurement measurement)
    {
        var part = repository.Parts.FirstOrDefault(item => item.PartNum.Equals(measurement.PartNum, StringComparison.OrdinalIgnoreCase));
        var process = repository.Processes.FirstOrDefault(item => item.ProcessCode.Equals(measurement.ProcessCode, StringComparison.OrdinalIgnoreCase));
        if (part is null || process is null)
        {
            return null;
        }

        var operation = repository.Operations.FirstOrDefault(item =>
            item.PartId == part.Id &&
            item.ProcessId == process.Id &&
            item.OperationSeq == measurement.OperationSeq);
        if (operation is null)
        {
            return null;
        }

        var characteristic = repository.Characteristics.FirstOrDefault(item =>
            item.OperationId == operation.Id &&
            item.Name.Equals(measurement.CharacteristicName, StringComparison.OrdinalIgnoreCase));

        if (characteristic is null) return null;
        var plan = repository.InspectionPlans.FirstOrDefault(item => item.CharacteristicId == characteristic.Id &&
            item.InspectionPhase.Equals(measurement.InspectionPhase, StringComparison.OrdinalIgnoreCase));
        // A configured phase is authoritative, including deliberately absent limits.
        if (plan is not null) return (plan.Lsl, plan.Usl);
        var legacy = repository.SpecLimits.FirstOrDefault(item => item.CharacteristicId == characteristic.Id);
        return legacy is null ? null : (legacy.Lsl, legacy.Usl);
    }

    private static bool Matches(string? filter, string value)
    {
        return string.IsNullOrWhiteSpace(filter) || value.Equals(filter, StringComparison.OrdinalIgnoreCase);
    }
}
