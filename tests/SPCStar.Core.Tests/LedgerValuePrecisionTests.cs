using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;
public sealed class LedgerValuePrecisionTests
{
    [Theory]
    [InlineData("0.6", "0.585", "0.615", "0.600")]
    [InlineData("0.6001", "0.585", "0.615", "0.6001")]
    [InlineData("0", "0.0000", null, "0.0000")]
    [InlineData("290", "280", null, "290")]
    [InlineData("0.01", null, "0.0200", "0.0100")]
    public void LedgerPadsToSpecPrecisionWithoutDroppingAdditionalSavedDigits(string input, string? lsl, string? usl, string expected)
    {
        var repo = new InMemorySpcRepository();
        var setup = new SetupManagementService(repo);
        decimal? Parse(string? value) => value is null ? null : decimal.Parse(value, System.Globalization.CultureInfo.InvariantCulture);
        Assert.True(setup.UpsertInspectionSetup(new("P", "Test", "General Production", "PROC", "PROC", 10, "Dimension",
            CharacteristicType.Variable, null, Parse(lsl), Parse(usl), null, null, "in", 1, FrequencyType.Event, 1,
            FrequencyUnit.StartOfJob, "SpecLimitOnly", InspectionPhase: "Setup")).Succeeded);
        // A different phase must not determine the precision of this reading.
        Assert.True(setup.UpsertInspectionSetup(new("P", "Test", "General Production", "PROC", "PROC", 10, "Dimension",
            CharacteristicType.Variable, null, .000001m, .999999m, null, null, "in", 1, FrequencyType.Event, 1,
            FrequencyUnit.StartOfJob, "SpecLimitOnly", InspectionPhase: "Startup")).Succeeded);
        repo.Jobs.Add(new() { JobNum = "J", PartNum = "P" });
        var reading = new InspectionMeasurement { JobNum = "J", PartNum = "P", ProcessCode = "PROC", OperationSeq = 10,
            ResourceId = "M", CharacteristicName = "Dimension", InspectionPhase = "Setup", Value = Parse(input)!.Value,
            Timestamp = DateTimeOffset.UtcNow, OperatorUserId = "tester" };
        repo.Measurements.Add(reading);
        var completion = new JobPhaseCompletion { JobNum = "J", PartNum = "P", ProcessCode = "PROC", OperationSeq = 10,
            ResourceId = "M", InspectionPhase = "Setup", CompletedAt = reading.Timestamp, CompletedByUserId = "tester" };
        completion.MeasurementIds.Add(reading.Id); repo.JobPhaseCompletions.Add(completion);
        var result = new JobReviewService(repo, new QaSummaryExportService(repo), new JobHistoryService(repo)).Build("P", "J");
        Assert.Equal(expected, Assert.Single(result.Value!.Measurements).ValueText);
        Assert.Equal(Parse(input), repo.Measurements.Single().Value);
    }
}
