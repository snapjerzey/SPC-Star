using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class QaSummaryExportServiceTests
{
    [Fact]
    public void ReviewFilters_AffectPartAndJobSummariesUsingTheSameScope()
    {
        var r = RepositoryWithMeasurements();
        var reading = r.Measurements[0]; reading.OperatorShift = "5 Day";
        var filter = new DataReviewFilter(reading.ProcessCode, reading.OperationSeq, reading.InspectionPhase,
            reading.ResourceId, reading.CharacteristicName, reading.Timestamp, reading.Timestamp);
        var service = new QaSummaryExportService(r);
        Assert.Equal(1, Assert.Single(service.BuildPartCapability("P100", "5 Day", filter).Value!).Count);
        Assert.Equal(1, Assert.Single(service.BuildJobVariableMeans(["J100"], "5 Day", filter).Value!).Count);
        Assert.Equal(0, Assert.Single(service.BuildPartCapability("P100", "5 Day", filter with { ResourceId="Other" }).Value!).Count);
        Assert.Empty(service.BuildPartCapability("P100", "5 Day", filter with { CharacteristicName="Other" }).Value!);
    }

    [Fact]
    public void ShiftFilter_AppliesToPartAndJobCapabilityWithoutChangingAllShiftResults()
    {
        var repository = RepositoryWithMeasurements();
        repository.Measurements[0].OperatorShift = "1st Half Days";
        repository.Measurements[1].OperatorShift = "1st Half Days";
        repository.Measurements[2].OperatorShift = "1st Half Nights";
        var service = new QaSummaryExportService(repository);
        Assert.Equal(2, Assert.Single(service.BuildPartCapability("P100", "1st Half Days").Value!).Count);
        Assert.Equal(2, Assert.Single(service.BuildJobVariableMeans(["J100"], "1st Half Days").Value!).Count);
        Assert.Equal(3, Assert.Single(service.BuildPartCapability("P100").Value!).Count);
        Assert.Equal(0, Assert.Single(service.BuildJobVariableMeans(["J100"], "5 Day").Value!).Count);
    }

    [Fact]
    public void BuildSummary_RequiresSelectedCharacteristic()
    {
        var service = new QaSummaryExportService(new InMemorySpcRepository());

        var result = service.BuildSummary(new QaSummaryExportRequest([], [], [], null, null));

        Assert.False(result.Succeeded);
    }

    [Fact]
    public void ExportCsv_ReturnsSummaryColumnsAndCalculations()
    {
        var repository = RepositoryWithMeasurements();
        var service = new QaSummaryExportService(repository);

        var result = service.ExportCsv(new QaSummaryExportRequest(["P100"], ["J100"], ["Diameter"], null, null));

        Assert.True(result.Succeeded);
        Assert.NotNull(result.Value);
        var csv = result.Value!;
        Assert.Contains("PartNum,JobNum,CharacteristicName,Mean,Min,Max,StdDev,Count,OutOfSpecExcluded,LSL,USL,PassFailStatus", csv);
        Assert.Contains("P100,J100,Diameter,5,4.9,5.1", csv);
        Assert.Contains("Pass", csv);
    }

    [Fact]
    public void BuildJobVariableMeans_ReturnsCharacteristicsForJob()
    {
        var repository = RepositoryWithMeasurements();
        var service = new QaSummaryExportService(repository);

        var result = service.BuildJobVariableMeans("J100");

        Assert.True(result.Succeeded);
        var row = Assert.Single(result.Value!);
        Assert.Equal("Diameter", row.CharacteristicName);
        Assert.Equal(3, row.Count);
        Assert.Equal(5.0m, row.Mean);
        Assert.Equal("Calculated; no acceptance requirement", row.Status);
    }

    [Fact]
    public void BuildJobVariableMeans_CalculatesCapabilityForMeasuredVariables()
    {
        var repository = RepositoryWithMeasurements();
        var service = new QaSummaryExportService(repository);

        var result = service.BuildJobVariableMeans("J100");

        Assert.True(result.Succeeded);
        var row = Assert.Single(result.Value!);
        Assert.Equal(CharacteristicType.Variable, row.CharacteristicType);
        Assert.Equal(0.1m, decimal.Round(row.StdDev!.Value, 5));
        Assert.Null(row.Cpk);
        Assert.Equal(1.66667m, decimal.Round(row.Ppk!.Value, 5));
    }


    [Fact]
    public void BuildJobVariableMeans_IncludesGenuineFailedMeasurementsInCapabilityStats()
    {
        var repository = RepositoryWithMeasurements();
        repository.Measurements.Add(Measurement(6.1m, 3));
        repository.Measurements.Add(Measurement(3.9m, 4));
        var failure = new FailedInspection { JobNum="J100",PartNum="P100",ProcessCode="MOLD",OperationSeq=10,ResourceId="PRESS1",InspectionPhase="In Process",FailedByUserId="operator1",Reason="Genuine failed inspection" };
        failure.MeasurementIds.AddRange(repository.Measurements.TakeLast(2).Select(m=>m.Id)); repository.FailedInspections.Add(failure);
        var service = new QaSummaryExportService(repository);

        var result = service.BuildJobVariableMeans("J100");

        Assert.True(result.Succeeded);
        var row = Assert.Single(result.Value!);
        Assert.Equal(5, row.Count);
        Assert.Equal(0, row.OutOfSpecExcludedCount);
        Assert.Equal(2, row.OutOfSpecCount);
        Assert.Equal(5.0m, row.Mean);
        Assert.Equal("Calculated; no acceptance requirement", row.Status);
    }

    [Fact]
    public void ExportCsv_ExcludesOutOfSpecMeasurementsFromStats()
    {
        var repository = RepositoryWithMeasurements();
        repository.Measurements.Add(Measurement(6.1m, 3));
        var service = new QaSummaryExportService(repository);

        var result = service.ExportCsv(new QaSummaryExportRequest(["P100"], ["J100"], ["Diameter"], null, null));

        Assert.True(result.Succeeded);
        Assert.Contains("P100,J100,Diameter,5,4.9,5.1", result.Value);
        Assert.Contains(",3,1,4.5,5.5,Pass", result.Value);
    }

    [Fact]
    public void BuildJobVariableMeans_ReturnsMultipleJobs()
    {
        var repository = RepositoryWithMeasurements();
        repository.Jobs.Add(new Job { JobNum = "J200", PartNum = "P100" });
        repository.Measurements.Add(Measurement(5.2m, 3, "J200"));
        FinalizeMeasurements(repository);
        var service = new QaSummaryExportService(repository);

        var result = service.BuildJobVariableMeans(["J100", "J200"]);

        Assert.True(result.Succeeded);
        Assert.Equal(2, result.Value!.Count);
        Assert.Contains(result.Value, row => row.JobNum == "J100" && row.Mean == 5.0m);
        Assert.Contains(result.Value, row => row.JobNum == "J200" && row.Mean == 5.2m);
    }

    [Fact]
    public void BuildPartCapability_CalculatesAcrossAllJobs()
    {
        var repository = RepositoryWithMeasurements();
        repository.Jobs.Add(new Job { JobNum = "J200", PartNum = "P100" });
        repository.Measurements.Add(Measurement(5.2m, 3, "J200"));
        FinalizeMeasurements(repository);
        var service = new QaSummaryExportService(repository);

        var result = service.BuildPartCapability("P100");

        Assert.True(result.Succeeded);
        var row = Assert.Single(result.Value!);
        Assert.Equal("All Jobs", row.JobNum);
        Assert.Equal(4, row.Count);
        Assert.Equal(5.05m, row.Mean);
        Assert.NotNull(row.Ppk);
    }

    [Fact]
    public void BuildJobVariableMeans_KeepsDuplicateCharacteristicNamesSeparatedByOperation()
    {
        var repository = RepositoryWithMeasurements();
        var part = repository.Parts.Single(part => part.PartNum == "P100");
        var polishProcess = new ManufacturingProcess { ProcessCode = "POLISH", Description = "Polish" };
        var polishOperation = new Operation { PartId = part.Id, ProcessId = polishProcess.Id, OperationSeq = 10 };
        var polishCharacteristic = new Characteristic
        {
            OperationId = polishOperation.Id,
            Name = "Diameter",
            Type = CharacteristicType.Variable,
            UnitOfMeasure = "mm"
        };
        repository.Processes.Add(polishProcess);
        repository.Operations.Add(polishOperation);
        repository.Characteristics.Add(polishCharacteristic);
        repository.SpecLimits.Add(new SpecLimit { CharacteristicId = polishCharacteristic.Id, Nominal = 8m, Lsl = 7m, Usl = 9m });
        repository.InspectionPlans.Add(new InspectionPlan { CharacteristicId = polishCharacteristic.Id, InspectionPhase = "In Process", SampleSize = 1, Nominal = 8m, Lsl = 7m, Usl = 9m, AlertRuleSet = "GlobalDefault" });

        var result = new QaSummaryExportService(repository).BuildJobVariableMeans("J100");

        Assert.True(result.Succeeded);
        Assert.Equal(2, result.Value!.Count);
        Assert.Contains(result.Value, row => row.CharacteristicName == "Diameter" && row.Lsl == 4.5m && row.Count == 3 && row.Status == "Calculated; no acceptance requirement");
        Assert.Contains(result.Value, row => row.CharacteristicName == "Diameter" && row.Lsl == 7m && row.Count == 0 && row.Status == "NoData");
    }

    [Fact]
    public void BuildPartCapability_KeepsDuplicateCharacteristicNamesSeparatedByOperation()
    {
        var repository = RepositoryWithMeasurements();
        var part = repository.Parts.Single(part => part.PartNum == "P100");
        var polishProcess = new ManufacturingProcess { ProcessCode = "POLISH", Description = "Polish" };
        var polishOperation = new Operation { PartId = part.Id, ProcessId = polishProcess.Id, OperationSeq = 10 };
        var polishCharacteristic = new Characteristic
        {
            OperationId = polishOperation.Id,
            Name = "Diameter",
            Type = CharacteristicType.Variable,
            UnitOfMeasure = "mm"
        };
        repository.Processes.Add(polishProcess);
        repository.Operations.Add(polishOperation);
        repository.Characteristics.Add(polishCharacteristic);
        repository.SpecLimits.Add(new SpecLimit { CharacteristicId = polishCharacteristic.Id, Nominal = 8m, Lsl = 7m, Usl = 9m });
        repository.InspectionPlans.Add(new InspectionPlan { CharacteristicId = polishCharacteristic.Id, InspectionPhase = "In Process", SampleSize = 1, Nominal = 8m, Lsl = 7m, Usl = 9m, AlertRuleSet = "GlobalDefault" });

        var result = new QaSummaryExportService(repository).BuildPartCapability("P100");

        Assert.True(result.Succeeded);
        Assert.Equal(2, result.Value!.Count);
        Assert.Contains(result.Value, row => row.CharacteristicName == "Diameter" && row.Lsl == 4.5m && row.Count == 3 && row.Status == "Calculated; no acceptance requirement");
        Assert.Contains(result.Value, row => row.CharacteristicName == "Diameter" && row.Lsl == 7m && row.Count == 0 && row.Status == "NoData");
    }

    private static void FinalizeMeasurements(InMemorySpcRepository repository)
    {
        var linked=repository.JobPhaseCompletions.SelectMany(r=>r.MeasurementIds).ToHashSet();
        foreach(var group in repository.Measurements.Where(m=>!linked.Contains(m.Id)).GroupBy(m=>(m.JobNum,m.ProcessCode,m.OperationSeq)))
        {
            var run=new JobPhaseCompletion { JobNum=group.Key.JobNum,PartNum="P100",ProcessCode=group.Key.ProcessCode,OperationSeq=group.Key.OperationSeq,ResourceId="PRESS1",InspectionPhase="In Process",CompletedByUserId="operator1",CompletedAt=group.Max(m=>m.Timestamp) };
            run.MeasurementIds.AddRange(group.Select(m=>m.Id));repository.JobPhaseCompletions.Add(run);
        }
    }

    private static InMemorySpcRepository RepositoryWithMeasurements()
    {
        var repository = new InMemorySpcRepository();
        var part = new Part { PartNum = "P100", Description = "Widget" };
        var process = new ManufacturingProcess { ProcessCode = "MOLD", Description = "Molding" };
        var operation = new Operation { PartId = part.Id, ProcessId = process.Id, OperationSeq = 10 };
        var characteristic = new Characteristic
        {
            OperationId = operation.Id,
            Name = "Diameter",
            Type = CharacteristicType.Variable,
            UnitOfMeasure = "mm"
        };

        repository.Parts.Add(part);
        repository.Processes.Add(process);
        repository.Operations.Add(operation);
        repository.Characteristics.Add(characteristic);
        repository.SpecLimits.Add(new SpecLimit { CharacteristicId = characteristic.Id, Nominal = 5m, Lsl = 4.5m, Usl = 5.5m });
        repository.InspectionPlans.Add(new InspectionPlan { CharacteristicId = characteristic.Id, InspectionPhase = "In Process", SampleSize = 1, Nominal = 5m, Lsl = 4.5m, Usl = 5.5m, AlertRuleSet = "GlobalDefault" });
        repository.Jobs.Add(new Job { JobNum = "J100", PartNum = "P100" });
        repository.Measurements.AddRange([
            Measurement(4.9m, 0),
            Measurement(5.0m, 1),
            Measurement(5.1m, 2)
        ]);
        FinalizeMeasurements(repository);
        return repository;
    }

    private static InspectionMeasurement Measurement(decimal value, int minutes, string jobNum = "J100")
    {
        return new InspectionMeasurement
        {
            JobNum = jobNum,
            PartNum = "P100",
            ProcessCode = "MOLD",
            OperationSeq = 10,
            ResourceId = "PRESS1",
            CharacteristicName = "Diameter",
            Value = value,
            Timestamp = DateTimeOffset.Parse("2026-01-01T00:00:00Z").AddMinutes(minutes),
            OperatorUserId = "operator1"
        };
    }
}
