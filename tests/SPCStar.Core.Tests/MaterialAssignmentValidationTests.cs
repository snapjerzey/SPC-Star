using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
using Xunit;

namespace SPCStar.Core.Tests;

public class MaterialAssignmentValidationTests
{
    private static InMemorySpcRepository Configure()
    {
        var repo = new InMemorySpcRepository();
        var part = new Part { PartNum = "P", Description = "Part" };
        repo.Parts.Add(part);
        repo.PartMaterialFields.Add(new() { PartId=part.Id, MaterialName="Raw Material", MaterialPartNum="RAW-A",
            MaterialDescription="Assigned stock", IsRequired=true });
        repo.PartMaterialFields.Add(new() { PartId=part.Id, MaterialName="Second Material", MaterialPartNum="RAW-B" });
        return repo;
    }
    private static MaterialChangeLogEntry Entry(string number="RAW-A", string? name="Raw Material", string user="operator") =>
        new("J","P",number,"","LOT-1",null,"M",user,DateTimeOffset.UtcNow,"Material issue at job start",
            MaterialName:name, MaterialDescription:"Client description");

    [Theory]
    [InlineData("operator")][InlineData("line-tech")][InlineData("qa")]
    [InlineData("qa-read-only")][InlineData("system-manager")]
    public void NoEntryUserCanSubstituteAnUnassignedMaterial(string user)
    {
        var repo=Configure();
        var result=new MaterialChangeLogService(repo).Record(Entry("OTHER",user:user));
        Assert.False(result.Succeeded);
        Assert.Empty(repo.MaterialChanges);
        Assert.NotNull(JobMaterialRules.RequiredIssueMessage(repo,"J","P"));
        Assert.Equal("RAW-A",repo.PartMaterialFields[0].MaterialPartNum);
    }

    [Theory]
    [InlineData("")][InlineData("RAW-B")][InlineData("UNKNOWN")]
    public void BlankUnknownOrAnotherFieldsNumberIsRejected(string number)
    {
        var repo=Configure();
        Assert.False(new MaterialChangeLogService(repo).Record(Entry(number)).Succeeded);
        Assert.Empty(repo.MaterialChanges);
    }

    [Fact]
    public void ValidAssignedMaterialStillAllowsNewAndReplacementLots()
    {
        var repo=Configure();var service=new MaterialChangeLogService(repo);
        var first=service.Record(Entry(" raw-a "));
        Assert.True(first.Succeeded,string.Join(";",first.Errors));
        Assert.Equal("RAW-A",first.Value!.MaterialPartNum);
        Assert.Equal("Assigned stock",first.Value.MaterialDescription);
        var second=service.Record(Entry() with { NewLotNum="LOT-2",Reason="Material change" });
        Assert.True(second.Succeeded);
        Assert.Equal("LOT-1",second.Value!.OldLotNum);
        Assert.Equal("LOT-2",second.Value.NewLotNum);
        Assert.Null(JobMaterialRules.RequiredIssueMessage(repo,"J","P"));
        Assert.Equal(2,repo.MaterialChanges.Count);
    }

    [Fact]
    public void MissingMaterialNameIsInferredOnlyForOneAssignedField()
    {
        var repo=Configure();var result=new MaterialChangeLogService(repo).Record(Entry(name:null));
        Assert.True(result.Succeeded);
        Assert.Equal("Raw Material",result.Value!.MaterialName);
    }

    [Fact]
    public void UnconfiguredMaterialDoesNotBecomeAnAssignmentBySavingALot()
    {
        var repo=Configure();repo.PartMaterialFields.Clear();
        Assert.False(new MaterialChangeLogService(repo).Record(Entry()).Succeeded);
        Assert.Empty(repo.MaterialChanges);
        Assert.Empty(repo.PartMaterialFields);
    }

    [Fact]
    public void ExistingLotOnlyJobDataFieldRetainsItsDefinedIdentity()
    {
        var repo=Configure();repo.PartMaterialFields.Clear();
        repo.PartJobDataFields.Add(new() { PartId=repo.Parts.Single().Id,FieldName="Bimetal Lot #" });
        var service=new MaterialChangeLogService(repo);
        Assert.True(service.Record(Entry("Bimetal","Bimetal")).Succeeded);
        Assert.False(service.Record(Entry("OTHER","Bimetal")).Succeeded);
        Assert.Single(repo.MaterialChanges);
    }
}
