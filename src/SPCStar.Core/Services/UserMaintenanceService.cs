using System.Text.Json;
using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;

namespace SPCStar.Core.Services;

public sealed record MaintenanceUser(string UserName, string[] Roles, string Shift,
    string[] ProductGroups, string? PasswordHash, string? PasswordSalt);
public sealed record UserMaintenanceManifest(int FormatVersion, MaintenanceUser[] Users);
public sealed record UserMaintenanceResult(int Added, int Updated);

// Private, stopped-server input. Never exposed through an HTTP endpoint.
public sealed class UserMaintenanceService(ISpcRepository repository)
{
    public static UserMaintenanceManifest Read(string path) =>
        JsonSerializer.Deserialize<UserMaintenanceManifest>(File.ReadAllText(path),
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
        ?? throw new InvalidDataException("User update file is empty.");

    private static InMemorySpcRepository RoleCatalog()
    {
        var catalog = new InMemorySpcRepository();
        SeedData.SeedSecurity(catalog);
        return catalog;
    }

    public ServiceResult Validate(UserMaintenanceManifest manifest)
    {
        if (manifest.FormatVersion != 1 || manifest.Users is not { Length: > 0 })
            return ServiceResult.Fail("User update format is unsupported or contains no users.");
        if (repository.Users.GroupBy(u => u.UserName, StringComparer.OrdinalIgnoreCase).Any(g => g.Count() > 1))
            return ServiceResult.Fail("Pilot contains duplicate usernames; user update was not applied.");

        var catalog = RoleCatalog();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var user in manifest.Users)
        {
            if (user is null || string.IsNullOrWhiteSpace(user.UserName) || !seen.Add(user.UserName.Trim()))
                return ServiceResult.Fail("User update contains a missing or duplicate username.");
            if (user.Roles is not { Length: > 0 } || user.Roles.Any(name => string.IsNullOrWhiteSpace(name) ||
                !catalog.Roles.Any(role => role.Name.Equals(name.Trim(), StringComparison.OrdinalIgnoreCase))))
                return ServiceResult.Fail("User update contains an unsupported access level.");
            if (user.ProductGroups is null || user.ProductGroups.Any(string.IsNullOrWhiteSpace))
                return ServiceResult.Fail("User update contains invalid product group access.");
            if (!repository.Users.Any(u => u.UserName.Equals(user.UserName.Trim(), StringComparison.OrdinalIgnoreCase)) &&
                !ValidCredential(user.PasswordHash, user.PasswordSalt))
                return ServiceResult.Fail("A new account is missing valid sign-in credentials.");
        }

        var hasManager = manifest.Users.Any(u => u.Roles.Any(r => r.Trim().Equals(RoleNames.GOD, StringComparison.OrdinalIgnoreCase))) ||
            repository.Users.Any(u => !seen.Contains(u.UserName) && u.Roles.Any(r => r.Name == RoleNames.GOD));
        return hasManager ? ServiceResult.Ok() : ServiceResult.Fail("User update would leave no System Manager account.");
    }

    public ServiceResult<UserMaintenanceResult> Merge(UserMaintenanceManifest manifest, string actor)
    {
        var validation = Validate(manifest);
        if (!validation.Succeeded) return ServiceResult<UserMaintenanceResult>.Fail(validation.Errors);
        var catalog = RoleCatalog();
        var added = 0;
        var updated = 0;
        foreach (var source in manifest.Users)
        {
            var user = repository.Users.FirstOrDefault(u => u.UserName.Equals(source.UserName.Trim(), StringComparison.OrdinalIgnoreCase));
            if (user is null)
            {
                user = new User { UserName = source.UserName.Trim(), PasswordHash = source.PasswordHash!, PasswordSalt = source.PasswordSalt! };
                repository.Users.Add(user);
                added++;
            }
            else updated++;

            user.Roles.Clear();
            foreach (var name in source.Roles.Select(r => r.Trim()).Distinct(StringComparer.OrdinalIgnoreCase))
            {
                var role = repository.Roles.FirstOrDefault(r => r.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
                if (role is null)
                {
                    role = catalog.Roles.First(r => r.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
                    repository.Roles.Add(role);
                }
                user.Roles.Add(role);
            }
            user.Shift = source.Shift?.Trim() ?? "";
            user.ProductGroups.Clear();
            user.ProductGroups.AddRange(source.ProductGroups.Select(g => g.Trim()).Distinct(StringComparer.OrdinalIgnoreCase));
        }
        new ChangeHistoryService(repository).AddAction(actor, "Imports",
            $"Server update users merged: {added} added, {updated} matched; pilot passwords and pilot-only accounts preserved.");
        return ServiceResult<UserMaintenanceResult>.Ok(new(added, updated));
    }

    private static bool ValidCredential(string? hash, string? salt)
    {
        try { return hash is not null && salt is not null && Convert.FromBase64String(hash).Length == 32 && Convert.FromBase64String(salt).Length == 16; }
        catch (FormatException) { return false; }
    }
}
