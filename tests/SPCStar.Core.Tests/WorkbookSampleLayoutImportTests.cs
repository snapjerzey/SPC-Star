using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using SPCStar.Core.Domain;
using System.Text.Json;
using Xunit;

namespace SPCStar.Core.Tests;

public class WorkbookSampleLayoutImportTests
{
    [Fact]
    public void WorkbookImportRetainsLayoutPhysicalQuantityAndPhaseReadingCount()
    {
        const string csv = "RowType,PartNum,PartDescription,ProductGroup,Operation,CharacteristicName,CharacteristicType,SampleSize,AlertRuleSet,Sample Layout,Setup Required,Setup Sample Size,Setup Frequency Type,Setup Physical Sample Size,In Process Required,In Process Sample Size,In Process Frequency Type,In Process Frequency,In Process Frequency Unit,In Process Physical Sample Size\n" +
            "Variable,P,Test,General Production,PROC,Height,Variable,4,SpecLimitOnly,FrontBack,Yes,4,Event,2,Yes,8,Quantity,5000,Pieces,4\n";
        var repo = new InMemorySpcRepository();
        var result = new SetupImportService(repo).ImportCsv(csv, true);
        Assert.True(result.Succeeded,string.Join(";",result.Errors));
        Assert.Equal("FrontBack",repo.Characteristics.Single().SampleLayout);
        Assert.Equal(4,repo.InspectionPlans.Single(p=>p.InspectionPhase=="Setup").SampleSize);
        Assert.Equal(2,repo.InspectionPlans.Single(p=>p.InspectionPhase=="Setup").PhysicalSampleSize);
        Assert.Equal(8,repo.InspectionPlans.Single(p=>p.InspectionPhase=="In Process").SampleSize);
        Assert.Equal(4,repo.InspectionPlans.Single(p=>p.InspectionPhase=="In Process").PhysicalSampleSize);
    }

    [Theory]
    [InlineData("Standard", 1)] [InlineData("Standard", 2)]
    [InlineData("FrontBack", 1)] [InlineData("FrontBack", 2)]
    [InlineData("LowerUpper", 1)] [InlineData("LowerUpper", 2)]
    public void SamplingExportImportRoundTripKeepsQuantitiesLabelsAndPhaseLimits(string layout, int places)
    {
        var original = new InMemorySpcRepository();
        var service = new SetupManagementService(original);
        foreach (var phase in new[] { "Setup", "Startup", "In Process", "Coil Change", "Spool", "End of Spool" })
        {
            var samples = phase == "In Process" ? 3 : 1;
            var quantity = phase == "In Process";
            var request = new UpsertInspectionSetupRequest("P", "Test", "General Production", "OP", "OP", 10,
                "Dimension", CharacteristicType.Variable, null, phase == "Setup" ? null : 0.0200m, 0.0300m,
                null, null, "in", samples * places * (layout == "Standard" ? 1 : 2),
                quantity ? FrequencyType.Quantity : FrequencyType.Event, quantity ? 5000 : 1,
                quantity ? FrequencyUnit.Pieces : FrequencyUnit.ToolChange, "GlobalDefault",
                InspectionPhase: phase, DisplayOrder: 4, FirstDueValue: quantity ? 5000 : null,
                SampleLayout: layout, SamplesPerSection: samples, MeasurementsPerSample: places);
            Assert.True(service.UpsertInspectionSetup(request).Succeeded);
        }
        var csv = new SetupTemplateExportService(original).ExportCsv();
        var restored = new InMemorySpcRepository();
        var result = new SetupImportService(restored).ImportCsv(csv, true);
        Assert.True(result.Succeeded, string.Join(";", result.Errors));
        var expected = new SetupQueryService(original).GetInspectionPlans("P").OrderBy(p => p.InspectionPhase).ToArray();
        var actual = new SetupQueryService(restored).GetInspectionPlans("P").OrderBy(p => p.InspectionPhase).ToArray();
        Assert.Equal(JsonSerializer.Serialize(expected), JsonSerializer.Serialize(actual));
        Assert.Equal("0.0300", Assert.Single(CsvSupport.ReadRows(csv))["Setup Upper Spec"]);
    }

