using SPCStar.Core.Infrastructure;

namespace SPCStar.Core.Services;

public sealed record InspectionOrderChange(string ProcessCode, int OperationSeq, string CharacteristicName,
    string InspectionPhase, int DisplayOrder);

public sealed record SavePartInspectionRequest(string PartNum,
    IReadOnlyList<UpsertInspectionSetupRequest> Inspections,
    IReadOnlyList<DeleteInspectionSetupPhaseRequest> RemovedPhases,
    IReadOnlyList<UpsertPartJobDataFieldRequest> JobDataFields,
    IReadOnlyList<UpsertPartMaterialFieldRequest> MaterialFields,
    IReadOnlyList<InspectionOrderChange>? InspectionOrders = null);

public sealed class PartInspectionSaveService(IAtomicSetupPersistence persistence)
{
    public ServiceResult Save(SavePartInspectionRequest request, string actor, string? groupId = null)
    {
        if (string.IsNullOrWhiteSpace(request.PartNum) || request.Inspections is null ||
            request.RemovedPhases is null || request.JobDataFields is null || request.MaterialFields is null)
            return ServiceResult.Fail("A part and its configuration changes are required.");
        var parts = request.Inspections.Select(r => r.PartNum).Concat(request.RemovedPhases.Select(r => r.PartNum))
            .Concat(request.JobDataFields.Select(r => r.PartNum)).Concat(request.MaterialFields.Select(r => r.PartNum));
        if (parts.Any(part => !string.Equals(part?.Trim(), request.PartNum.Trim(), StringComparison.OrdinalIgnoreCase)))
            return ServiceResult.Fail("All changes must belong to the selected part.");

        return persistence.SaveSetup(staged =>
        {
            var history = new ChangeHistoryService(staged);
            var before = history.Capture();
            var service = new SetupManagementService(staged);
            // Remove old phases before renaming variables; add plans before fields for new parts.
            foreach (var row in request.RemovedPhases)
            {
                var result = service.DeleteInspectionSetupPhase(row);
                if (!result.Succeeded) return result;
            }
            foreach (var row in request.Inspections)
            {
                var result = service.UpsertInspectionSetup(row);
                if (!result.Succeeded) return ServiceResult.Fail(result.Errors);
            }
            var configured = from part in staged.Parts
                join operation in staged.Operations on part.Id equals operation.PartId
                join characteristic in staged.Characteristics on operation.Id equals characteristic.OperationId
                where part.PartNum.Equals(request.PartNum.Trim(), StringComparison.OrdinalIgnoreCase) && characteristic.MeasurementsPerSample is > 0
                select characteristic;
            foreach (var characteristic in configured)
                foreach (var plan in staged.InspectionPlans.Where(p => p.CharacteristicId == characteristic.Id))
                {
                    var sections = InspectionSamplePositionRules.IsGroupedLayout(characteristic.SampleLayout) ? 2 : 1;
                    var expected = (long)plan.SamplesPerSection.GetValueOrDefault() * characteristic.MeasurementsPerSample!.Value * sections;
                    if (plan.SamplesPerSection is not > 0 || (characteristic.Type == Domain.CharacteristicType.Variable ? expected : 1) != plan.SampleSize)
                        return ServiceResult.Fail($"Configure consistent samples per section for every phase of {characteristic.Name}.");
                }
            foreach (var row in request.JobDataFields)
            {
                var result = service.UpsertPartJobDataField(row);
                if (!result.Succeeded) return ServiceResult.Fail(result.Errors);
            }
            foreach (var row in request.MaterialFields)
            {
                var result = service.UpsertPartMaterialField(row);
                if (!result.Succeeded) return ServiceResult.Fail(result.Errors);
            }
            var orderChanges = new Dictionary<Guid, int>();
            foreach (var row in request.InspectionOrders ?? [])
            {
                var matches = (from part in staged.Parts
                    join operation in staged.Operations on part.Id equals operation.PartId
                    join process in staged.Processes on operation.ProcessId equals process.Id
                    join characteristic in staged.Characteristics on operation.Id equals characteristic.OperationId
                    join plan in staged.InspectionPlans on characteristic.Id equals plan.CharacteristicId
                    where part.PartNum.Equals(request.PartNum.Trim(), StringComparison.OrdinalIgnoreCase) &&
                        process.ProcessCode.Equals(row.ProcessCode, StringComparison.OrdinalIgnoreCase) &&
                        operation.OperationSeq == row.OperationSeq &&
                        characteristic.Name.Equals(row.CharacteristicName, StringComparison.OrdinalIgnoreCase) &&
                        plan.InspectionPhase.Equals(row.InspectionPhase, StringComparison.OrdinalIgnoreCase)
                    select plan).ToArray();
                if (matches.Length != 1 || row.DisplayOrder < 1 || !orderChanges.TryAdd(matches[0].Id, row.DisplayOrder))
                    return ServiceResult.Fail("Inspection order must identify one existing variable and a positive position.");
            }
            foreach (var plan in staged.InspectionPlans.Where(p => orderChanges.ContainsKey(p.Id)))
                plan.DisplayOrder = orderChanges[plan.Id];
            history.RecordSaved(before, actor, "Parts & Inspections", groupId: groupId);
            return ServiceResult.Ok();
        });
    }
}
