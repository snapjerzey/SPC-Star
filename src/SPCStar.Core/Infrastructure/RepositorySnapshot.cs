using SPCStar.Core.Domain;
using System.Text.Json;

namespace SPCStar.Core.Infrastructure;

internal sealed record RepositorySnapshot(
    AppSettings? Settings,
    List<PersistedUser> Users,
    List<PersistedRole> Roles,
    List<Part> Parts,
    List<ManufacturingProcess> Processes,
    List<Operation> Operations,
    List<Characteristic> Characteristics,
    List<SpecLimit> SpecLimits,
    List<InspectionPlan> InspectionPlans,
    List<Job> Jobs,
    List<ResourceMachine> Resources,
    List<Device> Devices,
    List<InspectionMeasurement> Measurements,
    List<MeasurementEditAudit>? MeasurementEditAudits,
    List<MachineCounterEditAudit>? MachineCounterEditAudits,
    List<JobNote>? JobNotes,
    List<JobPhaseCompletion>? JobPhaseCompletions,
    List<FailedInspection>? FailedInspections,
    List<JobTag>? JobTags,
    List<PartJobDataField>? PartJobDataFields,
    List<PartMaterialField>? PartMaterialFields,
    List<ControlLimitSet> ControlLimits,
    List<ProcessAlert> Alerts,
    List<RuleViolation> RuleViolations,
    List<AlertOverride> AlertOverrides,
    List<MaterialChangeLog> MaterialChanges,
    List<ChangeHistoryEntry>? ChangeHistory = null)
{
    public RepositorySnapshot WithConfiguration(RepositorySnapshot setup, ConfigurationArea area) => this with
    {
        Parts = area.HasFlag(ConfigurationArea.PartsAndInspections) ? setup.Parts : Parts,
        Processes = area.HasFlag(ConfigurationArea.PartsAndInspections) ? setup.Processes : Processes,
        Operations = area.HasFlag(ConfigurationArea.PartsAndInspections) ? setup.Operations : Operations,
        Characteristics = area.HasFlag(ConfigurationArea.PartsAndInspections) ? setup.Characteristics : Characteristics,
        SpecLimits = area.HasFlag(ConfigurationArea.PartsAndInspections) ? setup.SpecLimits : SpecLimits,
        InspectionPlans = area.HasFlag(ConfigurationArea.PartsAndInspections) ? setup.InspectionPlans : InspectionPlans,
        PartJobDataFields = area.HasFlag(ConfigurationArea.PartsAndInspections) ? setup.PartJobDataFields : PartJobDataFields,
        PartMaterialFields = area.HasFlag(ConfigurationArea.PartsAndInspections) ? setup.PartMaterialFields : PartMaterialFields,
        ControlLimits = area.HasFlag(ConfigurationArea.PartsAndInspections) ? setup.ControlLimits : ControlLimits,
        Users = area.HasFlag(ConfigurationArea.Users) ? setup.Users : Users,
        Roles = area.HasFlag(ConfigurationArea.Users) ? setup.Roles : Roles,
        Resources = area.HasFlag(ConfigurationArea.Machines) ? setup.Resources : Resources,
        Settings = area.HasFlag(ConfigurationArea.Rules) ? setup.Settings : Settings,
        Jobs = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.Jobs : Jobs,
        Devices = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.Devices : Devices,
        Measurements = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.Measurements : Measurements,
        MeasurementEditAudits = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.MeasurementEditAudits : MeasurementEditAudits,
        MachineCounterEditAudits = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.MachineCounterEditAudits : MachineCounterEditAudits,
        JobNotes = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.JobNotes : JobNotes,
        JobPhaseCompletions = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.JobPhaseCompletions : JobPhaseCompletions,
        FailedInspections = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.FailedInspections : FailedInspections,
        JobTags = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.JobTags : JobTags,
        Alerts = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.Alerts : Alerts,
        RuleViolations = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.RuleViolations : RuleViolations,
        AlertOverrides = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.AlertOverrides : AlertOverrides,
        MaterialChanges = area.HasFlag(ConfigurationArea.OperationalRecords) ? setup.MaterialChanges : MaterialChanges,
        ChangeHistory = (ChangeHistory ?? []).Concat((setup.ChangeHistory ?? [])
            .Where(entry => !(ChangeHistory ?? []).Any(existing => existing.Id == entry.Id))).ToList()
    };

    public RepositorySnapshot StageOperational(string? jobNum, JsonSerializerOptions options)
    {
        jobNum = string.IsNullOrWhiteSpace(jobNum) ? null : jobNum.Trim();
        bool Selected(string job) => jobNum is null || string.Equals(job, jobNum, StringComparison.OrdinalIgnoreCase);
        List<T> Copy<T>(List<T> rows, Func<T, bool> select)
        {
            var copies = JsonSerializer.Deserialize<List<T>>(JsonSerializer.Serialize(rows.Where(select).ToList(), options), options)!;
            var index = 0;
            return rows.Select(row => select(row) ? copies[index++] : row).ToList();
        }
        var alertIds = Alerts.Where(row => Selected(row.JobNum)).Select(row => row.Id).ToHashSet();
        // Clone mutable records for this job, not the entire inspection database on every keystroke.
        return this with
        {
            Jobs = Copy(Jobs, row => Selected(row.JobNum)), Devices = Copy(Devices, _ => true),
            Measurements = Copy(Measurements, row => Selected(row.JobNum)),
            MeasurementEditAudits = Copy(MeasurementEditAudits ?? [], row => Selected(row.JobNum)),
            MachineCounterEditAudits = Copy(MachineCounterEditAudits ?? [], row => Selected(row.JobNum)),
            JobNotes = Copy(JobNotes ?? [], row => Selected(row.JobNum)),
            JobPhaseCompletions = Copy(JobPhaseCompletions ?? [], row => Selected(row.JobNum)),
            FailedInspections = Copy(FailedInspections ?? [], row => Selected(row.JobNum)),
            JobTags = Copy(JobTags ?? [], row => Selected(row.JobNum)),
            Alerts = Copy(Alerts, row => Selected(row.JobNum)),
            RuleViolations = Copy(RuleViolations, row => jobNum is null || alertIds.Contains(row.AlertId)),
            AlertOverrides = Copy(AlertOverrides, row => Selected(row.JobNum)),
            MaterialChanges = Copy(MaterialChanges, row => Selected(row.JobNum))
        };
    }

    public static RepositorySnapshot FromRepository(ISpcRepository repository)
    {
        return new RepositorySnapshot(
            repository.Settings,
            repository.Users.Select(PersistedUser.FromUser).ToList(),
            repository.Roles.Select(PersistedRole.FromRole).ToList(),
            [.. repository.Parts],
            [.. repository.Processes],
            [.. repository.Operations],
            [.. repository.Characteristics],
            [.. repository.SpecLimits],
            [.. repository.InspectionPlans],
            [.. repository.Jobs],
            [.. repository.Resources],
            [.. repository.Devices],
            [.. repository.Measurements],
            [.. repository.MeasurementEditAudits],
            [.. repository.MachineCounterEditAudits],
            [.. repository.JobNotes],
            [.. repository.JobPhaseCompletions],
            [.. repository.FailedInspections],
            [.. repository.JobTags],
            [.. repository.PartJobDataFields],
            [.. repository.PartMaterialFields],
            [.. repository.ControlLimits],
            [.. repository.Alerts],
            [.. repository.RuleViolations],
            [.. repository.AlertOverrides],
            [.. repository.MaterialChanges],
            [.. repository.ChangeHistory]);
    }

    public void CopyTo(ISpcRepository repository)
    {
        var existingChangeIds = repository.ChangeHistory.Select(entry => entry.Id).ToHashSet();
        repository.ChangeHistory.AddRange((ChangeHistory ?? []).Where(entry => existingChangeIds.Add(entry.Id)));
        repository.Users.Clear();
        repository.Roles.Clear();
        repository.Parts.Clear();
        repository.Processes.Clear();
        repository.Operations.Clear();
        repository.Characteristics.Clear();
        repository.SpecLimits.Clear();
        repository.InspectionPlans.Clear();
        repository.Jobs.Clear();
        repository.Resources.Clear();
        repository.Devices.Clear();
        repository.Measurements.Clear();
        repository.MeasurementEditAudits.Clear();
        repository.MachineCounterEditAudits.Clear();
        repository.JobNotes.Clear();
        repository.JobPhaseCompletions.Clear();
        repository.FailedInspections.Clear();
        repository.JobTags.Clear();
        repository.PartJobDataFields.Clear();
        repository.PartMaterialFields.Clear();
        repository.ControlLimits.Clear();
        repository.Alerts.Clear();
        repository.RuleViolations.Clear();
        repository.AlertOverrides.Clear();
        repository.MaterialChanges.Clear();

        repository.Settings.GlobalAlertRuleSet = Settings?.GlobalAlertRuleSet ?? "WesternElectric";
        repository.Settings.CustomDriftRule = Settings?.CustomDriftRule ?? new CustomDriftRuleSettings();
        repository.Roles.AddRange(Roles.Select(role => role.ToRole()));
        foreach (var user in Users)
        {
            repository.Users.Add(user.ToUser(repository.Roles));
        }

        repository.Parts.AddRange(Parts);
        repository.Processes.AddRange(Processes);
        repository.Operations.AddRange(Operations);
        repository.Characteristics.AddRange(Characteristics);
        repository.SpecLimits.AddRange(SpecLimits);
        repository.InspectionPlans.AddRange(InspectionPlans);
        repository.Jobs.AddRange(Jobs);
        repository.Resources.AddRange(Resources);
        repository.Devices.AddRange(Devices);
        repository.Measurements.AddRange(Measurements);
        repository.MeasurementEditAudits.AddRange(MeasurementEditAudits ?? []);
        repository.MachineCounterEditAudits.AddRange(MachineCounterEditAudits ?? []);
        repository.JobNotes.AddRange(JobNotes ?? []);
        repository.JobPhaseCompletions.AddRange(JobPhaseCompletions ?? []);
        repository.FailedInspections.AddRange(FailedInspections ?? []);
        repository.JobTags.AddRange(JobTags ?? []);
        repository.PartJobDataFields.AddRange(PartJobDataFields ?? []);
        repository.PartMaterialFields.AddRange(PartMaterialFields ?? []);
        repository.ControlLimits.AddRange(ControlLimits);
        repository.Alerts.AddRange(Alerts);
        repository.RuleViolations.AddRange(RuleViolations);
        repository.AlertOverrides.AddRange(AlertOverrides);
        repository.MaterialChanges.AddRange(MaterialChanges);
    }
}

