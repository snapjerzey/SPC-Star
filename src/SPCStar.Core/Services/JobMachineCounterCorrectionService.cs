using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;

namespace SPCStar.Core.Services;

public sealed record CorrectJobMachineCounterRequest(long MachineCounter, string Reason,
    long? ExpectedMachineCounter, bool IsFailed);

public sealed class JobMachineCounterCorrectionService(ISpcRepository repository)
{
    public ServiceResult Correct(string jobNum, Guid id, string actor, CorrectJobMachineCounterRequest request)
    {
        var completed = request.IsFailed ? null : repository.JobPhaseCompletions.FirstOrDefault(x => x.Id == id);
        var failed = request.IsFailed ? repository.FailedInspections.FirstOrDefault(x => x.Id == id) : null;
        var job = completed?.JobNum ?? failed?.JobNum;
        if (job is null || !job.Equals(jobNum, StringComparison.OrdinalIgnoreCase))
            return ServiceResult.Fail("Inspection was not found on this job.");
        var permissions = new PermissionService(repository);
        var owner = completed?.CompletedByUserId ?? failed!.FailedByUserId;
        if (!permissions.UserHasPermission(actor, PermissionNames.CanEditInspectionHistory) &&
            !(permissions.UserHasPermission(actor, PermissionNames.CanEnterInspections) && owner.Equals(actor, StringComparison.OrdinalIgnoreCase)))
            return ServiceResult.Fail("You can only correct the Machine Counter on your own inspections.");
        var old = completed?.MachineCounter ?? failed?.MachineCounter;
        if (old != request.ExpectedMachineCounter)
            return ServiceResult.Fail("This Machine Counter has already changed. Reload job history before correcting it.");
        if (request.MachineCounter < 0 || request.MachineCounter > 9007199254740991L)
            return ServiceResult.Fail("Machine Counter must be a non-negative whole number within the supported range.");
        if (string.IsNullOrWhiteSpace(request.Reason)) return ServiceResult.Fail("Enter a reason for the correction.");
        if (old == request.MachineCounter) return ServiceResult.Ok();
        var timestamp = completed?.CompletedAt ?? failed!.FailedAt;
        var neighboring = repository.JobPhaseCompletions.Where(x => x.Id != id && x.JobNum.Equals(job, StringComparison.OrdinalIgnoreCase))
            .Select(x => (Time:x.CompletedAt, Counter:x.MachineCounter))
            .Concat(repository.FailedInspections.Where(x => x.Id != id && x.JobNum.Equals(job, StringComparison.OrdinalIgnoreCase))
                .Select(x => (Time:x.FailedAt, Counter:x.MachineCounter))).Where(x => x.Counter.HasValue).ToArray();
        var minimum = neighboring.Where(x => x.Time < timestamp).Select(x => x.Counter!.Value).DefaultIfEmpty(0).Max();
        var maximum = neighboring.Where(x => x.Time > timestamp).Select(x => x.Counter!.Value).DefaultIfEmpty(long.MaxValue).Min();
        if (request.MachineCounter < minimum || request.MachineCounter > maximum)
            return ServiceResult.Fail($"Machine Counter must stay in job order: at least {minimum:N0}" +
                (maximum == long.MaxValue ? "." : $" and no more than {maximum:N0}."));
        if (completed is not null) completed.MachineCounter = request.MachineCounter;
        else failed!.MachineCounter = request.MachineCounter;
        repository.MachineCounterEditAudits.Add(new MachineCounterEditAudit {
            CompletionId = completed?.Id ?? Guid.Empty, FailedInspectionId = failed?.Id,
            JobNum = job, PartNum = completed?.PartNum ?? failed!.PartNum,
            ResourceId = completed?.ResourceId ?? failed!.ResourceId,
            ProcessCode = completed?.ProcessCode ?? failed!.ProcessCode,
            OperationSeq = completed?.OperationSeq ?? failed!.OperationSeq,
            InspectionPhase = completed?.InspectionPhase ?? failed!.InspectionPhase,
            OldMachineCounter = old, NewMachineCounter = request.MachineCounter,
            EditedByUserId = actor, EditedAt = DateTimeOffset.UtcNow, Reason = request.Reason.Trim()
        });
        return ServiceResult.Ok();
    }
}
