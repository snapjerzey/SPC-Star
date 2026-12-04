using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using System.Text.RegularExpressions;

namespace SPCStar.Core.Services;

public sealed record MaterialChangeLogEntry(
    string JobNum,
    string PartNum,
    string MaterialPartNum,
    string OldLotNum,
    string NewLotNum,
    decimal? QuantityLoaded,
    string ResourceId,
    string OperatorUserId,
    DateTimeOffset Timestamp,
    string Reason,
    string? DeviceId = null,
    string? ClientRecordId = null,
    DateTimeOffset? SubmittedAt = null,
    string? MaterialName = null,
    string? MaterialDescription = null);

public sealed record UpdateMaterialLotRequest(
    string NewLotNum,
    string EditedByUserId,
    DateTimeOffset? EditedAt = null);

public sealed class MaterialChangeLogService(ISpcRepository repository, PermissionService? permissionService = null)
{
    private const int MaxLotNumberLength = 20;

    public ServiceResult<MaterialChangeLog> Record(MaterialChangeLogEntry entry)
    {
        var errors = Validate(entry);
        var jobPartError = JobPartRules.MismatchMessage(repository, entry.JobNum, entry.PartNum);
        if (jobPartError is not null) errors.Add(jobPartError);
        var part = repository.Parts.FirstOrDefault(item => item.PartNum.Equals(entry.PartNum?.Trim(), StringComparison.OrdinalIgnoreCase));
        var fields = repository.PartMaterialFields.Where(field => field.PartId == part?.Id &&
            field.MaterialPartNum.Equals(entry.MaterialPartNum?.Trim(), StringComparison.OrdinalIgnoreCase)).ToArray();
        var matchingField = fields.FirstOrDefault(field => string.IsNullOrWhiteSpace(entry.MaterialName) ||
            field.MaterialName.Equals(entry.MaterialName.Trim(), StringComparison.OrdinalIgnoreCase));
        var fieldNames = fields
            .Select(field => field.MaterialName).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        if (matchingField is null && !MatchesLegacyLotField(part?.Id, entry))
            errors.Add("Material part number must match the material assigned to this part in Parts & Inspections. Reload the inspection; material part numbers cannot be changed here.");
        if (fieldNames.Length > 1 && string.IsNullOrWhiteSpace(entry.MaterialName))
            errors.Add("Material field name is required when multiple material fields use the same part number. Reload the inspection before saving.");
        if (errors.Count > 0)
        {
            return ServiceResult<MaterialChangeLog>.Fail(errors);
        }

        var duplicate = FindDuplicate(entry.DeviceId, entry.ClientRecordId);
        if (duplicate is not null)
        {
            return ServiceResult<MaterialChangeLog>.Ok(duplicate);
        }

        var assignment = JobPartRules.EnsureAssigned(repository, entry.JobNum, entry.PartNum);
        if (!assignment.Succeeded) return ServiceResult<MaterialChangeLog>.Fail(assignment.Errors);

        var log = new MaterialChangeLog
        {
            ClientRecordId = CleanOptional(entry.ClientRecordId),
            DeviceId = CleanOptional(entry.DeviceId),
            JobNum = entry.JobNum.Trim(),
            PartNum = entry.PartNum.Trim(),
            MaterialPartNum = matchingField?.MaterialPartNum.Trim() ?? entry.MaterialPartNum.Trim(),
            MaterialName = matchingField?.MaterialName ?? CleanOptional(entry.MaterialName) ?? "",
            MaterialDescription = matchingField?.MaterialDescription ?? CleanOptional(entry.MaterialDescription) ?? "",
            OldLotNum = string.IsNullOrWhiteSpace(entry.OldLotNum)
                ? JobMaterialRules.CurrentIssue(repository, entry.JobNum, entry.PartNum, entry.MaterialPartNum, entry.MaterialName)?.NewLotNum ?? ""
                : entry.OldLotNum.Trim(),
            NewLotNum = entry.NewLotNum.Trim(),
            QuantityLoaded = entry.QuantityLoaded,
            ResourceId = entry.ResourceId.Trim(),
            OperatorUserId = entry.OperatorUserId.Trim(),
            Timestamp = entry.Timestamp,
            Reason = entry.Reason.Trim(),
            SubmittedAt = entry.SubmittedAt ?? entry.Timestamp,
            SyncedAt = DateTimeOffset.UtcNow
        };

        log.MaterialName = JobMaterialRules.MaterialName(repository, log);
        log.MaterialDescription = JobMaterialRules.MaterialDescription(repository, log);
        repository.MaterialChanges.Add(log);
        return ServiceResult<MaterialChangeLog>.Ok(log);
    }

