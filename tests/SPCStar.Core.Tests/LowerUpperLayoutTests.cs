using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class LowerUpperLayoutTests
{
    private const string Name = "Semi Shears to Spring Top";
    [Theory]
    [InlineData("61033", "Semi Shears to Spring Top - Lower", 6, 5, "Sample 3 - Place 2")]
    [InlineData("61033", "Semi Shears to Spring Top - Upper", 6, 0, "Sample 1 - Place 1")]
    [InlineData("70123", "Contact Centered On Arm", 2, 1, "Sample 1 - Place 2")]
    [InlineData("70123", "Terminal Legs Bend", 2, 0, "Sample 1 - Place 1")]
    [InlineData("OTHER", "Contact Centered On Arm", 2, 1, null)]
    public void PositionLabelsDistinguishPhysicalSamplesFromMeasuringPlaces(string part, string name, int count, int index, string? expected)
        => Assert.Equal(expected, InspectionSamplePositionRules.CreateLabel(part, name, "Setup", count, index));

    private static InMemorySpcRepository Configure()
    {
        var repo = new InMemorySpcRepository(); SeedData.SeedSecurity(repo);
        var setup = new SetupManagementService(repo);
        Assert.True(setup.UpsertUser(new("tester", "test-password", [RoleNames.QA])).Succeeded);
        repo.Resources.Add(new() { ResourceId = "M" });
        Assert.True(setup.UpsertInspectionSetup(new("61033", "Test", "Schneider", "PROC", "PROC", 10,
            Name, CharacteristicType.Variable, null, .083m, .097m, null, null, "in", 12,
            FrequencyType.Event, 1, FrequencyUnit.ToolChange, "SpecLimitOnly", InspectionPhase: "Setup")).Succeeded);
        Assert.Equal("LowerUpper", repo.Characteristics.Single().SampleLayout);
        return repo;
    }
    private static InspectionMeasurementEntry Entry(int? index, string id) =>
        new("J", "61033", "PROC", 10, "M", Name, .090m, DateTimeOffset.UtcNow, "tester",
            DeviceId: "layout-test", ClientRecordId: id, InspectionPhase: "Setup", SampleIndex: index);

    [Fact]
    public void AllTwelveDistinctPositionsAreRequiredAndRetainedInLedgerAndExport()
    {
        var repo = Configure();
        var service = new InspectionMeasurementService(repo, new WesternElectricRuleService());
        Assert.False(service.EnterMeasurement(Entry(null,"missing")).Succeeded);
        Assert.False(service.EnterMeasurement(Entry(12,"invalid")).Succeeded);
        var ids = new List<string>();
        for (var i = 0; i < 11; i++) {
            ids.Add($"p{i}"); Assert.True(service.EnterMeasurement(Entry(i,ids[^1])).Succeeded);
        }
        Assert.False(service.CompleteInspection(new("J","61033","PROC",10,"M","Setup",100,ids)).Succeeded);
        Assert.True(service.EnterMeasurement(Entry(0,"duplicate")).Succeeded);
        Assert.False(service.CompleteInspection(new("J","61033","PROC",10,"M","Setup",100,[..ids,"duplicate"])).Succeeded);
        Assert.True(service.EnterMeasurement(Entry(11,"last")).Succeeded);
        var result = service.CompleteInspection(new("J","61033","PROC",10,"M","Setup",100,[..ids,"last"]));
        Assert.True(result.Succeeded,string.Join(";",result.Errors));
        Assert.Equal(12,repo.JobPhaseCompletions.Single().MeasurementIds.Count);
        Assert.Equal("Lower - Sample 1 - Place 1",repo.Measurements.First().SampleLabel);
        Assert.Equal("Upper - Sample 3 - Place 2",repo.Measurements.Last().SampleLabel);
        var ledger = new JobReviewService(repo,new QaSummaryExportService(repo),new JobHistoryService(repo)).Build("61033","J").Value!;
        Assert.All(ledger.Measurements,row=>Assert.Equal(Name,row.CharacteristicName));
        Assert.Contains(ledger.Measurements,row=>row.SampleLabel=="Upper - Sample 3 - Place 2");
        var csv = new HistoryExportService(repo).ExportInspectionCsv(new(["61033"],["J"],[],[],null,null));
        Assert.Contains("Lower - Sample 1 - Place 1",csv); Assert.Contains("Upper - Sample 3 - Place 2",csv);
    }

    [Fact]
    public void AFailureIdentifiesUpperPieceAndPlace()
    {
        var repo = Configure();
        var result = new InspectionMeasurementService(repo,new WesternElectricRuleService())
            .EnterMeasurement(Entry(9,"bad") with { Value=.098m });
        Assert.True(result.Succeeded);
        Assert.Contains("Upper - Sample 2 - Place 2",Assert.Single(repo.Alerts).Detail);
    }

    [Theory]
    [InlineData("Semi Shears to Spring Top")]
    [InlineData("Overall Width")]
    [InlineData("Inside Width by Top Radius")]
    [InlineData("Overall Height (Ref.)")]
    [InlineData("Distance in Between Semi Shears")]
    [InlineData("Inside Distance Between Radius and Flat Area")]
    [InlineData("Overall Visual")]
    [InlineData("T-080 Template Symmetric Semi Shears")]
    [InlineData("Dimples Present")]
    [InlineData("Semi Shears Present")]
    public void PreviousSplitCompletionStillSetsNextDueWithoutChangingHistory(string name)
    {
        var repo = Configure();
        var reading = new InspectionMeasurement { JobNum="J",PartNum="61033",ProcessCode="PROC",OperationSeq=10,
            ResourceId="M",CharacteristicName=name+" - Upper",Value=.09m,Timestamp=DateTimeOffset.UtcNow,
            InspectionPhase="In Process",OperatorUserId="tester",DeviceId="test",ClientRecordId="old" };
        repo.Measurements.Add(reading);
        var completion = new JobPhaseCompletion { JobNum="J",PartNum="61033",ProcessCode="PROC",OperationSeq=10,
            ResourceId="M",InspectionPhase="In Process",MachineCounter=145000,CompletedAt=DateTimeOffset.UtcNow,CompletedByUserId="tester" };
        completion.MeasurementIds.Add(reading.Id); repo.JobPhaseCompletions.Add(completion);
        Assert.Equal(165000,new MachineCounterSchedule(repo).NextDue("J","61033","PROC",10,name,20000,20000));
        Assert.Equal(name+" - Upper",reading.CharacteristicName);
        Assert.False(InspectionSamplePositionRules.MatchesSavedName("OTHER",name,reading.CharacteristicName));
        Assert.False(InspectionSamplePositionRules.MatchesSavedName("61033","Other variable",reading.CharacteristicName));
    }
}