    [Theory]
    [InlineData("Standard", 3)] [InlineData("FrontBack", 2)] [InlineData("LowerUpper", 1)]
    public void AttributeRoundTripSeparatesPhysicalPiecesFromResults(string layout, int samples)
    {
        var r = new InMemorySpcRepository();
        Assert.True(new SetupManagementService(r).UpsertInspectionSetup(new("P", "Test", "General Production", "OP", "OP", 10,
            "Visual", CharacteristicType.Attribute, null, null, null, null, null, "", 1,
            FrequencyType.Quantity, 5000, FrequencyUnit.Pieces, "GlobalDefault", SampleLayout: layout,
            SamplesPerSection: samples, MeasurementsPerSample: 1)).Succeeded);
        var copy = new InMemorySpcRepository();
        var result = new SetupImportService(copy).ImportCsv(new SetupTemplateExportService(r).ExportCsv(), true);
        Assert.True(result.Succeeded, string.Join(";", result.Errors));
        var plan = Assert.Single(new SetupQueryService(copy).GetInspectionPlans("P"));
        Assert.Equal(layout, plan.SampleLayout);
        Assert.Equal(1, plan.SampleSize);
        Assert.Equal(samples, plan.SamplesPerSection);
        Assert.Equal(samples * (layout == "Standard" ? 1 : 2), plan.PhysicalSampleSize);
        Assert.Equal(1, plan.MeasurementsPerSample);
        Assert.Null(plan.Lsl);
        Assert.Null(plan.Usl);
    }

    [Theory]
    [InlineData("LowerUpper", "2", "3", "12", "6", true)]
    [InlineData("LowerUpper", "2", "3", "6", "6", false)]
    [InlineData("LowerUpper", "2", "3", "12", "3", false)]
    [InlineData("LowerUpper", "2", "", "12", "6", false)]
    [InlineData("LowerUpper", "", "3", "12", "6", false)]
    [InlineData("LowerUpper", "1.5", "3", "9", "6", false)]
    [InlineData("Other", "2", "3", "12", "6", false)]
    [InlineData("Standard", "2", "3", "6", "3", true)]
    public void ExplicitSamplingMustBeCompleteAndConsistentBeforeAnySetupIsReplaced(string layout, string places, string samples, string readings, string physical, bool valid)
    {
        var repo = new InMemorySpcRepository();
        repo.Parts.Add(new Part { PartNum = "Untouched", Description = "Untouched" });
        var before = JsonSerializer.Serialize(repo.Parts);
        var csv = "RowType,PartNum,PartDescription,ProductGroup,Operation,CharacteristicName,CharacteristicType,SampleSize,FrequencyType,FrequencyValue,FrequencyUnit,AlertRuleSet,Sample Layout,Measurements Per Sample,Samples Per Section,Physical Sample Size\n" +
            $"Variable,P,Test,General Production,OP,Dimension,Variable,{readings},Quantity,5000,Pieces,GlobalDefault,{layout},{places},{samples},{physical}\n";
        var result = new SetupImportService(repo).ImportCsv(csv, true);
        Assert.Equal(valid, result.Succeeded);
        if (!valid) { Assert.Equal(before, JsonSerializer.Serialize(repo.Parts)); Assert.Empty(repo.InspectionPlans); }
    }

