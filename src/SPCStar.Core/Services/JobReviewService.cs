using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;

namespace SPCStar.Core.Services;

public sealed record JobInspectionMeasurementDto(
    Guid Id,
    string JobNum,
    string PartNum,
    string ProcessCode,
    int OperationSeq,
    string InspectionPhase,
    string ResourceId,
    string CharacteristicName,
    CharacteristicType CharacteristicType,
    decimal Value,
    DateTimeOffset Timestamp,
    string OperatorUserId,
    string OperatorShift,
    bool IsOutOfSpec,
    bool IsOutOfControl,
    bool IsWatch = false,
    string WatchReason = "",
    int? SampleIndex = null,
    string? SampleLabel = null,
    string? ValueText = null);

public sealed record JobReviewDto(
    string PartNum,
    string JobNum,
    IReadOnlyList<JobVariableMeanRow> PartCapability,
    IReadOnlyList<JobVariableMeanRow> VariableSummary,
    IReadOnlyList<JobInspectionMeasurementDto> Measurements,
    IReadOnlyList<JobHistoryEntryDto> History);

public sealed record UpdateInspectionMeasurementRequest(
    decimal Value,
    DateTimeOffset? Timestamp = null,
    string? InspectionPhase = null,
    string? EditedByUserId = null,
    string? Reason = null);

public sealed record UpdateMachineCounterRequest(
    long? MachineCounter,
    string? EditedByUserId = null,
    string? Reason = null);

