using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;

namespace SPCStar.Core.Services;

public sealed class MachineCounterSchedule(ISpcRepository repository)
{
    private Dictionary<Guid, InspectionMeasurement>? measurementsById;

    public long NextDue(string jobNum, string partNum, string processCode, int operationSeq,
        string characteristicName, int interval, int? firstDue)
    {
        var every = Math.Max(interval, 1);
        var first = Math.Max(firstDue ?? every, 1);
        var completions = repository.JobPhaseCompletions.Where(item =>
            item.JobNum.Equals(jobNum.Trim(), StringComparison.OrdinalIgnoreCase) &&
            item.PartNum.Equals(partNum.Trim(), StringComparison.OrdinalIgnoreCase) &&
            item.ProcessCode.Equals(processCode.Trim(), StringComparison.OrdinalIgnoreCase) &&
            item.OperationSeq == operationSeq && item.MachineCounter.HasValue)
            .OrderByDescending(item => item.CompletedAt).ThenByDescending(item => item.MachineCounter).ToArray();

        var run = completions.FirstOrDefault(item =>
            item.InspectionPhase.Equals("Setup", StringComparison.OrdinalIgnoreCase) ||
            item.InspectionPhase.Equals("Set Up", StringComparison.OrdinalIgnoreCase) ||
            item.InspectionPhase.Equals("Startup", StringComparison.OrdinalIgnoreCase) ||
            IsCoilChange(item.InspectionPhase));
        var firstCounter = (run?.MachineCounter ?? 0) + (run is not null && IsCoilChange(run.InspectionPhase) ? every : first);

        // A completed reading starts its next interval at the actual counter,
        // regardless of phase. Unmeasured longer-interval checks remain due.
        foreach (var completion in completions
            .Where(item => item != run && (run is null || item.CompletedAt >= run.CompletedAt))
            .OrderByDescending(item => item.MachineCounter))
        {
            measurementsById ??= repository.Measurements.ToDictionary(item => item.Id);
            if (completion.MeasurementIds.Any(id => measurementsById.TryGetValue(id, out var reading) &&
                reading.JobNum.Equals(jobNum.Trim(), StringComparison.OrdinalIgnoreCase) &&
                reading.PartNum.Equals(partNum.Trim(), StringComparison.OrdinalIgnoreCase) &&
                reading.ProcessCode.Equals(processCode.Trim(), StringComparison.OrdinalIgnoreCase) &&
                reading.OperationSeq == operationSeq &&
                InspectionSamplePositionRules.MatchesSavedName(partNum, characteristicName, reading.CharacteristicName)))
                return completion.MachineCounter!.Value + every;
        }
        return firstCounter;
    }

    private static bool IsCoilChange(string phase) =>
        phase.Equals("Coil Change", StringComparison.OrdinalIgnoreCase) ||
        phase.Equals("CoilChange", StringComparison.OrdinalIgnoreCase);
}
