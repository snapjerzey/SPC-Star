using System.Globalization;
using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class SpecificationExportPrecisionTests
{
    [Theory]
    [InlineData("0.150", "0.140", "0.160")]
    [InlineData("1.00", "1.0", "1.00")]
    [InlineData("0.000", "0.0", "0.00")]
    [InlineData("0.1234560", "0.1234550", "0.1234570")]
    public void Exports_PreserveEachSpecificationScale(string nominal, string lsl, string usl)
    {
        var repository = Repository(nominal, lsl, usl);
        var service = new QaSummaryExportService(repository);

        var summary = service.ExportCsv(Request());
        Assert.True(summary.Succeeded);
        var summaryRow = Assert.Single(CsvSupport.ReadRows(summary.Value!));
        Assert.Equal(lsl, summaryRow["LSL"]);
        Assert.Equal(usl, summaryRow["USL"]);
        Assert.Equal(decimal.Parse(nominal, CultureInfo.InvariantCulture).ToString("0.#####"), summaryRow["Mean"]);

        var means = service.ExportJobVariableMeansCsv("J100");
        Assert.True(means.Succeeded);
        var meansRow = Assert.Single(CsvSupport.ReadRows(means.Value!));
        Assert.Equal(nominal, meansRow["Nominal"]);
        Assert.Equal(lsl, meansRow["LSL"]);
        Assert.Equal(usl, meansRow["USL"]);

        var spec = Assert.Single(repository.SpecLimits);
        Assert.Equal(nominal, spec.Nominal.ToString(CultureInfo.InvariantCulture));
        Assert.Equal(lsl, spec.Lsl.ToString(CultureInfo.InvariantCulture));
        Assert.Equal(usl, spec.Usl.ToString(CultureInfo.InvariantCulture));
    }

    [Fact]
    public void Exports_UseInvariantSpecificationFormatting()
    {
        var previousCulture = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("fr-FR");
            var service = new QaSummaryExportService(Repository("0.150", "0.140", "0.160"));
            var summary = Assert.Single(CsvSupport.ReadRows(service.ExportCsv(Request()).Value!));
            var means = Assert.Single(CsvSupport.ReadRows(service.ExportJobVariableMeansCsv("J100").Value!));

            Assert.Equal("0.140", summary["LSL"]);
            Assert.Equal("0.160", summary["USL"]);
            Assert.Equal("0.150", means["Nominal"]);
            Assert.Equal("0.140", means["LSL"]);
            Assert.Equal("0.160", means["USL"]);
        }
        finally
        {
            CultureInfo.CurrentCulture = previousCulture;
        }
    }

    [Fact]
    public void Exports_KeepNullSpecificationsEmptyRatherThanZero()
    {
        var repository = Repository("0.150", "0.140", "0.160");
        repository.InspectionPlans.Add(new InspectionPlan
        {
            CharacteristicId = Assert.Single(repository.Characteristics).Id,
            Nominal = null,
            Lsl = null,
            Usl = null,
            AlertRuleSet = "WesternElectric"
        });
        var service = new QaSummaryExportService(repository);
        var means = Assert.Single(CsvSupport.ReadRows(service.ExportJobVariableMeansCsv("J100").Value!));
        Assert.Equal(string.Empty, means["Nominal"]);
        Assert.Equal(string.Empty, means["LSL"]);
        Assert.Equal(string.Empty, means["USL"]);

        repository.SpecLimits.Clear();
        var summary = Assert.Single(CsvSupport.ReadRows(service.ExportCsv(Request()).Value!));
        Assert.Equal(string.Empty, summary["LSL"]);
        Assert.Equal(string.Empty, summary["USL"]);
    }

    private static QaSummaryExportRequest Request() => new(["P100"], ["J100"], ["Diameter"], null, null);

    private static InMemorySpcRepository Repository(string nominal, string lsl, string usl)
    {
        var repository = new InMemorySpcRepository();
        var part = new Part { PartNum = "P100", Description = "Widget" };
        var process = new ManufacturingProcess { ProcessCode = "MOLD", Description = "Molding" };
        var operation = new Operation { PartId = part.Id, ProcessId = process.Id, OperationSeq = 10 };
        var characteristic = new Characteristic
        {
            OperationId = operation.Id, Name = "Diameter", Type = CharacteristicType.Variable, UnitOfMeasure = "mm"
        };
        repository.Parts.Add(part);
        repository.Processes.Add(process);
        repository.Operations.Add(operation);
        repository.Characteristics.Add(characteristic);
        repository.SpecLimits.Add(new SpecLimit
        {
            CharacteristicId = characteristic.Id,
            Nominal = decimal.Parse(nominal, CultureInfo.InvariantCulture),
            Lsl = decimal.Parse(lsl, CultureInfo.InvariantCulture),
            Usl = decimal.Parse(usl, CultureInfo.InvariantCulture)
        });
        repository.Jobs.Add(new Job { JobNum = "J100", PartNum = "P100" });
        repository.Measurements.Add(new InspectionMeasurement
        {
            JobNum = "J100", PartNum = "P100", ProcessCode = "MOLD", OperationSeq = 10,
            ResourceId = "PRESS1", CharacteristicName = "Diameter",
            Value = decimal.Parse(nominal, CultureInfo.InvariantCulture), OperatorUserId = "operator1"
        });
        var completion = new JobPhaseCompletion
        {
            JobNum = "J100", PartNum = "P100", ProcessCode = "MOLD", OperationSeq = 10,
            ResourceId = "PRESS1", InspectionPhase = "In Process", CompletedByUserId = "operator1"
        };
        completion.MeasurementIds.Add(repository.Measurements[0].Id);
        repository.JobPhaseCompletions.Add(completion);
        return repository;
    }
}