internal sealed record PersistedRole(Guid Id, string Name, List<string> Permissions)
{
    public static PersistedRole FromRole(Role role)
    {
        return new PersistedRole(role.Id, role.Name, [.. role.Permissions]);
    }

    public Role ToRole()
    {
        var role = new Role { Id = Id, Name = Name };
        foreach (var permission in Permissions)
        {
            role.Permissions.Add(permission);
        }

        return role;
    }
}

internal sealed record PersistedUser(
    Guid Id,
    string UserName,
    string PasswordHash,
    string PasswordSalt,
    List<string> RoleNames,
    List<string>? ProductGroups,
    string? Shift)
{
    public static PersistedUser FromUser(User user)
    {
        return new PersistedUser(
            user.Id,
            user.UserName,
            user.PasswordHash,
            user.PasswordSalt,
            user.Roles.Select(role => role.Name).ToList(),
            [.. user.ProductGroups],
            user.Shift);
    }

    public User ToUser(IReadOnlyCollection<Role> roles)
    {
        var user = new User
        {
            Id = Id,
            UserName = UserName,
            PasswordHash = PasswordHash,
            PasswordSalt = PasswordSalt,
            Shift = string.IsNullOrWhiteSpace(Shift) ? "" : Shift.Trim()
        };

        foreach (var roleName in RoleNames)
        {
            var role = roles.FirstOrDefault(item => item.Name.Equals(roleName, StringComparison.OrdinalIgnoreCase));
            if (role is not null)
            {
                user.Roles.Add(role);
            }
        }

        foreach (var group in ProductGroups ?? [])
        {
            if (!string.IsNullOrWhiteSpace(group) && !user.ProductGroups.Contains(group.Trim(), StringComparer.OrdinalIgnoreCase))
            {
                user.ProductGroups.Add(group.Trim());
            }
        }

        return user;
    }
}
