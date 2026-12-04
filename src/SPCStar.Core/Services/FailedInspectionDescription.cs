using SPCStar.Core.Domain;

namespace SPCStar.Core.Services;

public static class FailedInspectionDescription
{
    public static bool IsManualEnd(FailedInspection failure) => failure.AlertId is null;

    public static string ManualEnd(FailedInspection failure)
    {
        var reason = !string.IsNullOrWhiteSpace(failure.CauseText) ? failure.CauseText.Trim()
            : !string.IsNullOrWhiteSpace(failure.Reason) ? failure.Reason.Trim() : "No reason recorded.";
        return $"Operator ended the inspection. Reason: {reason}";
    }

    public static string RecordedDetail(FailedInspection failure) =>
        IsManualEnd(failure) ? ManualEnd(failure) : failure.FailureDetail;
}
