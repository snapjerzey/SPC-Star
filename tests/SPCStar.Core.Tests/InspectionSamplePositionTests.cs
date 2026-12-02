using System.IO.Compression;
using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class InspectionSamplePositionTests
{
    [Fact]
    public void PositionSurvivesSaveReloadPlanChangesLedgerAndExports()
    {
        var path = Path.Combine(Path.GetTempPath(), $"spc-position-{Guid.NewGuid():N}.db");
        try
        {
            var repo = new SqliteBackedSpcRepository(path);
            Configure(repo);
            var service = new InspectionMeasurementService(repo, new WesternElectricRuleService());
            for (var index = 0; index < 4; index++)
                Assert.True(service.EnterMeasurement(Entry(index)).Succeeded);
            Assert.True(service.CompleteInspection(new("J", "70305", "PROC", 10, "M", "Setup", 100,
                ["sample-0", "sample-1", "sample-2", "sample-3"])).Succeeded);
            repo.SaveChanges();
            var loaded = new SqliteBackedSpcRepository(path);
            Assert.Equal(2, loaded.Measurements[2].SampleIndex);
            Assert.Equal("Back - Sample 1 - Place 1", loaded.Measurements[2].SampleLabel);
            loaded.InspectionPlans.Single().SampleSize = 8;
            var review = new JobReviewService(loaded, new QaSummaryExportService(loaded), new JobHistoryService(loaded)).Build("70305", "J");
            Assert.True(review.Succeeded, string.Join(";", review.Errors));
            Assert.Contains(review.Value!.Measurements, row => row.SampleIndex == 2 && row.SampleLabel == "Back - Sample 1 - Place 1");
            var exports = new HistoryExportService(loaded);
            Assert.Contains("Back - Sample 1 - Place 1", exports.ExportInspectionCsv(new(["70305"], ["J"], [], [], null, null)));
            using var zip = new ZipArchive(new MemoryStream(exports.ExportLedgerXlsx(new(["70305"], ["J"], null, null))));
            using var reader = new StreamReader(zip.GetEntry("xl/worksheets/sheet2.xml")!.Open());
            var xml = reader.ReadToEnd();
            Assert.Contains("Sample Position", xml);
            Assert.Contains("Front - Sample 1 - Place 1", xml);
            Assert.Contains("Back - Sample 1 - Place 2", xml);
        }
        finally { foreach (var suffix in new[] { "", "-wal", "-shm" }) File.Delete(path + suffix); }
    }

    [Fact]
    public void LegacyMeasurementsAreNotAssignedSidesByTimestampOrListOrder()
    {
        var repo = new InMemorySpcRepository();
        Configure(repo);
        var result = new InspectionMeasurementService(repo, new WesternElectricRuleService()).EnterMeasurement(Entry(null));
        Assert.True(result.Succeeded);
        Assert.Null(result.Value!.SampleIndex);
        Assert.Null(result.Value.SampleLabel);
        Assert.Equal("Position not recorded", InspectionSamplePositionRules.DisplayLabel(result.Value));
        Assert.Contains("Position not recorded", new HistoryExportService(repo).ExportInspectionCsv(new(["70305"], ["J"], [], [], null, null)));
        Assert.Null(result.Value.SampleLabel);
    }

    [Fact]
    public void DuplicateCannotMoveAnAcceptedReadingToAnotherSample()
    {
        var repo = new InMemorySpcRepository();
        Configure(repo);
        var service = new InspectionMeasurementService(repo, new WesternElectricRuleService());
        Assert.True(service.EnterMeasurement(Entry(0)).Succeeded);
        Assert.False(service.EnterMeasurement(Entry(2) with { ClientRecordId = "sample-0" }).Succeeded);
        var measurement = Assert.Single(repo.Measurements);
        Assert.Equal(0, measurement.SampleIndex);
        Assert.Equal("Front - Sample 1 - Place 1", measurement.SampleLabel);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(4)]
    public void OutOfRangePositionsCannotSave(int index)
    {
        var repo = new InMemorySpcRepository();
        Configure(repo);
        Assert.False(new InspectionMeasurementService(repo, new WesternElectricRuleService()).EnterMeasurement(Entry(index)).Succeeded);
        Assert.Empty(repo.Measurements);
    }

    [Theory]
    [InlineData("70305")]
    [InlineData("70307")]
    [InlineData("70310")]
    public void SideRulesDistinguishSamplesAndMeasuringPlaces(string part)
    {
        Assert.Equal("Back - Sample 2", InspectionSamplePositionRules.CreateLabel(part, "Jaw Width", "In Process", 4, 3));
        Assert.Equal("Back - Sample 1", InspectionSamplePositionRules.CreateLabel(part, "Jaw Width", "Startup", 2, 1));
        Assert.Equal("Back - Sample 2 - Place 2", InspectionSamplePositionRules.CreateLabel(part, "Jaw Height", "In Process", 8, 7));
        Assert.Null(InspectionSamplePositionRules.CreateLabel(part, "Jaw Height", "In Process", 4, 3));
        Assert.Null(InspectionSamplePositionRules.CreateLabel(part, "Material Thickness", "Startup", 1, 0));
        Assert.Null(InspectionSamplePositionRules.CreateLabel(part, "Jaw Width", "Coil Change", 4, 0));
    }

    private static void Configure(ISpcRepository repo)
    {
        SeedData.SeedSecurity(repo);
        var setup = new SetupManagementService(repo);
        Assert.True(setup.UpsertUser(new("tester", "test-password", [RoleNames.QA])).Succeeded);
        repo.Resources.Add(new() { ResourceId = "M" });
        Assert.True(setup.UpsertInspectionSetup(new("70305", "Test", "General Production", "PROC", "PROC", 10,
            "Jaw Height", CharacteristicType.Variable, null, .585m, .615m, null, null, "in", 4,
            FrequencyType.Event, 1, FrequencyUnit.StartOfJob, "SpecLimitOnly", InspectionPhase: "Setup")).Succeeded);
    }

    private static InspectionMeasurementEntry Entry(int? index) => new("J", "70305", "PROC", 10, "M", "Jaw Height", .600m,
        DateTimeOffset.UtcNow, "tester", DeviceId: "test", ClientRecordId: $"sample-{index}", InspectionPhase: "Setup", SampleIndex: index);
}
