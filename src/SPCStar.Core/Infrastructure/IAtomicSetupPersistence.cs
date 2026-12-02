using SPCStar.Core.Services;

namespace SPCStar.Core.Infrastructure;

[Flags]
public enum ConfigurationArea
{
    PartsAndInspections = 1,
    Users = 2,
    Machines = 4,
    Rules = 8,
    OperationalRecords = 16
}

public interface IAtomicSetupPersistence
{
    ServiceResult SaveSetup(Func<ISpcRepository, ServiceResult> update);
    ServiceResult SaveConfiguration(ConfigurationArea area, Func<ISpcRepository, ServiceResult> update);
    ServiceResult SaveOperational(string? jobNum, Func<ISpcRepository, ServiceResult> update);
}