    [Fact]
    public void ExportDoesNotReactivateRetiredSplitCharacteristics()
    {
        var r = new InMemorySpcRepository();
        r.Parts.Add(new Part { PartNum = "P", Description = "Test" });
        var operation = new Operation { PartId = r.Parts[0].Id, ProcessId = Guid.NewGuid(), OperationSeq = 10 };
        r.Processes.Add(new ManufacturingProcess { Id = operation.ProcessId, ProcessCode = "OP", Description = "OP" });
        r.Operations.Add(operation);
        r.Characteristics.Add(new Characteristic { OperationId = operation.Id, Name = "Dimension - Lower", UnitOfMeasure = "in" });
        Assert.DoesNotContain("Dimension - Lower", new SetupTemplateExportService(r).ExportCsv());
        Assert.Single(r.Characteristics);
    }

    [Fact]
    public void DifferentSamplingLayoutsAcrossPhasesAreRejectedBeforeChangingData()
    {
        var csv = "RowType,PartNum,PartDescription,ProductGroup,Operation,CharacteristicName,CharacteristicType,SampleSize,FrequencyType,FrequencyValue,FrequencyUnit,AlertRuleSet,SampleLayout,MeasurementsPerSample,SamplesPerSection,InspectionPhase\n" +
            "Variable,P,Test,General Production,OP,Dimension,Variable,4,Event,1,ToolChange,GlobalDefault,FrontBack,1,2,Setup\n" +
            "Variable,P,Test,General Production,OP,Dimension,Variable,4,Quantity,5000,Pieces,GlobalDefault,LowerUpper,1,2,In Process\n";
        var r = new InMemorySpcRepository();
        var result = new SetupImportService(r).ImportCsv(csv, true);
        Assert.False(result.Succeeded);
        Assert.Contains(result.Errors, e => e.Contains("same across phases"));
        Assert.Empty(r.Parts);
    }

    [Theory]
    [InlineData(false)] [InlineData(true)]
    public void PartialImportCannotInvalidateOtherPhasesButCanExplicitlyRemoveThem(bool removeOtherPhase)
    {
        var r = new InMemorySpcRepository();
        var setup = new SetupManagementService(r);
        foreach (var phase in new[] { "Setup", "In Process" })
            Assert.True(setup.UpsertInspectionSetup(new("P", "Test", "General Production", "OP", "OP", 10,
                "Dimension", CharacteristicType.Variable, null, 0m, 10m, null, null, "in", 4,
                FrequencyType.Quantity, 5000, FrequencyUnit.Pieces, "GlobalDefault", InspectionPhase: phase,
                SampleLayout: "FrontBack", SamplesPerSection: 2, MeasurementsPerSample: 1)).Succeeded);
        var before = JsonSerializer.Serialize(new SetupQueryService(r).GetInspectionPlans());
        var csv = removeOtherPhase
            ? "RowType,PartNum,PartDescription,ProductGroup,Operation,CharacteristicName,CharacteristicType,AlertRuleSet,SampleLayout,MeasurementsPerSample,Setup Required,In Process Required,In Process Samples Per Section,In Process Sample Size,In Process Frequency\nVariable,P,Test,General Production,OP,Dimension,Variable,GlobalDefault,Standard,1,No,Yes,3,3,5000\n"
            : "RowType,PartNum,PartDescription,ProductGroup,Operation,CharacteristicName,CharacteristicType,AlertRuleSet,SampleLayout,MeasurementsPerSample,SamplesPerSection,SampleSize,InspectionPhase,FrequencyType,FrequencyValue,FrequencyUnit\nVariable,P,Test,General Production,OP,Dimension,Variable,GlobalDefault,Standard,1,3,3,In Process,Quantity,5000,Pieces\n";
        var result = new SetupImportService(r).ImportCsv(csv);
        Assert.Equal(removeOtherPhase, result.Succeeded);
        if (removeOtherPhase)
        {
            var plan = Assert.Single(new SetupQueryService(r).GetInspectionPlans());
            Assert.Equal("In Process", plan.InspectionPhase);
            Assert.Equal(3, plan.SampleSize);
            Assert.Equal("Standard", plan.SampleLayout);
        }
        else Assert.Equal(before, JsonSerializer.Serialize(new SetupQueryService(r).GetInspectionPlans()));
    }
}
