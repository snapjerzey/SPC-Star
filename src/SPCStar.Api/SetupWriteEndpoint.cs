using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;

public sealed class SetupWriteEndpoint(AuthSessionService auth,
    PermissionService permissions, IRepositoryPersistence persistence)
{
    private readonly object sync = new();
    public IResult RunOperational(string? jobNum, Func<ISpcRepository, IResult> update,
        string? actor = null, string? source = null, ChangeHistoryTarget? target = null, string? reason = null,
        bool actionOnly = false)
    {
        if (persistence is not IAtomicSetupPersistence atomic)
            return Results.Problem("This storage provider does not support atomic saves.");
        lock (sync)
        {
            IResult result = Results.Problem("Nothing was saved.");
            try
            {
                atomic.SaveOperational(jobNum, staged =>
                {
                    var stagedHistory = new ChangeHistoryService(staged);
                    var before = source is null || actionOnly ? null : stagedHistory.Capture(target);
                    result = update(staged);
                    if (result is not IStatusCodeHttpResult status || status.StatusCode is not (>= 200 and < 300))
                        return ServiceResult.Fail("Save was rejected.");
                    if (source is not null)
                    {
                        if (actionOnly) stagedHistory.AddAction(actor!, "Admin", source);
                        else stagedHistory.RecordSaved(before!, actor!, source, target: target, reason: reason);
                    }
                    return ServiceResult.Ok();
                });
                return result;
            }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException or Microsoft.Data.Sqlite.SqliteException)
            {
                return Results.Problem("Save failed. Nothing from this request was saved. Your entries can be retried.");
            }
        }
    }

    public IResult RunConfiguration(HttpContext context, string source, ConfigurationArea area,
        Func<ISpcRepository, IResult> update, bool isImport = false)
    {
        var actor = ResolveActor(context, isImport);
        if (!actor.Succeeded) return Results.Json(new { errors = actor.Errors }, statusCode: 403);
        return ObserveConfiguration(actor.Value!, source, area, update, isImport, GroupId(context));
    }

    public IResult ObserveConfiguration(string actor, string source, ConfigurationArea area,
        Func<ISpcRepository, IResult> update, bool isImport = false, string? groupId = null)
    {
        if (persistence is not IAtomicSetupPersistence atomic)
            return Results.Problem("This storage provider does not support atomic configuration saves.");
        lock (sync)
        {
            IResult result = Results.Problem("No configuration changes were saved.");
            try
            {
                atomic.SaveConfiguration(area, staged =>
                {
                    var stagedHistory = new ChangeHistoryService(staged);
                    var before = isImport ? null : stagedHistory.Capture();
                    result = update(staged);
                    if (result is not IStatusCodeHttpResult status || status.StatusCode is not (>= 200 and < 300))
                        return ServiceResult.Fail("Configuration update was rejected.");
                    if (isImport) stagedHistory.AddAction(actor, "Imports", source, groupId);
                    else stagedHistory.RecordSaved(before!, actor, source, groupId: groupId);
                    return ServiceResult.Ok();
                });
                return result;
            }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException or Microsoft.Data.Sqlite.SqliteException)
            {
                return Results.Problem("The changes could not be saved. The configuration is unchanged. Try again.");
            }
        }
    }

    public IResult SavePart(HttpContext context, SavePartInspectionRequest request)
    {
        var actor = ResolveActor(context);
        if (!actor.Succeeded) return Results.Json(new { errors = actor.Errors }, statusCode: 403);
        if (persistence is not IAtomicSetupPersistence atomic)
            return Results.Problem("This storage provider does not support atomic configuration saves.");
        lock (sync)
        {
            try
            {
                var result = new PartInspectionSaveService(atomic).Save(request, actor.Value!, GroupId(context));
                return result.Succeeded ? Results.Ok(new { saved = true }) : Results.BadRequest(new { errors = result.Errors });
            }
            catch (Exception error) when (error is IOException or Microsoft.Data.Sqlite.SqliteException)
            {
                return Results.Problem("The changes could not be saved. The configuration is unchanged. Try again.");
            }
        }
    }

    public string RequestActor(HttpContext context, string? recordedUser = null)
    {
        var user = context.Request.Headers["X-SPCStar-User"].ToString();
        return auth.ValidateSession(user, context.Request.Headers["X-SPCStar-Session"].ToString())
            ? user : string.IsNullOrWhiteSpace(recordedUser) ? "Unknown" : recordedUser;
    }

    private static string? GroupId(HttpContext context) => Guid.TryParse(context.Request.Headers["X-SPCStar-Change-Group"], out var id) ? id.ToString() : null;

    public ServiceResult<string> ResolveActor(HttpContext context, bool isImport = false)
    {
        var user = context.Request.Headers["X-SPCStar-User"].ToString();
        var token = context.Request.Headers["X-SPCStar-Session"].ToString();
        var permission = isImport ? PermissionNames.CanImportSetupData : PermissionNames.CanManageInspectionPlans;
        if (auth.ValidateSession(user, token) && permissions.UserHasPermission(user, permission))
            return ServiceResult<string>.Ok(user.Trim());
        return ServiceResult<string>.Fail(isImport ? "Import is restricted to signed-in System Managers."
            : "Sign in with Parts & Inspections access before updating setup.");
    }
}