    public ServiceResult<MaterialChangeLog> UpdateLot(Guid materialChangeId, UpdateMaterialLotRequest request)
    {
        var log = repository.MaterialChanges.FirstOrDefault(item => item.Id == materialChangeId);
        if (log is null)
        {
            return ServiceResult<MaterialChangeLog>.Fail("Material change entry was not found.");
        }

        var errors = new List<string>();
        Required(request.NewLotNum, nameof(request.NewLotNum), errors);
        Required(request.EditedByUserId, nameof(request.EditedByUserId), errors);
        ValidateLotLength(request.NewLotNum, nameof(request.NewLotNum), errors);
        if (errors.Count > 0)
        {
            return ServiceResult<MaterialChangeLog>.Fail(errors);
        }

        var editedBy = request.EditedByUserId.Trim();
        if (!CanEditMaterialLot(editedBy))
        {
            return ServiceResult<MaterialChangeLog>.Fail("Only QA or System Manager access can edit material lot history.");
        }

        var newLot = request.NewLotNum.Trim();
        if (log.NewLotNum.Equals(newLot, StringComparison.OrdinalIgnoreCase))
        {
            return ServiceResult<MaterialChangeLog>.Ok(log);
        }

        var oldLot = log.NewLotNum;
        var editedAt = request.EditedAt ?? DateTimeOffset.UtcNow;
        log.NewLotNum = newLot;
        repository.JobNotes.Add(new JobNote
        {
            JobNum = log.JobNum,
            PartNum = log.PartNum,
            ResourceId = log.ResourceId,
            OperatorUserId = editedBy,
            Timestamp = editedAt,
            NoteText = $"Material lot corrected for {JobMaterialRules.MaterialName(repository, log)} ({log.MaterialPartNum}) from {oldLot} to {newLot}."
        });

        return ServiceResult<MaterialChangeLog>.Ok(log);
    }

    private MaterialChangeLog? FindDuplicate(string? deviceId, string? clientRecordId)
    {
        if (string.IsNullOrWhiteSpace(deviceId) || string.IsNullOrWhiteSpace(clientRecordId))
        {
            return null;
        }

        return repository.MaterialChanges.FirstOrDefault(item =>
            item.DeviceId?.Equals(deviceId.Trim(), StringComparison.OrdinalIgnoreCase) == true &&
            item.ClientRecordId?.Equals(clientRecordId.Trim(), StringComparison.OrdinalIgnoreCase) == true);
    }

    private bool MatchesLegacyLotField(Guid? partId, MaterialChangeLogEntry entry)
    {
        if (partId is null) return false;
        return repository.PartJobDataFields.Where(field => field.PartId == partId &&
                (field.FieldName.Contains("bimetal lot", StringComparison.OrdinalIgnoreCase) ||
                 field.FieldName.Contains("material lot", StringComparison.OrdinalIgnoreCase)))
            .Select(field => Regex.Replace(Regex.Replace(field.FieldName.Replace("#", ""), @"\blot\b", "", RegexOptions.IgnoreCase), @"\s+", " ").Trim())
            .Any(name => name.Equals(entry.MaterialPartNum?.Trim(), StringComparison.OrdinalIgnoreCase) &&
                name.Equals(entry.MaterialName?.Trim(), StringComparison.OrdinalIgnoreCase));
    }

    private static List<string> Validate(MaterialChangeLogEntry entry)
    {
        var errors = new List<string>();
        Required(entry.JobNum, nameof(entry.JobNum), errors);
        Required(entry.PartNum, nameof(entry.PartNum), errors);
        Required(entry.MaterialPartNum, nameof(entry.MaterialPartNum), errors);
        Required(entry.NewLotNum, nameof(entry.NewLotNum), errors);
        Required(entry.ResourceId, nameof(entry.ResourceId), errors);
        Required(entry.OperatorUserId, nameof(entry.OperatorUserId), errors);
        Required(entry.Reason, nameof(entry.Reason), errors);
        ValidateLotLength(entry.OldLotNum, nameof(entry.OldLotNum), errors);
        ValidateLotLength(entry.NewLotNum, nameof(entry.NewLotNum), errors);
        if (entry.QuantityLoaded.HasValue && entry.QuantityLoaded.Value <= 0)
        {
            errors.Add("QuantityLoaded must be greater than zero when provided.");
        }

        return errors;
    }

    private static void Required(string value, string field, List<string> errors)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            errors.Add($"{field} is required.");
        }
    }

    private bool CanEditMaterialLot(string userName)
    {
        if (permissionService is null)
        {
            return true;
        }

        return permissionService.UserHasPermission(userName, PermissionNames.CanManageInspectionPlans) ||
            permissionService.UserHasPermission(userName, PermissionNames.CanUseGodMode);
    }

    private static void ValidateLotLength(string? value, string field, List<string> errors)
    {
        if (!string.IsNullOrWhiteSpace(value) && value.Trim().Length > MaxLotNumberLength)
        {
            errors.Add($"{field} cannot exceed {MaxLotNumberLength} characters.");
        }
    }

    private static string? CleanOptional(string? value)
    {
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }
}
