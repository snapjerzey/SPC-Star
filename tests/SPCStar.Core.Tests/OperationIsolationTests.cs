using System.Text.Json;
using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class OperationIsolationTests
{
    private static UpsertInspectionSetupRequest Input(string part, string process = "Shared", string phase = "Setup") =>
        new(part, "Constructed test part", "General Production", process, process, 10,
            "Dimension", CharacteristicType.Variable, null, 1m, 2m, null, null, "in", 2,
            FrequencyType.Event, 1, FrequencyUnit.StartOfJob, "SpecLimitOnly", InspectionPhase: phase);

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void RenameIsPartScopedAndFollowUpPhaseSavesKeepExistingIdentities(bool destinationExists)
    {
        var repository = new InMemorySpcRepository();
        var service = new SetupManagementService(repository);
        foreach (var request in new[] { Input("A"), Input("A", phase:"Startup"), Input("B"), Input("B", phase:"Startup") })
            Assert.True(service.UpsertInspectionSetup(request).Succeeded);
        if (destinationExists) Assert.True(service.UpsertInspectionSetup(Input("C", "Renamed")).Succeeded);
        var query = new SetupQueryService(repository);
        var other = JsonSerializer.Serialize(query.GetInspectionPlans("B"));
        var operation = repository.Operations.First(o => repository.Parts.Single(p => p.Id == o.PartId).PartNum == "A");
        var operationId = operation.Id;
        var planIds = repository.InspectionPlans.Select(p => p.Id).Order().ToArray();
        var characteristicIds = repository.Characteristics.Select(c => c.Id).Order().ToArray();
        foreach (var phase in new[] { "Setup", "Startup" })
            Assert.True(service.UpsertInspectionSetup(Input("A", "Renamed", phase) with { OriginalProcessCode="Shared", OriginalOperationSeq=10 }).Succeeded);
        Assert.Equal(other, JsonSerializer.Serialize(query.GetInspectionPlans("B")));
        Assert.Equal(operationId, operation.Id);
        Assert.Equal(planIds, repository.InspectionPlans.Select(p => p.Id).Order());
        Assert.Equal(characteristicIds, repository.Characteristics.Select(c => c.Id).Order());
        Assert.All(query.GetInspectionPlans("A"), p => { Assert.Equal("Renamed", p.ProcessCode); Assert.Equal(2, p.SampleSize); Assert.Equal(1m,p.Lsl); Assert.Equal(2m,p.Usl); });
        Assert.Equal(2, repository.Processes.Count);
        if (destinationExists) Assert.All(query.GetInspectionPlans("C"), p => Assert.Equal("Renamed",p.ProcessCode));
    }

    [Fact]
    public void RenameDoesNotChangeAnotherOperationOnTheSamePart()
    {
        var repository = new InMemorySpcRepository();
        var service = new SetupManagementService(repository);
        Assert.True(service.UpsertInspectionSetup(Input("A")).Succeeded);
        Assert.True(service.UpsertInspectionSetup(Input("A") with {OperationSeq=20}).Succeeded);
        Assert.True(service.UpsertInspectionSetup(Input("A","Renamed") with {OriginalProcessCode="Shared",OriginalOperationSeq=10}).Succeeded);
        var plans = new SetupQueryService(repository).GetInspectionPlans("A");
        Assert.Equal("Shared",plans.Single(p => p.OperationSeq==20).ProcessCode);
        Assert.Equal("Renamed",plans.Single(p => p.OperationSeq==10).ProcessCode);
    }

    [Fact]
    public void RenameCollisionIsRejectedWithoutChangingAnyData()
    {
        var repository = new InMemorySpcRepository();
        var service = new SetupManagementService(repository);
        Assert.True(service.UpsertInspectionSetup(Input("A")).Succeeded);
        Assert.True(service.UpsertInspectionSetup(Input("A","Occupied")).Succeeded);
        var before = JsonSerializer.Serialize(repository);
        var result = service.UpsertInspectionSetup(Input("A","Occupied") with {OriginalProcessCode="Shared",PartDescription="Must not change"});
        Assert.False(result.Succeeded);
        Assert.Equal(before,JsonSerializer.Serialize(repository));
    }

    [Fact]
    public void FollowUpPhaseRemovalFindsRenamedOperationWithoutTouchingOtherParts()
    {
        var repository = new InMemorySpcRepository();
        var service = new SetupManagementService(repository);
        foreach(var part in new[]{"A","B"})
            foreach(var phase in new[]{"Setup","Startup"}) Assert.True(service.UpsertInspectionSetup(Input(part,phase:phase)).Succeeded);
        Assert.True(service.UpsertInspectionSetup(Input("A","Renamed") with {OriginalProcessCode="Shared"}).Succeeded);
        Assert.True(service.DeleteInspectionSetupPhase(new("A","Renamed",10,"Dimension","Startup",OriginalProcessCode:"Shared",OriginalOperationSeq:10)).Succeeded);
        var query = new SetupQueryService(repository);
        Assert.Single(query.GetInspectionPlans("A"));
        Assert.Equal(2,query.GetInspectionPlans("B").Count);
        Assert.All(query.GetInspectionPlans("B"),p=>Assert.Equal("Shared",p.ProcessCode));
    }
}
