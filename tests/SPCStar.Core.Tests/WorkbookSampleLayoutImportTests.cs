using SPCStar.Core.Infrastructure;
using SPCStar.Core.Services;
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
}
