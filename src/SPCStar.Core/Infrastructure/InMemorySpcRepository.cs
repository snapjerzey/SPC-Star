using SPCStar.Core.Domain;

namespace SPCStar.Core.Infrastructure;

public class InMemorySpcRepository : ISpcRepository
{
    private RepositoryConfiguration configuration = new();
    public AppSettings Settings => Volatile.Read(ref configuration).Settings;
    public List<ChangeHistoryEntry> ChangeHistory { get; } = [];
    public List<User> Users => Volatile.Read(ref configuration).Users;
    public List<Role> Roles => Volatile.Read(ref configuration).Roles;
    public List<Part> Parts => Volatile.Read(ref configuration).Parts;
    public List<ManufacturingProcess> Processes => Volatile.Read(ref configuration).Processes;
    public List<Operation> Operations => Volatile.Read(ref configuration).Operations;
    public List<Characteristic> Characteristics => Volatile.Read(ref configuration).Characteristics;
    public List<SpecLimit> SpecLimits => Volatile.Read(ref configuration).SpecLimits;
    public List<InspectionPlan> InspectionPlans => Volatile.Read(ref configuration).InspectionPlans;
    public List<Job> Jobs => Volatile.Read(ref configuration).Jobs;
    public List<ResourceMachine> Resources => Volatile.Read(ref configuration).Resources;
    public List<Device> Devices => Volatile.Read(ref configuration).Devices;
    public List<InspectionMeasurement> Measurements => Volatile.Read(ref configuration).Measurements;
    public List<MeasurementEditAudit> MeasurementEditAudits => Volatile.Read(ref configuration).MeasurementEditAudits;
    public List<MachineCounterEditAudit> MachineCounterEditAudits => Volatile.Read(ref configuration).MachineCounterEditAudits;
    public List<JobNote> JobNotes => Volatile.Read(ref configuration).JobNotes;
    public List<JobPhaseCompletion> JobPhaseCompletions => Volatile.Read(ref configuration).JobPhaseCompletions;
    public List<FailedInspection> FailedInspections => Volatile.Read(ref configuration).FailedInspections;
    public List<JobTag> JobTags => Volatile.Read(ref configuration).JobTags;
    public List<PartJobDataField> PartJobDataFields => Volatile.Read(ref configuration).PartJobDataFields;
    public List<PartMaterialField> PartMaterialFields => Volatile.Read(ref configuration).PartMaterialFields;
    public List<ControlLimitSet> ControlLimits => Volatile.Read(ref configuration).ControlLimits;
    public List<ProcessAlert> Alerts => Volatile.Read(ref configuration).Alerts;
    public List<RuleViolation> RuleViolations => Volatile.Read(ref configuration).RuleViolations;
    public List<AlertOverride> AlertOverrides => Volatile.Read(ref configuration).AlertOverrides;
    public List<MaterialChangeLog> MaterialChanges => Volatile.Read(ref configuration).MaterialChanges;

    internal RepositoryConfiguration PrepareConfiguration(RepositorySnapshot snapshot, ConfigurationArea area)
    {
        var current = Volatile.Read(ref configuration);
        var roles = area.HasFlag(ConfigurationArea.Users) ? snapshot.Roles.Select(role => role.ToRole()).ToList() : current.Roles;
        var next = area.HasFlag(ConfigurationArea.PartsAndInspections) ? current with
        {
            Parts = snapshot.Parts, Processes = snapshot.Processes, Operations = snapshot.Operations,
            Characteristics = snapshot.Characteristics, SpecLimits = snapshot.SpecLimits,
            InspectionPlans = snapshot.InspectionPlans, PartJobDataFields = snapshot.PartJobDataFields ?? [],
            PartMaterialFields = snapshot.PartMaterialFields ?? [], ControlLimits = snapshot.ControlLimits
        } : current;
        if (area.HasFlag(ConfigurationArea.OperationalRecords)) next = next with
        {
            Jobs = snapshot.Jobs, Devices = snapshot.Devices, Measurements = snapshot.Measurements,
            MeasurementEditAudits = snapshot.MeasurementEditAudits ?? [], MachineCounterEditAudits = snapshot.MachineCounterEditAudits ?? [],
            JobNotes = snapshot.JobNotes ?? [], JobPhaseCompletions = snapshot.JobPhaseCompletions ?? [],
            FailedInspections = snapshot.FailedInspections ?? [], JobTags = snapshot.JobTags ?? [],
            Alerts = snapshot.Alerts, RuleViolations = snapshot.RuleViolations, AlertOverrides = snapshot.AlertOverrides,
            MaterialChanges = snapshot.MaterialChanges
        };
        return next with
        {
            Roles = roles,
            Users = area.HasFlag(ConfigurationArea.Users) ? snapshot.Users.Select(user => user.ToUser(roles)).ToList() : current.Users,
            Resources = area.HasFlag(ConfigurationArea.Machines) ? snapshot.Resources : current.Resources,
            Settings = area.HasFlag(ConfigurationArea.Rules) ? snapshot.Settings! : current.Settings
        };
    }

    internal void PublishConfiguration(RepositoryConfiguration next, RepositorySnapshot snapshot)
    {
        // Keep existing readers' lists intact; expose the prepared configuration in one assignment.
        Volatile.Write(ref configuration, next);
        var ids = ChangeHistory.Select(entry => entry.Id).ToHashSet();
        ChangeHistory.AddRange((snapshot.ChangeHistory ?? []).Where(entry => ids.Add(entry.Id)));
    }
}

internal sealed record RepositoryConfiguration
{
    public List<Job> Jobs { get; init; } = [];
    public List<Device> Devices { get; init; } = [];
    public List<InspectionMeasurement> Measurements { get; init; } = [];
    public List<MeasurementEditAudit> MeasurementEditAudits { get; init; } = [];
    public List<MachineCounterEditAudit> MachineCounterEditAudits { get; init; } = [];
    public List<JobNote> JobNotes { get; init; } = [];
    public List<JobPhaseCompletion> JobPhaseCompletions { get; init; } = [];
    public List<FailedInspection> FailedInspections { get; init; } = [];
    public List<JobTag> JobTags { get; init; } = [];
    public List<ProcessAlert> Alerts { get; init; } = [];
    public List<RuleViolation> RuleViolations { get; init; } = [];
    public List<AlertOverride> AlertOverrides { get; init; } = [];
    public List<MaterialChangeLog> MaterialChanges { get; init; } = [];
    public AppSettings Settings { get; init; } = new();
    public List<User> Users { get; init; } = [];
    public List<Role> Roles { get; init; } = [];
    public List<Part> Parts { get; init; } = [];
    public List<ManufacturingProcess> Processes { get; init; } = [];
    public List<Operation> Operations { get; init; } = [];
    public List<Characteristic> Characteristics { get; init; } = [];
    public List<SpecLimit> SpecLimits { get; init; } = [];
    public List<InspectionPlan> InspectionPlans { get; init; } = [];
    public List<ResourceMachine> Resources { get; init; } = [];
    public List<PartJobDataField> PartJobDataFields { get; init; } = [];
    public List<PartMaterialField> PartMaterialFields { get; init; } = [];
    public List<ControlLimitSet> ControlLimits { get; init; } = [];
}
