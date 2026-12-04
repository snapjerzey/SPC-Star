using System.Text.Json;
using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public sealed class SamplingSetupTests
{
    private static UpsertInspectionSetupRequest Row(string layout, int samples, int places, CharacteristicType type = CharacteristicType.Variable) =>
        new("P", "Test part", "General Production", "OP", "OP", 10, "Uncoded dimension", type, null, 0m, 10m, null, null, "in",
            type == CharacteristicType.Attribute ? 1 : samples * places * (layout == "Standard" ? 1 : 2),
            FrequencyType.Quantity, 5000, FrequencyUnit.Pieces, "SpecLimitOnly", SampleLayout:layout, SamplesPerSection:samples, MeasurementsPerSample:places);

    [Theory]
    [InlineData("Standard",3,1,"Sample 3")]
    [InlineData("Standard",3,2,"Sample 3 - Place 2")]
    [InlineData("FrontBack",2,1,"Back - Sample 2")]
    [InlineData("FrontBack",2,2,"Back - Sample 2 - Place 2")]
    [InlineData("LowerUpper",2,1,"Upper - Sample 2")]
    [InlineData("LowerUpper",3,2,"Upper - Sample 3 - Place 2")]
    public void SetupControlsPersistAndDriveLabelsWithoutPartOrVariableNameRules(string layout,int samples,int places,string lastLabel)
    {
        var r=new InMemorySpcRepository();var request=Row(layout,samples,places);
        Assert.True(new SetupManagementService(r).UpsertInspectionSetup(request).Succeeded);
        var p=Assert.Single(new SetupQueryService(r).GetInspectionPlans("P"));
        Assert.Equal(layout,p.SampleLayout);Assert.Equal(samples,p.SamplesPerSection);Assert.Equal(places,p.MeasurementsPerSample);
        Assert.Equal(request.SampleSize,p.SampleSize);Assert.Equal(samples*(layout=="Standard"?1:2),p.PhysicalSampleSize);
        Assert.Equal(lastLabel,InspectionSamplePositionRules.CreateLabel("P",p.CharacteristicName,p.InspectionPhase,p.SampleSize,p.SampleSize-1,p.SampleLayout,p.ProductGroup,p.MeasurementsPerSample));
        var characteristics=JsonSerializer.Deserialize<List<Characteristic>>(JsonSerializer.Serialize(r.Characteristics))!;
        var plans=JsonSerializer.Deserialize<List<InspectionPlan>>(JsonSerializer.Serialize(r.InspectionPlans))!;
        Assert.Equal(places,Assert.Single(characteristics).MeasurementsPerSample);Assert.Equal(samples,Assert.Single(plans).SamplesPerSection);
    }

    [Theory]
    [InlineData("Standard",1)] [InlineData("FrontBack",2)] [InlineData("LowerUpper",2)]
    public void AcceptRejectKeepsPhysicalSamplesSeparateFromResultCount(string layout,int results)
    {
        var r=new InMemorySpcRepository();Assert.True(new SetupManagementService(r).UpsertInspectionSetup(Row(layout,3,1,CharacteristicType.Attribute)).Succeeded);
        var p=Assert.Single(new SetupQueryService(r).GetInspectionPlans("P"));
        Assert.Equal(3*results,p.PhysicalSampleSize);Assert.Equal(1,p.SampleSize);Assert.Equal(3,p.SamplesPerSection);
        Assert.NotNull(InspectionSamplePositionRules.CreateLabel("P",p.CharacteristicName,p.InspectionPhase,results,results-1,layout,null,1));
    }

    [Fact]
    public void InvalidSamplingIsRejectedWithoutMutatingSetup()
    {
        var r=new InMemorySpcRepository();var service=new SetupManagementService(r);
        var good=Row("FrontBack",2,1);Assert.True(service.UpsertInspectionSetup(good).Succeeded);
        string State()=>JsonSerializer.Serialize(new {r.Parts,r.Operations,r.Characteristics,r.InspectionPlans,r.SpecLimits});
        var before=State();
        foreach(var invalid in new[]{good with {SampleSize=9},good with {SamplesPerSection=0},good with {MeasurementsPerSample=0},good with {SampleLayout="Other"},good with {SampleLayout=null}})
        {Assert.False(service.UpsertInspectionSetup(invalid).Succeeded);Assert.Equal(before,State());}
        Assert.False(service.UpsertInspectionSetup(Row("FrontBack",2,2,CharacteristicType.Attribute)).Succeeded);
    }

    [Fact]
    public void UnrelatedSpecEditsPreserveSamplingAndOtherPartConfiguration()
    {
        var r=new InMemorySpcRepository();var service=new SetupManagementService(r);var request=Row("FrontBack",2,2);
        Assert.True(service.UpsertInspectionSetup(request).Succeeded);
        Assert.True(service.UpsertInspectionSetup(request with {PartNum="Other"}).Succeeded);
        var other=JsonSerializer.Serialize(new SetupQueryService(r).GetInspectionPlans("Other"));
        Assert.True(service.UpsertInspectionSetup(request with {Usl=9m,SampleLayout=null,SamplesPerSection=null,MeasurementsPerSample=null}).Succeeded);
        var p=Assert.Single(new SetupQueryService(r).GetInspectionPlans("P"));
        Assert.Equal("FrontBack",p.SampleLayout);Assert.Equal(2,p.MeasurementsPerSample);Assert.Equal(2,p.SamplesPerSection);
        Assert.Equal(other,JsonSerializer.Serialize(new SetupQueryService(r).GetInspectionPlans("Other")));
    }

    [Fact]
    public void SamplingBatchIsAtomicAndRecordsItsHistory()
    {
        var path=Path.Combine(Path.GetTempPath(),$"sampling-{Guid.NewGuid():N}.db");
        try {
            var r=new SqliteBackedSpcRepository(path);var save=new PartInspectionSaveService(r);
            var request=Row("FrontBack",2,1);var batch=new SavePartInspectionRequest("P",[request,request with {InspectionPhase="Setup",SamplesPerSection=0}],[],[],[]);
            Assert.False(save.Save(batch,"tester").Succeeded);Assert.Empty(r.Parts);Assert.Empty(r.ChangeHistory);
            Assert.True(save.Save(batch with {Inspections=[request]},"tester").Succeeded);
            var loaded=new SqliteBackedSpcRepository(path);Assert.Equal(2,Assert.Single(loaded.InspectionPlans).SamplesPerSection);
            Assert.Contains(loaded.ChangeHistory.SelectMany(e=>e.Changes).SelectMany(c=>c.Fields),f=>f.Field=="Samples Per Section");
            Assert.Contains(loaded.ChangeHistory.SelectMany(e=>e.Changes).SelectMany(c=>c.Fields),f=>f.Field=="Sample Layout");
        } finally {foreach(var suffix in new[]{"","-wal","-shm"})if(File.Exists(path+suffix))File.Delete(path+suffix);}
    }

    [Fact]
    public void SamplingBatchCannotLeaveOtherPhasesWithIncompatibleSampling()
    {
        var path=Path.Combine(Path.GetTempPath(),$"sampling-phases-{Guid.NewGuid():N}.db");
        try {
            var r=new SqliteBackedSpcRepository(path);var setup=new SetupManagementService(r);
            var legacy=Row("FrontBack",2,1) with {SampleLayout=null,SamplesPerSection=null,MeasurementsPerSample=null};
            Assert.True(setup.UpsertInspectionSetup(legacy).Succeeded);
            Assert.True(setup.UpsertInspectionSetup(legacy with {InspectionPhase="Setup"}).Succeeded);r.SaveChanges();
            var before=JsonSerializer.Serialize(new SetupQueryService(r).GetInspectionPlans("P"));
            Assert.False(new PartInspectionSaveService(r).Save(new("P",[Row("FrontBack",2,1)],[],[],[]),"tester").Succeeded);
            Assert.Equal(before,JsonSerializer.Serialize(new SetupQueryService(r).GetInspectionPlans("P")));Assert.Empty(r.ChangeHistory);
        } finally {foreach(var suffix in new[]{"","-wal","-shm"})if(File.Exists(path+suffix))File.Delete(path+suffix);}
    }
}
