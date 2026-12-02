using SPCStar.Core.Infrastructure;

namespace SPCStar.Core.Services;

// Used by the stopped-server updater, never exposed as an HTTP endpoint.
public sealed class SetupWorkbookMaintenanceService(ISpcRepository repository, IRepositoryPersistence persistence)
{
    public ServiceResult Apply(string workbookPath, string windowsUser, string? usersPath = null)
    {
        var users = usersPath is null ? null : UserMaintenanceService.Read(usersPath);
        var userService = new UserMaintenanceService(repository);
        if (users is not null)
        {
            var validation = userService.Validate(users);
            if (!validation.Succeeded) return validation;
        }
        using var stream = File.OpenRead(workbookPath);
        var csv = XlsxImportSupport.ReadImportSheetAsCsv(stream);
        var result = new SetupImportService(repository).ImportCsv(csv, replaceSetup: true);
        if (!result.Succeeded) return result;
        if (users is not null)
        {
            var merged = userService.Merge(users, windowsUser);
            if (!merged.Succeeded) return ServiceResult.Fail(merged.Errors);
        }
        new ChangeHistoryService(repository).AddAction(windowsUser, "Imports",
            $"Server update workbook imported: {Path.GetFileName(workbookPath)}");
        persistence.SaveChanges();
        return ServiceResult.Ok();
    }
}