public sealed class JobReviewService(
    ISpcRepository repository,
    QaSummaryExportService qaSummaryExportService,
    JobHistoryService jobHistoryService)
{
    public ServiceResult<JobReviewDto> Build(string partNum, string jobNum, string? shift = null, DataReviewFilter? filter = null)
    {
        if (string.IsNullOrWhiteSpace(partNum))
        {
            return ServiceResult<JobReviewDto>.Fail("PartNum is required.");
        }

        if (string.IsNullOrWhiteSpace(jobNum))
        {
            return ServiceResult<JobReviewDto>.Fail("JobNum is required.");
        }

        var part = partNum.Trim();
        var job = jobNum.Trim();
        var existingJob = repository.Jobs.FirstOrDefault(item => item.JobNum.Equals(job, StringComparison.OrdinalIgnoreCase));
        if (existingJob is null)
        {
            return ServiceResult<JobReviewDto>.Fail($"Job was not found: {job}.");
        }

        if (!existingJob.PartNum.Equals(part, StringComparison.OrdinalIgnoreCase))
        {
            return ServiceResult<JobReviewDto>.Fail($"Job {job} is assigned to part {existingJob.PartNum}, not {part}.");
        }

        var summary = qaSummaryExportService.BuildJobVariableMeans([job], shift, filter);
        if (!summary.Succeeded || summary.Value is null)
        {
            return ServiceResult<JobReviewDto>.Fail(summary.Errors);
        }

        var variableIds = repository.Measurements.Where(reading => reading.JobNum.Equals(job, StringComparison.OrdinalIgnoreCase) &&
            DataReviewFilter.Text(filter?.CharacteristicName, reading.CharacteristicName)).Select(reading => reading.Id).ToHashSet();
        var history = jobHistoryService.GetForJob(job)
            .Where(entry => string.IsNullOrWhiteSpace(shift) || entry.OperatorShift.Equals(shift.Trim(), StringComparison.OrdinalIgnoreCase))
            .Where(entry => filter == null || (filter.Context(entry.ProcessCode, entry.OperationSeq,
                entry.InspectionPhase, entry.ResourceId, entry.Timestamp) &&
                (string.IsNullOrWhiteSpace(filter.CharacteristicName) ||
                    DataReviewFilter.Text(filter.CharacteristicName, entry.CharacteristicName) ||
                    (entry.MeasurementIds ?? []).Any(variableIds.Contains))))
            .ToArray();
        var ledgerMeasurementIds = history
            .Where(entry => entry.PartNum.Equals(part, StringComparison.OrdinalIgnoreCase) &&
                entry.EntryType is "PhaseComplete" or "InspectionFailed")
            .SelectMany(entry => entry.MeasurementIds ?? [])
            .ToHashSet();
        var measurements = repository.Measurements
            .Where(measurement =>
                measurement.JobNum.Equals(job, StringComparison.OrdinalIgnoreCase) &&
                measurement.PartNum.Equals(part, StringComparison.OrdinalIgnoreCase) &&
                ledgerMeasurementIds.Contains(measurement.Id))
            .OrderByDescending(measurement => measurement.Timestamp)
            .Select(ToDto)
            .ToArray();

        return ServiceResult<JobReviewDto>.Ok(new JobReviewDto(
            part,
            job,
            qaSummaryExportService.BuildPartCapability(part, shift, filter).Value ?? [],
            summary.Value,
            measurements,
            history));
    }

    public ServiceResult<JobInspectionMeasurementDto> UpdateMeasurement(Guid measurementId, UpdateInspectionMeasurementRequest request)
    {
        var measurement = repository.Measurements.FirstOrDefault(item => item.Id == measurementId);
        if (measurement is null)
        {
            return ServiceResult<JobInspectionMeasurementDto>.Fail("Inspection measurement was not found.");
        }

        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            return ServiceResult<JobInspectionMeasurementDto>.Fail("A reason is required when editing inspection history.");
        }

        var oldValue = measurement.Value;
        var oldPhase = measurement.InspectionPhase;
        var newPhase = string.IsNullOrWhiteSpace(request.InspectionPhase)
            ? measurement.InspectionPhase
            : NormalizeInspectionPhase(request.InspectionPhase);
        measurement.Value = request.Value;
        if (request.Timestamp.HasValue)
        {
            measurement.Timestamp = request.Timestamp.Value;
        }

        measurement.InspectionPhase = newPhase;
        repository.MeasurementEditAudits.Add(new MeasurementEditAudit
        {
            MeasurementId = measurement.Id,
            JobNum = measurement.JobNum,
            PartNum = measurement.PartNum,
            ResourceId = measurement.ResourceId,
            CharacteristicName = measurement.CharacteristicName,
            OldValue = oldValue,
            NewValue = measurement.Value,
            OldInspectionPhase = oldPhase,
            NewInspectionPhase = measurement.InspectionPhase,
            EditedByUserId = string.IsNullOrWhiteSpace(request.EditedByUserId) ? "unknown" : request.EditedByUserId.Trim(),
            EditedAt = DateTimeOffset.UtcNow,
            Reason = request.Reason.Trim()
        });

        return ServiceResult<JobInspectionMeasurementDto>.Ok(ToDto(measurement));
    }

    public ServiceResult<JobPhaseCompletion> UpdateMachineCounter(Guid completionId, UpdateMachineCounterRequest request)
    {
        var completion = repository.JobPhaseCompletions.FirstOrDefault(item => item.Id == completionId);
        if (completion is null)
        {
            return ServiceResult<JobPhaseCompletion>.Fail("Completed inspection was not found.");
        }

        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            return ServiceResult<JobPhaseCompletion>.Fail("A reason is required when editing inspection history.");
        }

        if (request.MachineCounter < 0)
        {
            return ServiceResult<JobPhaseCompletion>.Fail("Machine Counter cannot be negative.");
        }

        var oldMachineCounter = completion.MachineCounter;
        completion.MachineCounter = request.MachineCounter;
        repository.MachineCounterEditAudits.Add(new MachineCounterEditAudit
        {
            CompletionId = completion.Id,
            JobNum = completion.JobNum,
            PartNum = completion.PartNum,
            ResourceId = completion.ResourceId,
            ProcessCode = completion.ProcessCode,
            OperationSeq = completion.OperationSeq,
            InspectionPhase = completion.InspectionPhase,
            OldMachineCounter = oldMachineCounter,
            NewMachineCounter = completion.MachineCounter,
            EditedByUserId = string.IsNullOrWhiteSpace(request.EditedByUserId) ? "unknown" : request.EditedByUserId.Trim(),
            EditedAt = DateTimeOffset.UtcNow,
            Reason = request.Reason.Trim()
        });

        return ServiceResult<JobPhaseCompletion>.Ok(completion);
    }

    private JobInspectionMeasurementDto ToDto(InspectionMeasurement measurement)
    {
        var spec = FindSpecLimit(measurement);
        var control = FindControlLimit(measurement);
        var isOutOfSpec = spec is not null && (measurement.Value < spec.Lsl || measurement.Value > spec.Usl);
        var isOutOfControl = !isOutOfSpec && control is not null && (measurement.Value < control.Lcl || measurement.Value > control.Ucl);

        return new JobInspectionMeasurementDto(
            measurement.Id,
            measurement.JobNum,
            measurement.PartNum,
            measurement.ProcessCode,
            measurement.OperationSeq,
            measurement.InspectionPhase,
            measurement.ResourceId,
            measurement.CharacteristicName,
            FindCharacteristic(measurement)?.Type ?? CharacteristicType.Variable,
            measurement.Value,
            measurement.Timestamp,
            measurement.OperatorUserId,
            measurement.OperatorShift,
            isOutOfSpec,
            isOutOfControl,
            !string.IsNullOrWhiteSpace(measurement.WatchReason),
            measurement.WatchReason,
            measurement.SampleIndex,
            InspectionSamplePositionRules.DisplayLabel(measurement),
            MeasurementValueText(measurement));
    }

    private string MeasurementValueText(InspectionMeasurement measurement)
    {
        var characteristic = FindCharacteristic(measurement);
        if (characteristic?.Type == CharacteristicType.Attribute) return measurement.Value.ToString(System.Globalization.CultureInfo.InvariantCulture);
        if (InspectionIdentifierRules.IsIdentifier(measurement.CharacteristicName) && decimal.Truncate(measurement.Value) == measurement.Value)
            return measurement.Value.ToString("0", System.Globalization.CultureInfo.InvariantCulture);
        var plan = repository.InspectionPlans.FirstOrDefault(p => p.CharacteristicId == characteristic?.Id &&
            NormalizeInspectionPhase(p.InspectionPhase).Equals(NormalizeInspectionPhase(measurement.InspectionPhase), StringComparison.OrdinalIgnoreCase));
        var legacy = plan is null ? FindSpecLimit(measurement) : null;
        static int Scale(decimal? number) => number.HasValue ? (decimal.GetBits(number.Value)[3] >> 16) & 0xff : 0;
        var precision = Math.Max(Scale(measurement.Value), Math.Max(Scale(plan?.Lsl ?? legacy?.Lsl), Scale(plan?.Usl ?? legacy?.Usl)));
        return measurement.Value.ToString($"F{precision}", System.Globalization.CultureInfo.InvariantCulture);
    }

    private SpecLimit? FindSpecLimit(InspectionMeasurement measurement)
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

        return characteristic is null
            ? null
            : repository.SpecLimits.FirstOrDefault(item => item.CharacteristicId == characteristic.Id);
    }

    private Characteristic? FindCharacteristic(InspectionMeasurement measurement)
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
        return operation is null
            ? null
            : repository.Characteristics.FirstOrDefault(item =>
                item.OperationId == operation.Id &&
                item.Name.Equals(measurement.CharacteristicName, StringComparison.OrdinalIgnoreCase));
    }

    private ControlLimitSet? FindControlLimit(InspectionMeasurement measurement)
    {
        return repository.ControlLimits.FirstOrDefault(item =>
            item.PartNum.Equals(measurement.PartNum, StringComparison.OrdinalIgnoreCase) &&
            item.ProcessCode.Equals(measurement.ProcessCode, StringComparison.OrdinalIgnoreCase) &&
            item.OperationSeq == measurement.OperationSeq &&
            item.CharacteristicName.Equals(measurement.CharacteristicName, StringComparison.OrdinalIgnoreCase));
    }

    private static string NormalizeInspectionPhase(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return "In Process";
        }

        var phase = value.Trim();
        if (phase.Equals("Startup", StringComparison.OrdinalIgnoreCase))
        {
            return "Startup";
        }
        if (phase.Equals("Spool", StringComparison.OrdinalIgnoreCase) ||
            phase.Equals("Spool Start", StringComparison.OrdinalIgnoreCase))
        {
            return "Spool";
        }
        if (phase.Equals("End of Spool", StringComparison.OrdinalIgnoreCase) ||
            phase.Equals("EndOfSpool", StringComparison.OrdinalIgnoreCase) ||
            phase.Equals("Spool End", StringComparison.OrdinalIgnoreCase))
        {
            return "End of Spool";
        }

        return phase.Equals("Set Up", StringComparison.OrdinalIgnoreCase) ||
            phase.Equals("Setup", StringComparison.OrdinalIgnoreCase)
            ? "Setup"
            : phase.Equals("Coil Change", StringComparison.OrdinalIgnoreCase) ||
                phase.Equals("CoilChange", StringComparison.OrdinalIgnoreCase)
                ? "Coil Change"
                : phase.Equals("In Process", StringComparison.OrdinalIgnoreCase) ||
                    phase.Equals("InProcess", StringComparison.OrdinalIgnoreCase)
                    ? "In Process"
                    : phase;
    }
}


