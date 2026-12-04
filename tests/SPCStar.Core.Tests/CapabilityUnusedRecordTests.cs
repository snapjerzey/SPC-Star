using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class CapabilityUnusedRecordTests
{
    private static (InMemorySpcRepository Repository, Operation Operation) Configure()
    {
        var r = new InMemorySpcRepository();
        var part = new Part { PartNum = "P", Description = "Test part" };
        var process = new ManufacturingProcess { ProcessCode = "Driller", Description = "Driller" };
        var operation = new Operation { PartId = part.Id, ProcessId = process.Id, OperationSeq = 10 };
        r.Parts.Add(part); r.Processes.Add(process); r.Operations.Add(operation);
        r.Jobs.Add(new Job { JobNum = "J", PartNum = "P" });
        return (r, operation);
    }

    private static Characteristic Add(InMemorySpcRepository r, Operation operation, string name, CharacteristicType type, bool assigned)
    {
        var characteristic = new Characteristic { OperationId = operation.Id, Name = name, Type = type, UnitOfMeasure = "" };
        r.Characteristics.Add(characteristic);
        r.SpecLimits.Add(new SpecLimit { CharacteristicId = characteristic.Id, Nominal = 5m, Lsl = 4m, Usl = 6m });
        if (assigned) r.InspectionPlans.Add(new InspectionPlan { CharacteristicId = characteristic.Id, InspectionPhase = "Setup", SampleSize = 1, Nominal = 5m, Lsl = 4m, Usl = 6m, AlertRuleSet = "GlobalDefault" });
        return characteristic;
    }

    private static InspectionMeasurement Reading(string name, decimal value = 5m) => new()
    {
        JobNum = "J", PartNum = "P", ProcessCode = "Driller", OperationSeq = 10, ResourceId = "M",
        CharacteristicName = name, InspectionPhase = "Setup", OperatorUserId = "operator", Value = value
    };

    [Theory]
    [InlineData(CharacteristicType.Variable)]
    [InlineData(CharacteristicType.Attribute)]
    public void EmptyRetiredRecordsAreHiddenButCurrentZeroCountVariablesRemain(CharacteristicType type)
    {
        var (r, operation) = Configure();
        Add(r, operation, "Current", type, true);
        Add(r, operation, "Retired empty", type, false);
        Add(r, operation, "Retired raw history", type, false);
        var raw = Reading("Retired raw history"); r.Measurements.Add(raw);
        var service = new QaSummaryExportService(r);
        var rows = service.BuildJobVariableMeans("J").Value!;
        var current = Assert.Single(rows);
        Assert.Equal("Current", current.CharacteristicName);
        Assert.Equal("Setup", current.InspectionPhases); Assert.Equal(0, current.Count);
        var filtered = service.BuildJobVariableMeans(["J"], filter: new DataReviewFilter(InspectionPhase: "Setup")).Value!;
        Assert.Equal("Current", Assert.Single(filtered).CharacteristicName);
        var csv = service.ExportJobVariableMeansCsv("J").Value!;
        Assert.Contains("Current", csv); Assert.DoesNotContain("Retired", csv);
        if (type == CharacteristicType.Variable) Assert.Equal("Current", Assert.Single(service.BuildPartCapability("P").Value!).CharacteristicName);
        Assert.Equal(3, r.Characteristics.Count); Assert.Equal(3, r.SpecLimits.Count);
        Assert.Single(r.InspectionPlans); Assert.Same(raw, Assert.Single(r.Measurements));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void RetiredRecordsWithCompletedOrFailedInspectionDataRemainVisible(bool failed)
    {
        var (r, operation) = Configure();
        Add(r, operation, "Historical", CharacteristicType.Variable, false);
        var measurement = Reading("Historical", failed ? 7m : 5m); r.Measurements.Add(measurement);
        if (failed)
        {
            var failure = new FailedInspection { JobNum = "J", PartNum = "P", ProcessCode = "Driller", OperationSeq = 10, ResourceId = "M", InspectionPhase = "Setup", FailedByUserId = "operator", Reason = "Test failure" };
            failure.MeasurementIds.Add(measurement.Id); r.FailedInspections.Add(failure);
        }
        else
        {
            var completion = new JobPhaseCompletion { JobNum = "J", PartNum = "P", ProcessCode = "Driller", OperationSeq = 10, ResourceId = "M", InspectionPhase = "Setup", CompletedByUserId = "operator" };
            completion.MeasurementIds.Add(measurement.Id); r.JobPhaseCompletions.Add(completion);
        }
        var service = new QaSummaryExportService(r);
        foreach (var row in new[] { Assert.Single(service.BuildJobVariableMeans("J").Value!), Assert.Single(service.BuildPartCapability("P").Value!) })
        {
            Assert.Equal("Historical", row.CharacteristicName); Assert.Equal(1, row.Count);
            Assert.Equal(measurement.Value, row.Mean); Assert.Equal(failed ? 1 : 0, row.OutOfSpecCount);
        }
        Assert.Same(measurement, Assert.Single(r.Measurements)); Assert.Single(r.Characteristics);
    }

    [Fact]
    public void RetiredNameInOneOperationDoesNotHideCurrentNameInAnother()
    {
        var (r, operation) = Configure();
        Add(r, operation, "Width", CharacteristicType.Variable, false);
        var currentOperation = new Operation { PartId = operation.PartId, ProcessId = operation.ProcessId, OperationSeq = 20 };
        r.Operations.Add(currentOperation);
        Add(r, currentOperation, "Width", CharacteristicType.Variable, true);
        var service = new QaSummaryExportService(r);
        Assert.Equal(20, Assert.Single(service.BuildJobVariableMeans("J").Value!).OperationSeq);
        Assert.Equal(20, Assert.Single(service.BuildPartCapability("P").Value!).OperationSeq);
    }

    [Fact]
    public void CurrentVariableStaysVisibleWhenFiltersExcludeItsSavedReadings()
    {
        var (r, operation) = Configure();
        Add(r, operation, "Current", CharacteristicType.Variable, true);
        Add(r, operation, "Retired", CharacteristicType.Variable, false);
        var measurement = Reading("Current"); r.Measurements.Add(measurement);
        var completion = new JobPhaseCompletion { JobNum = "J", PartNum = "P", ProcessCode = "Driller", OperationSeq = 10, ResourceId = "M", InspectionPhase = "Setup", CompletedByUserId = "operator" };
        completion.MeasurementIds.Add(measurement.Id); r.JobPhaseCompletions.Add(completion);
        var filter = new DataReviewFilter(ResourceId: "Other machine");
        var service = new QaSummaryExportService(r);
        Assert.Equal(0, Assert.Single(service.BuildJobVariableMeans(["J"], filter: filter).Value!).Count);
        Assert.Equal(0, Assert.Single(service.BuildPartCapability("P", filter: filter).Value!).Count);
        Assert.Equal(1, Assert.Single(service.BuildJobVariableMeans("J").Value!).Count);
    }
}
