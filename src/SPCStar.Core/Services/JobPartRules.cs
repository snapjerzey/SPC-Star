using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;

namespace SPCStar.Core.Services;

public static class JobPartRules
{
    public static string? MismatchMessage(ISpcRepository repository, string? jobNum, string? partNum)
    {
        if (string.IsNullOrWhiteSpace(jobNum) || string.IsNullOrWhiteSpace(partNum)) return null;
        bool SameJob(string value) => value.Equals(jobNum.Trim(), StringComparison.OrdinalIgnoreCase);
        var assigned = repository.Jobs.Where(job => SameJob(job.JobNum)).Select(job => job.PartNum)
            .Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        // Older jobs may have material records but no job row yet. Do not guess if their records conflict.
        if (assigned.Length == 0)
            assigned = repository.MaterialChanges.Where(row => SameJob(row.JobNum)).Select(row => row.PartNum)
                .Concat(repository.Measurements.Where(row => SameJob(row.JobNum)).Select(row => row.PartNum))
                .Concat(repository.JobPhaseCompletions.Where(row => SameJob(row.JobNum)).Select(row => row.PartNum))
                .Concat(repository.FailedInspections.Where(row => SameJob(row.JobNum)).Select(row => row.PartNum))
                .Where(value => !string.IsNullOrWhiteSpace(value)).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        if (assigned.Length > 1) return $"Job {jobNum.Trim()} has saved records for multiple parts. QA must review the job before more data is saved.";
        return assigned.Length == 1 && !assigned[0].Equals(partNum.Trim(), StringComparison.OrdinalIgnoreCase)
            ? $"Job {jobNum.Trim()} is already assigned to part {assigned[0]}. Select that part or use a different job number."
            : null;
    }

    public static ServiceResult EnsureAssigned(ISpcRepository repository, string jobNum, string partNum)
    {
        var error = MismatchMessage(repository, jobNum, partNum);
        if (error is not null) return ServiceResult.Fail(error);
        if (!repository.Jobs.Any(job => job.JobNum.Equals(jobNum.Trim(), StringComparison.OrdinalIgnoreCase)))
            repository.Jobs.Add(new Job { JobNum = jobNum.Trim(), PartNum = partNum.Trim() });
        return ServiceResult.Ok();
    }
}
