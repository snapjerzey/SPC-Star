using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;

namespace SPCStar.Core.Services;

public sealed record LoadJobRequest(string PartNum);

public sealed class JobLoadService(ISpcRepository repository)
{
    public ServiceResult<Job> Load(string jobNum, LoadJobRequest request)
    {
        if (string.IsNullOrWhiteSpace(jobNum)) return ServiceResult<Job>.Fail("Job number is required.");
        if (string.IsNullOrWhiteSpace(request.PartNum)) return ServiceResult<Job>.Fail("Part number is required.");
        var part = repository.Parts.FirstOrDefault(item => item.PartNum.Equals(request.PartNum.Trim(), StringComparison.OrdinalIgnoreCase));
        if (part is null) return ServiceResult<Job>.Fail("Select a configured part before creating the job.");
        var assigned = JobPartRules.EnsureAssigned(repository, jobNum, part.PartNum);
        return assigned.Succeeded
            ? ServiceResult<Job>.Ok(repository.Jobs.First(item => item.JobNum.Equals(jobNum.Trim(), StringComparison.OrdinalIgnoreCase)))
            : ServiceResult<Job>.Fail(assigned.Errors);
    }
}
