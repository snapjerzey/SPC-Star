namespace SPCStar.Core.Services;

public static class InspectionIdentifierRules
{
    public static bool IsIdentifier(string? name) => name?.Trim().ToLowerInvariant() is
        "box" or "box #" or "box number" or "tote" or "tote #" or "tote number" or
        "serial #" or "serial number" or "serial number / box number";
}
