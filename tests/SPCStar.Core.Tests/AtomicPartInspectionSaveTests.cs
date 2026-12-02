using System.Text.Json;
using Microsoft.Data.Sqlite;
using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class AtomicPartInspectionSaveTests : IDisposable
{
    private readonly string path = Path.Combine(Path.GetTempPath(), $"spc-atomic-{Guid.NewGuid():N}.db");
    private readonly SqliteBackedSpcRepository repository;
    public AtomicPartInspectionSaveTests()
    {
        repository = new(path);
        var setup = new SetupManagementService(repository);
        foreach (var part in new[] { "A", "B" })
            foreach (var phase in new[] { "Setup", "Startup", "In Process" })
                Assert.True(setup.UpsertInspectionSetup(Row(part, phase)).Succeeded);
        repository.SaveChanges();
    }

    private static UpsertInspectionSetupRequest Row(string part = "A", string phase = "Setup") =>
        new(part, "Test part", "General Production", "Shared operation", "Shared operation", 10,
            "Dimension", CharacteristicType.Variable, null, .30m, .32m, null, null, "in", 3,
            FrequencyType.Event, 1, FrequencyUnit.StartOfJob, "SpecLimitOnly", InspectionPhase: phase);
    private static SavePartInspectionRequest Batch(params UpsertInspectionSetupRequest[] rows) => new("A", rows, [], [], []);
    private static string State(ISpcRepository repo) => JsonSerializer.Serialize(new {
        repo.Parts, repo.Processes, repo.Operations, repo.Characteristics, repo.InspectionPlans,
        repo.SpecLimits, repo.ControlLimits, repo.PartJobDataFields, repo.PartMaterialFields, repo.ChangeHistory });
    private string OtherPart() => JsonSerializer.Serialize(new SetupQueryService(repository).GetInspectionPlans("B"));

    [Fact]
    public void OrderOnlyBatchPreservesAllOtherConfigurationAndOtherParts()
    {
        var setup = new SetupManagementService(repository);
        Assert.True(setup.UpsertInspectionSetup(Row() with { CharacteristicName="Another", DisplayOrder=2 }).Succeeded);
        var beforePlans = repository.InspectionPlans.ToDictionary(p=>p.Id,p=>JsonSerializer.Serialize(new {p.CharacteristicId,p.InspectionPhase,p.Nominal,p.Lsl,p.Usl,p.SampleSize,p.AlertRuleSet,p.Frequency}));
        var other=OtherPart();
        var request=Batch() with { InspectionOrders=[new("Shared operation",10,"Another","Setup",1),new("Shared operation",10,"Dimension","Setup",2)] };
        Assert.True(new PartInspectionSaveService(repository).Save(request,"tester").Succeeded);
        Assert.Equal(new[]{"Another","Dimension"},new SetupQueryService(repository).GetInspectionPlans("A").Where(p=>p.InspectionPhase=="Setup").OrderBy(p=>p.DisplayOrder).Select(p=>p.CharacteristicName));
        foreach(var p in repository.InspectionPlans) Assert.Equal(beforePlans[p.Id],JsonSerializer.Serialize(new {p.CharacteristicId,p.InspectionPhase,p.Nominal,p.Lsl,p.Usl,p.SampleSize,p.AlertRuleSet,p.Frequency}));
        Assert.Equal(other,OtherPart());
        Assert.Equal(State(repository),State(new SqliteBackedSpcRepository(path)));
    }

    [Fact]
    public void InvalidOrderRollsBackVariableEditsAndHistoryTogether()
    {
        var before=State(repository);
        var request=Batch(Row() with {Usl=.31m}) with { InspectionOrders=[new("Shared operation",10,"Missing variable","Setup",1)] };
        Assert.False(new PartInspectionSaveService(repository).Save(request,"tester").Succeeded);
        Assert.Equal(before,State(repository));
        Assert.Equal(before,State(new SqliteBackedSpcRepository(path)));
    }

    [Fact]
    public void ReorderBatchPreservesRequestedRelativeOrderWithPhaseOnlyVariables()
    {
        var setup = new SetupManagementService(repository);
        foreach (var (name, order) in new[] { ("First", 2), ("Second", 3), ("Third", 4) })
            Assert.True(setup.UpsertInspectionSetup(Row() with { CharacteristicName=name, DisplayOrder=order }).Succeeded);
        // A single setup list also includes variables that do not exist in every phase.
        var requested = new[] { "Third", "Second", "First", "Dimension" };
        var rows = requested.Select((name,index) => Row() with { CharacteristicName=name, DisplayOrder=index+1 }).ToArray();
        Assert.True(new PartInspectionSaveService(repository).Save(Batch(rows), "tester").Succeeded);
        Assert.Equal(requested, new SetupQueryService(repository).GetInspectionPlans("A")
            .Where(p=>p.InspectionPhase=="Setup").OrderBy(p=>p.DisplayOrder).Select(p=>p.CharacteristicName));
    }

    [Fact]
    public void InvalidLaterPhaseLeavesMemoryDatabaseAndHistoryUnchanged()
    {
        var before = State(repository);
        var result = new PartInspectionSaveService(repository).Save(Batch(Row() with { Usl=.31m },
            Row(phase:"Startup") with { SampleSize=0 }), "tester");
        Assert.False(result.Succeeded);
        Assert.Equal(before, State(repository));
        Assert.Equal(before, State(new SqliteBackedSpcRepository(path)));
    }

    [Fact]
    public void DatabaseRejectionDoesNotLeakEditsIntoMemoryOrLaterSaves()
    {
        var before = State(repository);
        using var connection = new SqliteConnection($"Data Source={path};Pooling=False");
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = "CREATE TRIGGER reject_test_save BEFORE UPDATE ON repository_snapshots BEGIN SELECT RAISE(ABORT, 'Test write rejection'); END;";
        command.ExecuteNonQuery();
        Assert.Throws<SqliteException>(() => new PartInspectionSaveService(repository).Save(Batch(Row() with { Usl=.31m }), "tester"));
        Assert.Equal(before, State(repository));
        Assert.Equal(before, State(new SqliteBackedSpcRepository(path)));
        command.CommandText = "DROP TRIGGER reject_test_save;";
        command.ExecuteNonQuery();
        repository.SaveChanges();
        Assert.Equal(before, State(new SqliteBackedSpcRepository(path)));
    }

    [Fact]
    public void AllPhasesCommitTogetherWithoutChangingOtherPartOrOrders()
    {
        var other = OtherPart();
        var orders = repository.InspectionPlans.ToDictionary(p => p.Id, p => p.DisplayOrder);
        var result = new PartInspectionSaveService(repository).Save(Batch(
            Row() with { Usl=.31m }, Row(phase:"Startup") with { Usl=.31m }, Row(phase:"In Process") with { Usl=.31m }), "tester");
        Assert.True(result.Succeeded);
        Assert.Equal(other, OtherPart());
        Assert.All(new SetupQueryService(repository).GetInspectionPlans("A"), p => Assert.Equal(.31m, p.Usl));
        Assert.All(repository.InspectionPlans, p => Assert.Equal(orders[p.Id], p.DisplayOrder));
        Assert.Single(repository.ChangeHistory);
        Assert.Equal(State(repository), State(new SqliteBackedSpcRepository(path)));
    }

    [Fact]
    public void CrossPartPayloadIsRejectedBeforeAnyMutation()
    {
        var before = State(repository);
        Assert.False(new PartInspectionSaveService(repository).Save(Batch(Row() with { Usl=.31m }, Row("B") with { Usl=.31m }), "tester").Succeeded);
        Assert.Equal(before, State(repository));
    }

    [Fact]
    public void OperationRenameAndVariableAdditionAreScopedToSelectedPart()
    {
        var other = OtherPart();
        var result = new PartInspectionSaveService(repository).Save(Batch(
            Row() with { ProcessCode="Renamed", OriginalProcessCode="Shared operation" },
            Row(phase:"Startup") with { ProcessCode="Renamed", OriginalProcessCode="Shared operation" },
            Row() with { ProcessCode="Renamed", OriginalProcessCode="Shared operation", CharacteristicName="New dimension" }), "tester");
        Assert.True(result.Succeeded);
        Assert.Equal(other, OtherPart());
        Assert.Contains(new SetupQueryService(repository).GetInspectionPlans("A"), p => p.CharacteristicName=="New dimension");
    }

    [Fact]
    public void FieldsAndRemovedPhasesRollBackWhenLaterFieldIsInvalid()
    {
        var before = State(repository);
        var request = Batch(Row() with { Usl=.31m }) with {
            RemovedPhases=[new("A","Shared operation",10,"Dimension","Startup")],
            JobDataFields=[new("A","Setup","Shipment",true,1)],
            MaterialFields=[new("A","Setup","","","",true,1)] };
        Assert.False(new PartInspectionSaveService(repository).Save(request, "tester").Succeeded);
        Assert.Equal(before, State(repository));
        Assert.Equal(before, State(new SqliteBackedSpcRepository(path)));
    }

    [Fact]
    public void RenameRemovalAndFieldsCommitTogether()
    {
        var other = OtherPart();
        var request = Batch(Row() with { CharacteristicName="Renamed dimension", OriginalCharacteristicName="Dimension" }) with {
            RemovedPhases=[new("A","Shared operation",10,"Dimension","Startup")],
            JobDataFields=[new("A","Setup","Shipment",true,1)],
            MaterialFields=[new("A","Setup","Wire","TEST-MATERIAL","Test wire",true,1)] };
        Assert.True(new PartInspectionSaveService(repository).Save(request,"tester").Succeeded);
        var plans = new SetupQueryService(repository).GetInspectionPlans("A");
        Assert.DoesNotContain(plans, p => p.InspectionPhase=="Startup");
        Assert.All(plans,p=>Assert.Equal("Renamed dimension",p.CharacteristicName));
        Assert.Single(repository.PartJobDataFields);
        Assert.Single(repository.PartMaterialFields);
        Assert.Single(repository.ChangeHistory);
        Assert.Equal(other, OtherPart());
        Assert.Equal(State(repository),State(new SqliteBackedSpcRepository(path)));
    }

    [Fact]
    public void JsonStorageAlsoRejectsWholeBatchAndCommitsValidBatch()
    {
        var jsonPath = path + ".json";
        try
        {
            var file = new FileBackedSpcRepository(jsonPath);
            var service = new PartInspectionSaveService(file);
            Assert.True(service.Save(Batch(Row()),"tester").Succeeded);
            var before = State(file);
            Assert.False(service.Save(Batch(Row() with {Usl=.31m},Row(phase:"Startup") with {SampleSize=0}),"tester").Succeeded);
            Assert.Equal(before,State(file));
            Assert.Equal(before,State(new FileBackedSpcRepository(jsonPath)));
            Assert.True(service.Save(Batch(Row() with {Usl=.31m}),"tester").Succeeded);
            Assert.Equal(.31m,Assert.Single(new SetupQueryService(new FileBackedSpcRepository(jsonPath)).GetInspectionPlans("A")).Usl);
        }
        finally { File.Delete(jsonPath); File.Delete(jsonPath+".tmp"); }
    }

    public void Dispose()
    {
        foreach (var suffix in new[] { "", "-wal", "-shm" }) File.Delete(path + suffix);
    }
}
