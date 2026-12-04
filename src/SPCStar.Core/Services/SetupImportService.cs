using SPCStar.Core.Domain;
using SPCStar.Core.Infrastructure;
using System.Globalization;

namespace SPCStar.Core.Services;

public sealed class SetupImportService(ISpcRepository repository)
{
    private readonly HashSet<string> materialNamesSeenInCurrentImport = new(StringComparer.OrdinalIgnoreCase);

    private static readonly string[] BaseRequiredFields =
    [
        "PartNum",
        "PartDescription",
        "ProductGroup"
    ];

    private static readonly string[] CharacteristicRequiredFields =
    [
        "Operation",
        "CharacteristicName",
        "CharacteristicType",
        "SampleSize",
        "AlertRuleSet"
    ];

    public ServiceResult ImportCsv(string csv, bool replaceSetup = false)
    {
        materialNamesSeenInCurrentImport.Clear();
        var normalizedRows = CsvSupport.ReadRows(csv)
            .Select(NormalizeRow)
            .Where(row => !IsRedundantInspectionArtifact(row.GetValueOrDefault("CharacteristicName")) &&
                !IsRedundantInspectionArtifact(row.GetValueOrDefault("FieldName")))
            .ToArray();
        var rows = normalizedRows.SelectMany(ExpandPhaseMatrixRow).ToArray();
        var errors = ValidateRows(rows);
        if (!replaceSetup && errors.Count == 0) ValidateExistingSampling(rows, errors);
        if (errors.Count > 0)
        {
            return ServiceResult.Fail(errors);
        }

        if (replaceSetup) ClearSetupMasterData();
        CleanupRemovedPhaseMatrixAssignments(normalizedRows);
        RetireSupersededContactLocationPlans(rows);
        RetireSeparateContactTapePlans(rows);
        foreach (var row in rows)
        {
            Upsert(row);
        }

        return ServiceResult.Ok();
    }

    private void ValidateExistingSampling(IReadOnlyList<Dictionary<string, string>> rows, List<string> errors)
    {
        var existing = new SetupQueryService(repository).GetInspectionPlans().ToLookup(
            p => $"{p.PartNum}|{p.ProcessCode}|{p.CharacteristicName}", StringComparer.OrdinalIgnoreCase);
        foreach (var group in rows.Where(row => RowType(row) is "Variable" or "Attribute")
            .GroupBy(row => $"{row["PartNum"]}|{row["Operation"]}|{row["CharacteristicName"]}", StringComparer.OrdinalIgnoreCase))
        {
            var first = group.First();
            var current = existing[group.Key].ToArray();
            var configured = group.FirstOrDefault(HasSamplingSettings);
            var places = configured is not null ? int.Parse(configured["MeasurementsPerSample"]) : current.FirstOrDefault()?.MeasurementsPerSample;
            if (places is null) continue;
            var layout = configured?.GetValueOrDefault("SampleLayout") ?? first.GetValueOrDefault("SampleLayout") ?? current.FirstOrDefault()?.SampleLayout;
            var sections = InspectionSamplePositionRules.IsGroupedLayout(layout) ? 2 : 1;
            foreach (var plan in current)
            {
                var incoming = group.FirstOrDefault(row => NormalizeInspectionPhase(row.GetValueOrDefault("InspectionPhase")) == plan.InspectionPhase);
                if (incoming is null && group.Any(HasPhaseMatrix)) continue;
                var samples = incoming is not null && HasSamplingSettings(incoming) ? int.Parse(incoming["SamplesPerSection"]) : plan.SamplesPerSection;
                var readings = plan.CharacteristicType == CharacteristicType.Attribute ? 1 : incoming is not null ? int.Parse(incoming["SampleSize"]) : plan.SampleSize;
                if (samples is not > 0 || (plan.CharacteristicType == CharacteristicType.Attribute ? 1 : (long)samples * sections * places) != readings)
                    errors.Add($"{group.Key}: Provide consistent sampling settings for every affected phase, including {plan.InspectionPhase}.");
                if (incoming is not null && int.TryParse(incoming.GetValueOrDefault("PhysicalSampleSize"), out var physical) && physical != (long?)samples * sections)
                    errors.Add($"{group.Key}: PhysicalSampleSize does not match the sampling settings for {plan.InspectionPhase}.");
            }
        }
    }

    private void RetireSupersededContactLocationPlans(IReadOnlyList<Dictionary<string, string>> rows)
    {
        var replacements = rows.Where(row => RowType(row) == "Variable" && SchneiderContactLocationRules.IsDirectionCheck(
            row.GetValueOrDefault("PartNum") ?? "", row.GetValueOrDefault("Operation") ?? "",
            row.GetValueOrDefault("CharacteristicName") ?? ""));
        foreach (var phase in replacements.GroupBy(row => row.GetValueOrDefault("InspectionPhase") ?? "In Process",
            StringComparer.OrdinalIgnoreCase))
        {
            var names = phase.Select(row => row["CharacteristicName"]).ToHashSet(StringComparer.OrdinalIgnoreCase);
            if (!SchneiderContactLocationRules.DirectionChecks.All(names.Contains)) continue;
            var oldIds = (from characteristic in repository.Characteristics
                join operation in repository.Operations on characteristic.OperationId equals operation.Id
                join part in repository.Parts on operation.PartId equals part.Id
                join process in repository.Processes on operation.ProcessId equals process.Id
                where part.PartNum.Equals("70122", StringComparison.OrdinalIgnoreCase) && operation.OperationSeq == 10 &&
                    process.ProcessCode.Equals("Schneider Production", StringComparison.OrdinalIgnoreCase) &&
                    SchneiderContactLocationRules.RetiredChecks.Contains(characteristic.Name, StringComparer.OrdinalIgnoreCase)
                select characteristic.Id).ToHashSet();
            // Retire only the replaced phase assignments. Old identities and inspection history remain intact.
            repository.InspectionPlans.RemoveAll(plan => oldIds.Contains(plan.CharacteristicId) &&
                plan.InspectionPhase.Equals(phase.Key, StringComparison.OrdinalIgnoreCase));
        }
    }

    private void RetireSeparateContactTapePlans(IReadOnlyList<Dictionary<string, string>> rows)
    {
        var names = rows.Where(row => RowType(row) == "Variable" &&
            string.Equals(row.GetValueOrDefault("PartNum"), "70122", StringComparison.OrdinalIgnoreCase) &&
            string.Equals(row.GetValueOrDefault("Operation"), "Schneider Production", StringComparison.OrdinalIgnoreCase))
            .Select(row => row.GetValueOrDefault("CharacteristicName") ?? "").ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (!names.Contains("Shear Force - A") || !names.Contains("Shear Force - B") ||
            SchneiderShearNoteRules.SeparateChecks.Any(names.Contains)) return;
        var ids = (from c in repository.Characteristics
            join op in repository.Operations on c.OperationId equals op.Id
            join part in repository.Parts on op.PartId equals part.Id
            join process in repository.Processes on op.ProcessId equals process.Id
            where part.PartNum == "70122" && process.ProcessCode == "Schneider Production" && op.OperationSeq == 10 &&
                SchneiderShearNoteRules.SeparateChecks.Contains(c.Name, StringComparer.OrdinalIgnoreCase)
            select c.Id).ToHashSet();
        repository.InspectionPlans.RemoveAll(plan => ids.Contains(plan.CharacteristicId));
    }

    public void ClearSetupMasterData()
    {
        repository.Parts.Clear();
        repository.Processes.Clear();
        repository.Operations.Clear();
        repository.Characteristics.Clear();
        repository.SpecLimits.Clear();
        repository.InspectionPlans.Clear();
        repository.PartJobDataFields.Clear();
        repository.PartMaterialFields.Clear();
        repository.ControlLimits.Clear();
    }

    public IReadOnlyList<string> ValidateCsv(string csv) => ValidateRows(NormalizeRows(CsvSupport.ReadRows(csv)));

    private void CleanupRemovedPhaseMatrixAssignments(IReadOnlyList<Dictionary<string, string>> rows)
    {
        foreach (var row in rows)
        {
            var rowType = RowType(row);
            if (rowType is not ("Variable" or "Attribute") || !HasPhaseMatrix(row))
            {
                continue;
            }

            var requiredPhases = PhaseMatrixDefinitions()
                .Where(phase => PhaseIsRequired(row, phase))
                .Select(phase => phase.CanonicalName)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);
            if (requiredPhases.Count == 0)
            {
                continue;
            }

            var part = repository.Parts.FirstOrDefault(part =>
                part.PartNum.Equals(row["PartNum"], StringComparison.OrdinalIgnoreCase));
            var process = repository.Processes.FirstOrDefault(process =>
                process.ProcessCode.Equals(row["Operation"], StringComparison.OrdinalIgnoreCase));
            if (part is null || process is null)
            {
                continue;
            }

            const int operationSeq = 10;
            var operation = repository.Operations.FirstOrDefault(operation =>
                operation.PartId == part.Id &&
                operation.ProcessId == process.Id &&
                operation.OperationSeq == operationSeq);
            if (operation is null)
            {
                continue;
            }

            var characteristic = repository.Characteristics.FirstOrDefault(characteristic =>
                characteristic.OperationId == operation.Id &&
                characteristic.Name.Equals(row["CharacteristicName"], StringComparison.OrdinalIgnoreCase));
            if (characteristic is null)
            {
                continue;
            }

            repository.InspectionPlans.RemoveAll(plan =>
                plan.CharacteristicId == characteristic.Id &&
                PhaseMatrixDefinitions().Any(phase => phase.CanonicalName.Equals(plan.InspectionPhase, StringComparison.OrdinalIgnoreCase)) &&
                !requiredPhases.Contains(plan.InspectionPhase));
        }
    }

    private static IReadOnlyList<Dictionary<string, string>> NormalizeRows(IReadOnlyList<Dictionary<string, string>> rows)
    {
        return rows
            .Select(NormalizeRow)
            .Where(row => !IsRedundantInspectionArtifact(row.GetValueOrDefault("CharacteristicName")) &&
                !IsRedundantInspectionArtifact(row.GetValueOrDefault("FieldName")))
            .SelectMany(ExpandPhaseMatrixRow)
            .ToArray();
    }

    private static IEnumerable<Dictionary<string, string>> ExpandPhaseMatrixRow(Dictionary<string, string> row)
    {
        var rowType = RowType(row);
        if (rowType is not ("Variable" or "Attribute" or "JobData") || !HasPhaseMatrix(row))
        {
            yield return row;
            yield break;
        }

        var expanded = false;
        foreach (var phase in PhaseMatrixDefinitions())
        {
            if (!PhaseIsRequired(row, phase))
            {
                continue;
            }

            var clone = new Dictionary<string, string>(row, StringComparer.OrdinalIgnoreCase)
            {
                ["InspectionPhase"] = phase.CanonicalName
            };
            clone["PhaseMatrixSampleSizeProvided"] = PhaseFieldValue(row, phase, "Sample Size") != "" ? "true" : "false";
            CopyPhaseValue(row, clone, phase, "SampleSize", "Sample Size");
            CopyPhaseValue(row, clone, phase, "PhysicalSampleSize", "Physical Sample Size");
            CopyPhaseValue(row, clone, phase, "SamplesPerSection", "Samples Per Section");
            CopyPhaseValue(row, clone, phase, "Nominal", "Target");
            CopyPhaseValue(row, clone, phase, "LSL", "Lower Spec");
            CopyPhaseValue(row, clone, phase, "USL", "Upper Spec");
            CopyPhaseValue(row, clone, phase, "FrequencyType", "Frequency Type");
            CopyPhaseValue(row, clone, phase, "FrequencyValue", "Frequency");
            CopyPhaseValue(row, clone, phase, "FirstDueValue", "First Due");
            CopyPhaseValue(row, clone, phase, "FrequencyUnit", "Frequency Unit");
            CopyPhaseValue(row, clone, phase, "AlertRuleSet", "Drift Rule");
            CopyPhaseValue(row, clone, phase, "DisplayOrder", "Display Order");
            ApplyPhaseDefaults(clone, phase.CanonicalName);
            expanded = true;
            yield return clone;
        }

        if (!expanded)
        {
            yield return row;
        }
    }

    private static bool HasPhaseMatrix(Dictionary<string, string> row)
    {
        return PhaseMatrixDefinitions().Any(phase =>
            PhaseFieldValue(row, phase, "Required") != "" ||
            PhaseFieldValue(row, phase, "Sample Size") != "" ||
            PhaseFieldValue(row, phase, "Frequency Type") != "" ||
            PhaseFieldValue(row, phase, "Frequency") != "" ||
            PhaseFieldValue(row, phase, "Frequency Qty") != "" ||
            PhaseFieldValue(row, phase, "First Due") != "" ||
            PhaseFieldValue(row, phase, "Frequency Unit") != "" ||
            PhaseFieldValue(row, phase, "Drift Rule") != "" ||
            PhaseFieldValue(row, phase, "Display Order") != "");
    }

    private static bool PhaseIsRequired(Dictionary<string, string> row, PhaseMatrixDefinition phase)
    {
        var required = PhaseFieldValue(row, phase, "Required");
        if (!string.IsNullOrWhiteSpace(required))
        {
            return IsTruthy(required);
        }

        return PhaseFieldValue(row, phase, "Sample Size") != "" ||
            PhaseFieldValue(row, phase, "Frequency Type") != "" ||
            PhaseFieldValue(row, phase, "Frequency") != "" ||
            PhaseFieldValue(row, phase, "Frequency Qty") != "" ||
            PhaseFieldValue(row, phase, "Frequency Unit") != "" ||
            PhaseFieldValue(row, phase, "Drift Rule") != "";
    }

    private static bool IsTruthy(string value)
    {
        return value.Trim().Equals("true", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("yes", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("y", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("required", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("x", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("1", StringComparison.OrdinalIgnoreCase);
    }

    private static void CopyPhaseValue(Dictionary<string, string> source, Dictionary<string, string> target, PhaseMatrixDefinition phase, string canonicalField, string suffix)
    {
        var value = PhaseFieldValue(source, phase, suffix);
        if (!string.IsNullOrWhiteSpace(value))
        {
            target[canonicalField] = value;
        }
    }

    private static string PhaseFieldValue(Dictionary<string, string> row, PhaseMatrixDefinition phase, string suffix)
    {
        foreach (var prefix in phase.Prefixes)
        {
            foreach (var field in PhaseFieldNames(prefix, suffix))
            {
                if (row.TryGetValue(field, out var value) && !string.IsNullOrWhiteSpace(value))
                {
                    return value.Trim();
                }
            }
        }

        return "";
    }

    private static IEnumerable<string> PhaseFieldNames(string prefix, string suffix)
    {
        yield return $"{prefix} {suffix}";
        yield return $"{prefix}{suffix.Replace(" ", "", StringComparison.OrdinalIgnoreCase)}";
        if (suffix.Equals("Frequency", StringComparison.OrdinalIgnoreCase))
        {
            yield return $"{prefix} Frequency Qty";
            yield return $"{prefix} Frequency Value";
            yield return $"{prefix}FrequencyQty";
            yield return $"{prefix}FrequencyValue";
        }
        if (suffix.Equals("First Due", StringComparison.OrdinalIgnoreCase))
        {
            yield return $"{prefix} First Due";
            yield return $"{prefix} First Due Qty";
            yield return $"{prefix} First Due Quantity";
            yield return $"{prefix}FirstDue";
            yield return $"{prefix}FirstDueQty";
            yield return $"{prefix}FirstDueQuantity";
        }
        if (suffix.Equals("Display Order", StringComparison.OrdinalIgnoreCase))
        {
            yield return $"{prefix} Order";
            yield return $"{prefix} DisplayOrder";
            yield return $"{prefix}Order";
        }
    }

    private static IReadOnlyList<PhaseMatrixDefinition> PhaseMatrixDefinitions()
    {
        return
        [
            new("Startup", ["Startup", "Start Up"]),
            new("Setup", ["Setup", "Set Up"]),
            new("In Process", ["In Process", "InProcess"]),
            new("Coil Change", ["Coil Change", "CoilChange"]),
            new("Spool", ["Spool", "Spool Start"]),
            new("End of Spool", ["End of Spool", "EndOfSpool", "Spool End"])
        ];
    }

    private static void ApplyPhaseDefaults(Dictionary<string, string> row, string phase)
    {
        if (string.IsNullOrWhiteSpace(row.GetValueOrDefault("SampleSize")))
        {
            row["SampleSize"] = "1";
        }

        if (string.IsNullOrWhiteSpace(row.GetValueOrDefault("FrequencyType")))
        {
            row["FrequencyType"] = phase.Equals("In Process", StringComparison.OrdinalIgnoreCase) ? "Quantity" : "Event";
        }

        if (string.IsNullOrWhiteSpace(row.GetValueOrDefault("FrequencyValue")))
        {
            row["FrequencyValue"] = "1";
        }

        if (string.IsNullOrWhiteSpace(row.GetValueOrDefault("FrequencyUnit")))
        {
            row["FrequencyUnit"] = phase.Equals("In Process", StringComparison.OrdinalIgnoreCase)
                ? "Pieces"
                : phase.Equals("Coil Change", StringComparison.OrdinalIgnoreCase)
                    ? "MaterialChange"
                    : phase.Equals("Setup", StringComparison.OrdinalIgnoreCase)
                        ? "ToolChange"
                        : phase.Equals("Spool", StringComparison.OrdinalIgnoreCase) ||
                            phase.Equals("End of Spool", StringComparison.OrdinalIgnoreCase)
                            ? "Spool"
                            : "StartOfJob";
        }

        NormalizeTimingFields(row);
        NormalizeRuleSet(row);
    }

    private static Dictionary<string, string> NormalizeRow(Dictionary<string, string> row)
    {
        var normalized = new Dictionary<string, string>(row, StringComparer.OrdinalIgnoreCase);
        CopyAlias(normalized, "RowType", "RecordType", "Section", "Type");
        CopyAlias(normalized, "PartNum", "Part Number", "Part #", "Part No");
        CopyAlias(normalized, "PartDescription", "Part Description");
        CopyAlias(normalized, "ProductGroup", "Product Group");
        CopyAlias(normalized, "BlankCode", "Blank Code", "Needle Blank", "Needle Blank Code", "Blank Part Number");
        CopyAlias(normalized, "HoleSize", "Hole Size", "Drill Hole Size");
        CopyAlias(normalized, "InspectionPhase", "Phase", "Inspection Phase");
        CopyAlias(normalized, "Operation", "Operation Name");
        CopyAlias(normalized, "CustomerPartNum", "Customer Part Number", "Customer Part #", "Customer Part No");
        CopyAlias(normalized, "MaterialPartNum", "Material Part Number", "Material Part #", "Material Part No");
        CopyAlias(normalized, "MaterialDescription", "Material Description");
        CopyAlias(normalized, "CharacteristicType", "Attribute/Variable", "DataType", "Inspection Type");
        CopyAlias(normalized, "Nominal", "NominalSpec", "Target");
        CopyAlias(normalized, "LSL", "LowerSpec", "Lower Spec", "Lower Spec Limit");
        CopyAlias(normalized, "USL", "UpperSpec", "Upper Spec", "Upper Spec Limit");
        CopyAlias(normalized, "LCL", "Lower Control", "Lower Control Limit");
        CopyAlias(normalized, "UCL", "Upper Control", "Upper Control Limit");
        NormalizeImportedDecimalText(normalized, "Nominal", "LSL", "USL", "LCL", "UCL");
        CopyAlias(normalized, "UnitOfMeasure", "UOM", "Unit", "Units");
        CopyAlias(normalized, "SampleSize", "Sample Size");
        CopyAlias(normalized, "PhysicalSampleSize", "Physical Sample Size");
        CopyAlias(normalized, "SampleLayout", "Sample Layout");
        CopyAlias(normalized, "MeasurementsPerSample", "Measurements Per Sample", "Measurements / Sample");
        CopyAlias(normalized, "SamplesPerSection", "Samples Per Section", "Samples / Section");
        CopyAlias(normalized, "FrequencyType", "Frequency Type");
        CopyAlias(normalized, "FrequencyValue", "FrequencyQty", "Frequency Value", "Frequency");
        CopyAlias(normalized, "FirstDueValue", "First Due", "FirstDue", "FirstDueQty", "First Due Qty", "First Due Quantity");
        CopyAlias(normalized, "FrequencyUnit", "Frequency Unit");
        CopyAlias(normalized, "AlertRuleSet", "Drift Rule", "Rule Set");
        CopyAlias(normalized, "IsRequired", "RequiresLotEntry", "Required");
        CopyAlias(normalized, "DisplayOrder", "ParameterSeq", "Sort Order");
        CopyAlias(normalized, "Location", "Sample Context", "SampleContext", "RequirementText", "Requirement Text", "Location", "Side", "Sample Location");
        CopyAlias(normalized, "InspectionMethod", "ToolUsed", "Tool Used", "ToolMethod", "Inspection Method", "Measurement Method", "Tool", "Gauge", "Gage");

        CopyAlias(normalized, "FieldName", "Job Data Field", "Job Data Field Name");
        CopyAlias(normalized, "MaterialName", "MaterialRole", "Material Role", "Material Name");
        CopyAlias(normalized, "CharacteristicName", "InspectionParameter", "Inspection Item", "Variable Name", "Attribute Name");
        var itemName = Value(normalized, "Item Name", "Name");
        var rowType = CanonicalRowType(normalized.GetValueOrDefault("RowType"));
        if (rowType == "Inspection")
        {
            rowType = InspectionRowType(normalized);
            if (IsValidRowType(rowType))
            {
                normalized["RowType"] = rowType;
                normalized["CharacteristicType"] = rowType;
            }
        }
        if (!IsValidRowType(rowType))
        {
            rowType = InferRowType(normalized);
            if (IsValidRowType(rowType))
            {
                normalized["RowType"] = rowType;
            }
        }
        if (IsValidRowType(rowType))
        {
            normalized["RowType"] = rowType;
        }
        if (!string.IsNullOrWhiteSpace(itemName))
        {
            if (rowType == "JobData")
            {
                normalized["FieldName"] = itemName;
            }
            else if (rowType == "Material")
            {
                normalized["MaterialName"] = itemName;
            }
            else if (rowType is "Variable" or "Attribute")
            {
                normalized["CharacteristicName"] = itemName;
            }
        }

        if (rowType == "JobData" &&
            string.IsNullOrWhiteSpace(normalized.GetValueOrDefault("FieldName")) &&
            !string.IsNullOrWhiteSpace(Value(normalized, "InspectionParameter", "CharacteristicName")))
        {
            normalized["FieldName"] = Value(normalized, "InspectionParameter", "CharacteristicName").Trim();
        }

        if (rowType is "Variable" or "Attribute" && string.IsNullOrWhiteSpace(normalized.GetValueOrDefault("CharacteristicType")))
        {
            normalized["CharacteristicType"] = rowType;
        }

        normalized["AlertRuleSet"] = string.IsNullOrWhiteSpace(normalized.GetValueOrDefault("AlertRuleSet")) ? "GlobalDefault" : normalized["AlertRuleSet"].Trim();
        NormalizeRuleSet(normalized);
        ApplySpecDefaults(normalized);
        NormalizeTimingFields(normalized);

        return normalized;
    }

    private static string InspectionRowType(Dictionary<string, string> row)
    {
        if (IsOperatorTextEntryJobData(row))
        {
            return "JobData";
        }

        var explicitType = CanonicalRowType(row.GetValueOrDefault("CharacteristicType"));
        if (IsValidRowType(explicitType))
        {
            return explicitType;
        }

        var entryType = Value(row, "EntryType", "Entry Type", "Input Type");
        if (entryType.Contains("numeric", StringComparison.OrdinalIgnoreCase) ||
            entryType.Contains("measurement", StringComparison.OrdinalIgnoreCase) ||
            entryType.Contains("actual", StringComparison.OrdinalIgnoreCase))
        {
            return "Variable";
        }

        if (entryType.Contains("accept", StringComparison.OrdinalIgnoreCase) ||
            entryType.Contains("reject", StringComparison.OrdinalIgnoreCase) ||
            entryType.Contains("text", StringComparison.OrdinalIgnoreCase) ||
            entryType.Contains("typed", StringComparison.OrdinalIgnoreCase))
        {
            return "Attribute";
        }

        return "";
    }

    private static bool IsOperatorTextEntryJobData(Dictionary<string, string> row)
    {
        var entryType = Value(row, "EntryType", "Entry Type", "Input Type");
        var characteristicType = Value(row, "CharacteristicType", "Attribute/Variable", "DataType", "Inspection Type");
        var method = Value(row, "InspectionMethod", "ToolUsed", "Tool Used", "ToolMethod", "Inspection Method", "Measurement Method", "Tool", "Gauge", "Gage");

        return entryType.Contains("text", StringComparison.OrdinalIgnoreCase) &&
            characteristicType.Contains("text", StringComparison.OrdinalIgnoreCase) &&
            method.Contains("operator", StringComparison.OrdinalIgnoreCase);
    }

    private static void NormalizeTimingFields(Dictionary<string, string> row)
    {
        NormalizeLeadingInt(row, "SampleSize");
        NormalizeLeadingInt(row, "FrequencyValue");
        NormalizeLeadingInt(row, "FirstDueValue");
        NormalizeFrequencyType(row);

        var unit = row.GetValueOrDefault("FrequencyUnit");
        if (string.IsNullOrWhiteSpace(unit))
        {
            return;
        }

        var clean = unit.Trim().Replace(" ", "", StringComparison.OrdinalIgnoreCase).Replace("/", "", StringComparison.OrdinalIgnoreCase);
        if (clean.Contains("pc", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("piece", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("part", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyUnit"] = "Pieces";
        }
        else if (clean.Contains("box", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyUnit"] = "Box";
        }
        else if (clean.Contains("minute", StringComparison.OrdinalIgnoreCase) || clean.Equals("min", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyUnit"] = "Minutes";
        }
        else if (clean.Contains("hour", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyUnit"] = "Hours";
        }
        else if (clean.Contains("material", StringComparison.OrdinalIgnoreCase) || clean.Contains("coil", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyUnit"] = "MaterialChange";
            row["FrequencyType"] = "Event";
        }
        else if (clean.Contains("tool", StringComparison.OrdinalIgnoreCase) || clean.Contains("setup", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyUnit"] = "ToolChange";
            row["FrequencyType"] = "Event";
        }
        else if (clean.Contains("start", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyUnit"] = "StartOfJob";
            row["FrequencyType"] = "Event";
        }
        else if (clean.Contains("shift", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyUnit"] = "Shift";
            row["FrequencyType"] = "Event";
        }
        else if (clean.Contains("spool", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyUnit"] = "Spool";
            row["FrequencyType"] = "Event";
        }
    }

    private static void NormalizeFrequencyType(Dictionary<string, string> row)
    {
        var type = row.GetValueOrDefault("FrequencyType");
        if (string.IsNullOrWhiteSpace(type))
        {
            return;
        }

        var clean = type.Trim().Replace(" ", "", StringComparison.OrdinalIgnoreCase).Replace("/", "", StringComparison.OrdinalIgnoreCase);
        if (clean.Equals("every", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("quantity", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("piece", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("part", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("box", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyType"] = "Quantity";
        }
        else if (clean.Contains("time", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("minute", StringComparison.OrdinalIgnoreCase) ||
            clean.Equals("min", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("hour", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyType"] = "Time";
        }
        else if (clean.Contains("event", StringComparison.OrdinalIgnoreCase) ||
            clean.StartsWith("at", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("change", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("start", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("setup", StringComparison.OrdinalIgnoreCase) ||
            clean.Contains("shift", StringComparison.OrdinalIgnoreCase))
        {
            row["FrequencyType"] = "Event";
        }
    }

    private static void NormalizeRuleSet(Dictionary<string, string> row)
    {
        var ruleSet = row.GetValueOrDefault("AlertRuleSet");
        if (string.IsNullOrWhiteSpace(ruleSet))
        {
            row["AlertRuleSet"] = "GlobalDefault";
            return;
        }

        var clean = ruleSet.Trim().Replace(" ", "", StringComparison.OrdinalIgnoreCase);
        if (clean.Equals("Default", StringComparison.OrdinalIgnoreCase) ||
            clean.Equals("Global", StringComparison.OrdinalIgnoreCase) ||
            clean.Equals("SystemDefault", StringComparison.OrdinalIgnoreCase))
        {
            row["AlertRuleSet"] = "GlobalDefault";
        }
    }

    private static void NormalizeLeadingInt(Dictionary<string, string> row, string field)
    {
        var value = row.GetValueOrDefault(field);
        if (string.IsNullOrWhiteSpace(value) || int.TryParse(value, out _))
        {
            return;
        }

        var digits = new string(value.Trim().TakeWhile(char.IsDigit).ToArray());
        if (!string.IsNullOrWhiteSpace(digits))
        {
            row[field] = digits;
        }
    }

    private static void ApplySpecDefaults(Dictionary<string, string> row)
    {
    }

    private static void NormalizeImportedDecimalText(Dictionary<string, string> row, params string[] fields)
    {
        foreach (var field in fields)
        {
            if (!row.TryGetValue(field, out var value) || string.IsNullOrWhiteSpace(value))
            {
                continue;
            }

            var text = value.Trim();
            var decimalIndex = text.IndexOf('.');
            if (decimalIndex < 0 || text.Length - decimalIndex - 1 < 12)
            {
                row[field] = text;
                continue;
            }

            var fractional = text[(decimalIndex + 1)..];
            if (!fractional.Contains("999999", StringComparison.Ordinal) &&
                !fractional.Contains("000000", StringComparison.Ordinal))
            {
                row[field] = text;
                continue;
            }

            if (decimal.TryParse(text, NumberStyles.Number, CultureInfo.InvariantCulture, out var parsed))
            {
                row[field] = decimal.Round(parsed, 10).ToString("0.##########", CultureInfo.InvariantCulture);
            }
        }
    }

    private static string InferRowType(Dictionary<string, string> row)
    {
        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("Variable Name")))
        {
            row["CharacteristicName"] = row["Variable Name"];
            row["CharacteristicType"] = "Variable";
            return "Variable";
        }

        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("Attribute Name")))
        {
            row["CharacteristicName"] = row["Attribute Name"];
            row["CharacteristicType"] = "Attribute";
            return "Attribute";
        }

        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("MaterialName")) ||
            !string.IsNullOrWhiteSpace(row.GetValueOrDefault("MaterialPartNum")))
        {
            return "Material";
        }

        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("FieldName")))
        {
            return "JobData";
        }

        return "";
    }

    private static void CopyAlias(Dictionary<string, string> row, string canonicalField, params string[] aliases)
    {
        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault(canonicalField)))
        {
            return;
        }

        var value = Value(row, aliases);
        if (!string.IsNullOrWhiteSpace(value))
        {
            row[canonicalField] = value;
        }
    }

    private static string Value(Dictionary<string, string> row, params string[] fields)
    {
        foreach (var field in fields)
        {
            if (row.TryGetValue(field, out var value) && !string.IsNullOrWhiteSpace(value))
            {
                return value;
            }
        }

        return "";
    }

    private static List<string> ValidateRows(IReadOnlyList<Dictionary<string, string>> rows)
    {
        var errors = new List<string>();
        var seenRows = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        for (var index = 0; index < rows.Count; index++)
        {
            var rowNumber = index + 2;
            var row = rows[index];
            var rowType = RowType(row);

            foreach (var field in BaseRequiredFields)
            {
                Required(row, field, rowNumber, errors);
            }

            if (!IsValidRowType(rowType))
            {
                errors.Add($"Row {rowNumber}: RowType must be Part, Variable, Attribute, JobData, or Material.");
                continue;
            }

            if (rowType != "Part" && !IsValidInspectionPhase(row.GetValueOrDefault("InspectionPhase")))
            {
                errors.Add($"Row {rowNumber}: InspectionPhase must be Startup, Setup, In Process, Coil Change, Spool, or End of Spool.");
            }

            switch (rowType)
            {
                case "Variable":
                case "Attribute":
                    ValidateCharacteristicRow(row, rowNumber, rowType, errors);
                    break;
                case "JobData":
                    ValidateJobDataRow(row, rowNumber, errors);
                    break;
                case "Material":
                    ValidateMaterialRow(row, rowNumber, errors);
                    break;
            }

            var duplicateKey = DuplicateKey(row, rowType);
            if (rowType != "Material" && !seenRows.Add(duplicateKey))
            {
                errors.Add($"Row {rowNumber}: Duplicate {rowType} definition in import.");
            }
        }

        var samplingByCharacteristic = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var row in rows.Where(row => RowType(row) is "Variable" or "Attribute" && HasSamplingSettings(row)))
        {
            var key = $"{row.GetValueOrDefault("PartNum")}|{row.GetValueOrDefault("Operation")}|{row.GetValueOrDefault("CharacteristicName")}";
            var sampling = $"{row.GetValueOrDefault("SampleLayout")}|{row.GetValueOrDefault("MeasurementsPerSample")}";
            if (samplingByCharacteristic.TryGetValue(key, out var previous) && previous != sampling)
                errors.Add($"{key}: SampleLayout and MeasurementsPerSample must be the same across phases.");
            samplingByCharacteristic[key] = sampling;
        }
        foreach (var row in rows.Where(row => RowType(row) is "Variable" or "Attribute" && !HasSamplingSettings(row)))
        {
            var key = $"{row.GetValueOrDefault("PartNum")}|{row.GetValueOrDefault("Operation")}|{row.GetValueOrDefault("CharacteristicName")}";
            if (samplingByCharacteristic.ContainsKey(key)) errors.Add($"{key}: Provide sampling settings for every imported phase of the variable.");
        }
        return errors;
    }

    private static void ValidateCharacteristicRow(Dictionary<string, string> row, int rowNumber, string rowType, List<string> errors)
    {
        ApplySpecDefaults(row);

        foreach (var field in CharacteristicRequiredFields)
        {
            Required(row, field, rowNumber, errors);
        }

        if (!Enum.TryParse<CharacteristicType>(row.GetValueOrDefault("CharacteristicType"), true, out var characteristicType))
        {
            errors.Add($"Row {rowNumber}: Invalid CharacteristicType.");
        }
        else if ((rowType == "Variable" && characteristicType != CharacteristicType.Variable) ||
            (rowType == "Attribute" && characteristicType != CharacteristicType.Attribute))
        {
            errors.Add($"Row {rowNumber}: RowType and CharacteristicType must match.");
        }

        if (!int.TryParse(row.GetValueOrDefault("SampleSize"), out var sampleSize) || sampleSize <= 0)
        {
            errors.Add($"Row {rowNumber}: SampleSize must be greater than zero.");
        }
        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("PhysicalSampleSize")) &&
            (!int.TryParse(row["PhysicalSampleSize"], out var physicalSize) || physicalSize <= 0))
            errors.Add($"Row {rowNumber}: PhysicalSampleSize must be greater than zero when provided.");
        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("SampleLayout")) &&
            row["SampleLayout"] is not ("Standard" or "FrontBack" or "LowerUpper"))
            errors.Add($"Row {rowNumber}: Invalid SampleLayout.");
        // Older workbooks keep their existing count semantics when these optional fields are absent.
        if (HasSamplingSettings(row))
        {
            if (row.GetValueOrDefault("SampleLayout") is not ("Standard" or "FrontBack" or "LowerUpper"))
                errors.Add($"Row {rowNumber}: SampleLayout is required with sampling settings.");
            var hasSamples = int.TryParse(row.GetValueOrDefault("SamplesPerSection"), out var samples) && samples > 0;
            var hasPlaces = int.TryParse(row.GetValueOrDefault("MeasurementsPerSample"), out var places) && places > 0;
            if (!hasSamples) errors.Add($"Row {rowNumber}: SamplesPerSection must be greater than zero.");
            if (!hasPlaces) errors.Add($"Row {rowNumber}: MeasurementsPerSample must be greater than zero.");
            if (characteristicType == CharacteristicType.Attribute && places != 1)
                errors.Add($"Row {rowNumber}: Accept/Reject uses one result per section; MeasurementsPerSample must be one.");
            if (hasSamples && hasPlaces)
            {
                var pieces = (long)samples * (InspectionSamplePositionRules.IsGroupedLayout(row.GetValueOrDefault("SampleLayout")) ? 2 : 1);
                var readings = pieces * places;
                if (pieces > int.MaxValue || readings > int.MaxValue ||
                    sampleSize != (characteristicType == CharacteristicType.Attribute ? 1 : readings))
                    errors.Add($"Row {rowNumber}: SampleSize does not match the configured sections, samples, and measurements per sample.");
                if (int.TryParse(row.GetValueOrDefault("PhysicalSampleSize"), out var physical) && physical != pieces)
                    errors.Add($"Row {rowNumber}: PhysicalSampleSize does not match the configured sections and samples.");
            }
        }
        var hasFrequencyType = Enum.TryParse<FrequencyType>(row.GetValueOrDefault("FrequencyType"), true, out var frequencyType);
        if (!hasFrequencyType)
        {
            errors.Add($"Row {rowNumber}: Invalid FrequencyType.");
        }

        if (!int.TryParse(row.GetValueOrDefault("FrequencyValue"), out var frequencyValue) || frequencyValue <= 0)
        {
            errors.Add($"Row {rowNumber}: FrequencyValue must be greater than zero.");
        }

        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("FirstDueValue")) &&
            (!int.TryParse(row.GetValueOrDefault("FirstDueValue"), out var firstDueValue) || firstDueValue <= 0))
        {
            errors.Add($"Row {rowNumber}: FirstDueValue must be greater than zero when provided.");
        }

        var hasFrequencyUnit = Enum.TryParse<FrequencyUnit>(row.GetValueOrDefault("FrequencyUnit"), true, out var frequencyUnit);
        if (!hasFrequencyUnit)
        {
            errors.Add($"Row {rowNumber}: Invalid FrequencyUnit.");
        }
        else if (hasFrequencyType && !IsValidFrequencyPair(frequencyType, frequencyUnit))
        {
            errors.Add($"Row {rowNumber}: Invalid frequency. FrequencyType and FrequencyUnit are not compatible.");
        }

        if (!IsSupportedRuleSet(row.GetValueOrDefault("AlertRuleSet") ?? ""))
        {
            errors.Add($"Row {rowNumber}: Invalid AlertRuleSet.");
        }

        if (rowType == "Variable")
        {
            ValidateVariableLimits(row, rowNumber, errors);
        }

        ValidateSourceText(row, rowNumber, errors);
    }

    private static bool IsPhaseMatrixExpanded(Dictionary<string, string> row)
    {
        return row.TryGetValue("PhaseMatrixSampleSizeProvided", out _);
    }

    private static bool HasSamplingSettings(IReadOnlyDictionary<string, string> row) =>
        !string.IsNullOrWhiteSpace(row.GetValueOrDefault("MeasurementsPerSample")) ||
        !string.IsNullOrWhiteSpace(row.GetValueOrDefault("SamplesPerSection"));

    private static void ValidateSourceText(Dictionary<string, string> row, int rowNumber, List<string> errors)
    {
        var text = row.GetValueOrDefault("Location") ?? "";
        if (string.IsNullOrWhiteSpace(text))
        {
            return;
        }

        if (text.Contains("Invalid parsed source limits removed", StringComparison.OrdinalIgnoreCase) ||
            text.Contains("Reference Work Instructions", StringComparison.OrdinalIgnoreCase) ||
            text.Contains("Initials", StringComparison.OrdinalIgnoreCase) && text.Length > 120)
        {
            errors.Add($"Row {rowNumber}: Requirement/source text appears to contain parsed PDF table contamination. Rebuild this row from the source inspection sheet.");
        }
    }

    private static void ValidateVariableLimits(Dictionary<string, string> row, int rowNumber, List<string> errors)
    {
        var hasAnySpec = HasAnySpecValue(row);
        if (!hasAnySpec)
        {
            ValidateControlLimits(row, rowNumber, errors);
            return;
        }

        if (!OptionalDecimal(row, "LSL", out var lsl) ||
            !OptionalDecimal(row, "USL", out var usl) ||
            !OptionalDecimal(row, "Nominal", out _))
        {
            errors.Add($"Row {rowNumber}: Nominal, LSL, and USL must be numeric when provided for Variable rows.");
        }
        else if (lsl.HasValue && usl.HasValue && lsl.Value > usl.Value)
        {
            errors.Add($"Row {rowNumber}: Invalid spec limits. LSL must be less than or equal to USL.");
        }

        ValidateControlLimits(row, rowNumber, errors);
    }

    private static void ValidateControlLimits(Dictionary<string, string> row, int rowNumber, List<string> errors)
    {
        if (!OptionalDecimal(row, "LCL", out var lcl) || !OptionalDecimal(row, "UCL", out var ucl))
        {
            errors.Add($"Row {rowNumber}: LCL and UCL must be numeric when provided.");
        }
        else if (lcl.HasValue && ucl.HasValue && lcl.Value >= ucl.Value)
        {
            errors.Add($"Row {rowNumber}: Invalid control limits. LCL must be less than UCL.");
        }
    }

    private static void ValidateJobDataRow(Dictionary<string, string> row, int rowNumber, List<string> errors)
    {
        Required(row, "FieldName", rowNumber, errors);
        ValidateRequiredFlag(row, rowNumber, errors);
        ValidateDisplayOrder(row, rowNumber, errors);
    }

    private static void ValidateMaterialRow(Dictionary<string, string> row, int rowNumber, List<string> errors)
    {
        Required(row, "MaterialName", rowNumber, errors);
        Required(row, "MaterialPartNum", rowNumber, errors);
        Required(row, "MaterialDescription", rowNumber, errors);
        ValidateRequiredFlag(row, rowNumber, errors);
        ValidateDisplayOrder(row, rowNumber, errors);
    }

    private static void ValidateRequiredFlag(Dictionary<string, string> row, int rowNumber, List<string> errors)
    {
        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("IsRequired")) &&
            !IsBooleanLike(row.GetValueOrDefault("IsRequired")))
        {
            errors.Add($"Row {rowNumber}: IsRequired must be true or false when provided.");
        }
    }

    private static void ValidateDisplayOrder(Dictionary<string, string> row, int rowNumber, List<string> errors)
    {
        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("DisplayOrder")) &&
            (!int.TryParse(row.GetValueOrDefault("DisplayOrder"), out var displayOrder) || displayOrder < 0))
        {
            errors.Add($"Row {rowNumber}: DisplayOrder must be zero or greater when provided.");
        }
    }

    private void Upsert(Dictionary<string, string> row)
    {
        var part = UpsertPart(row);
        switch (RowType(row))
        {
            case "Variable":
            case "Attribute":
                UpsertCharacteristic(row, part);
                break;
            case "JobData":
                UpsertJobDataField(row, part);
                break;
            case "Material":
                UpsertMaterialField(row, part);
                break;
        }
    }

    private Part UpsertPart(Dictionary<string, string> row)
    {
        var part = repository.Parts.FirstOrDefault(p => p.PartNum.Equals(row["PartNum"], StringComparison.OrdinalIgnoreCase));
        if (part is null)
        {
            part = new Part { PartNum = row["PartNum"].Trim(), Description = row["PartDescription"].Trim(), ProductGroup = CleanProductGroup(row.GetValueOrDefault("ProductGroup")) };
            repository.Parts.Add(part);
        }
        else
        {
            part.Description = row["PartDescription"].Trim();
            part.ProductGroup = CleanProductGroup(row.GetValueOrDefault("ProductGroup"));
        }

        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("BlankCode")))
        {
            part.BlankCode = row["BlankCode"].Trim();
        }

        if (!string.IsNullOrWhiteSpace(row.GetValueOrDefault("HoleSize")))
        {
            part.HoleSize = row["HoleSize"].Trim();
        }

        return part;
    }

    private void UpsertCharacteristic(Dictionary<string, string> row, Part part)
    {
        var process = repository.Processes.FirstOrDefault(p => p.ProcessCode.Equals(row["Operation"], StringComparison.OrdinalIgnoreCase));
        if (process is null)
        {
            process = new ManufacturingProcess { ProcessCode = row["Operation"].Trim(), Description = row["Operation"].Trim() };
            repository.Processes.Add(process);
        }
        else
        {
            process.Description = row["Operation"].Trim();
        }

        const int operationSeq = 10;
        var operation = repository.Operations.FirstOrDefault(o =>
            o.PartId == part.Id &&
            o.ProcessId == process.Id &&
            o.OperationSeq == operationSeq);
        if (operation is null)
        {
            operation = new Operation { PartId = part.Id, ProcessId = process.Id, OperationSeq = operationSeq };
            repository.Operations.Add(operation);
        }

        var characteristic = repository.Characteristics.FirstOrDefault(c =>
            c.OperationId == operation.Id &&
            c.Name.Equals(row["CharacteristicName"], StringComparison.OrdinalIgnoreCase));
        RemoveJobDataFieldsForInspectionItem(part, row["CharacteristicName"]);
        if (characteristic is null)
        {
            characteristic = new Characteristic
            {
                OperationId = operation.Id,
                Name = row["CharacteristicName"].Trim(),
                Type = Enum.Parse<CharacteristicType>(row["CharacteristicType"], true),
                UnitOfMeasure = row.GetValueOrDefault("UnitOfMeasure")?.Trim() ?? "",
                Location = row.GetValueOrDefault("Location")?.Trim() ?? "",
                InspectionMethod = row.GetValueOrDefault("InspectionMethod")?.Trim() ?? ""
            };
            repository.Characteristics.Add(characteristic);
        }
        else
        {
            characteristic.Type = Enum.Parse<CharacteristicType>(row["CharacteristicType"], true);
            characteristic.UnitOfMeasure = row.GetValueOrDefault("UnitOfMeasure")?.Trim() ?? "";
            characteristic.Location = row.GetValueOrDefault("Location")?.Trim() ?? "";
            characteristic.InspectionMethod = row.GetValueOrDefault("InspectionMethod")?.Trim() ?? "";
        }

        if (row.TryGetValue("SampleLayout", out var sampleLayout))
            characteristic.SampleLayout = string.IsNullOrWhiteSpace(sampleLayout) ? null : sampleLayout.Trim();
        if (HasSamplingSettings(row)) characteristic.MeasurementsPerSample = int.Parse(row["MeasurementsPerSample"]);
        UpsertSpecLimit(row, characteristic);
        UpsertPlan(row, characteristic);
        if (characteristic.Type == CharacteristicType.Variable)
        {
            UpsertControlLimit(row, part, process, operationSeq);
        }
    }

    private void RemoveJobDataFieldsForInspectionItem(Part part, string characteristicName)
    {
        repository.PartJobDataFields.RemoveAll(field =>
            field.PartId == part.Id &&
            field.FieldName.Equals(characteristicName.Trim(), StringComparison.OrdinalIgnoreCase));
    }

    private void UpsertSpecLimit(Dictionary<string, string> row, Characteristic characteristic)
    {
        var isVariable = characteristic.Type == CharacteristicType.Variable;
        if (!isVariable && HasSamplingSettings(row))
        {
            repository.SpecLimits.RemoveAll(s => s.CharacteristicId == characteristic.Id);
            return;
        }
        if (isVariable && !HasAnySpecValue(row))
        {
            repository.SpecLimits.RemoveAll(s => s.CharacteristicId == characteristic.Id);
            return;
        }

        if (isVariable && !HasCompleteSpecValue(row))
        {
            repository.SpecLimits.RemoveAll(s => s.CharacteristicId == characteristic.Id);
            return;
        }

        var nominal = isVariable ? ParsedNominalOrMidpoint(row) : 1m;
        var lsl = isVariable ? decimal.Parse(row["LSL"]) : 1m;
        var usl = isVariable ? decimal.Parse(row["USL"]) : 1m;
        var spec = repository.SpecLimits.FirstOrDefault(s => s.CharacteristicId == characteristic.Id);
        if (spec is null)
        {
            repository.SpecLimits.Add(new SpecLimit { CharacteristicId = characteristic.Id, Nominal = nominal, Lsl = lsl, Usl = usl });
            return;
        }

        spec.Nominal = nominal;
        spec.Lsl = lsl;
        spec.Usl = usl;
    }

    private void UpsertPlan(Dictionary<string, string> row, Characteristic characteristic)
    {
        var inspectionPhase = NormalizeInspectionPhase(row.GetValueOrDefault("InspectionPhase"));
        var plan = repository.InspectionPlans.FirstOrDefault(p =>
            p.CharacteristicId == characteristic.Id &&
            p.InspectionPhase.Equals(inspectionPhase, StringComparison.OrdinalIgnoreCase));
        if (plan is null)
        {
            repository.InspectionPlans.Add(new InspectionPlan
            {
                CharacteristicId = characteristic.Id,
                InspectionPhase = inspectionPhase,
                Nominal = PlanNominal(row, characteristic),
                Lsl = PlanLsl(row, characteristic),
                Usl = PlanUsl(row, characteristic),
                SampleSize = ImportedSampleSize(row, characteristic),
                PhysicalSampleSize = ImportedPhysicalSampleSize(row),
                SamplesPerSection = HasSamplingSettings(row) ? int.Parse(row["SamplesPerSection"]) : null,
                DisplayOrder = OptionalInt(row, "DisplayOrder", repository.InspectionPlans.Count(item => item.CharacteristicId == characteristic.Id)),
                AlertRuleSet = row["AlertRuleSet"].Trim(),
                Frequency = BuildFrequency(row)
            });
            return;
        }

        plan.InspectionPhase = inspectionPhase;
        plan.Nominal = PlanNominal(row, characteristic);
        plan.Lsl = PlanLsl(row, characteristic);
        plan.Usl = PlanUsl(row, characteristic);
        plan.SampleSize = ImportedSampleSize(row, characteristic);
        if (row.ContainsKey("PhysicalSampleSize")) plan.PhysicalSampleSize = ImportedPhysicalSampleSize(row);
        if (HasSamplingSettings(row))
        {
            plan.SamplesPerSection = int.Parse(row["SamplesPerSection"]);
            plan.PhysicalSampleSize = ImportedPhysicalSampleSize(row);
        }
        plan.DisplayOrder = OptionalInt(row, "DisplayOrder", plan.DisplayOrder);
        plan.AlertRuleSet = row["AlertRuleSet"].Trim();
        plan.Frequency = BuildFrequency(row);
    }

    private static int ImportedSampleSize(IReadOnlyDictionary<string, string> row, Characteristic characteristic)
    {
        return characteristic.Type == CharacteristicType.Attribute ? 1 : int.Parse(row["SampleSize"]);
    }

    private static int? ImportedPhysicalSampleSize(IReadOnlyDictionary<string, string> row) =>
        HasSamplingSettings(row) ? int.Parse(row["SamplesPerSection"]) *
            (InspectionSamplePositionRules.IsGroupedLayout(row.GetValueOrDefault("SampleLayout")) ? 2 : 1) :
        int.TryParse(row.GetValueOrDefault("PhysicalSampleSize"), out var count) && count > 0 ? count : null;

    private static decimal? PlanNominal(IReadOnlyDictionary<string, string> row, Characteristic characteristic)
    {
        if (characteristic.Type != CharacteristicType.Variable || !TryPlanSpec(row, out var nominal, out _, out _))
        {
            return null;
        }

        return nominal;
    }

    private static decimal? PlanLsl(IReadOnlyDictionary<string, string> row, Characteristic characteristic)
    {
        if (characteristic.Type != CharacteristicType.Variable || !TryPlanSpec(row, out _, out var lsl, out _))
        {
            return null;
        }

        return lsl;
    }

    private static decimal? PlanUsl(IReadOnlyDictionary<string, string> row, Characteristic characteristic)
    {
        if (characteristic.Type != CharacteristicType.Variable || !TryPlanSpec(row, out _, out _, out var usl))
        {
            return null;
        }

        return usl;
    }

    private static bool TryPlanSpec(IReadOnlyDictionary<string, string> row, out decimal? nominal, out decimal? lsl, out decimal? usl)
    {
        nominal = null;
        lsl = null;
        usl = null;
        if (!OptionalDecimal(row, "LSL", out lsl) ||
            !OptionalDecimal(row, "USL", out usl) ||
            !OptionalDecimal(row, "Nominal", out nominal))
        {
            return false;
        }

        return nominal.HasValue || lsl.HasValue || usl.HasValue;
    }

    private void UpsertJobDataField(Dictionary<string, string> row, Part part)
    {
        var inspectionPhase = NormalizeInspectionPhase(row.GetValueOrDefault("InspectionPhase"));
        var fieldName = row["FieldName"].Trim();
        RemoveInspectionArtifactsForJobDataField(part, fieldName);
        if (IsRedundantJobDataField(fieldName))
        {
            repository.PartJobDataFields.RemoveAll(item =>
                item.PartId == part.Id &&
                item.InspectionPhase.Equals(inspectionPhase, StringComparison.OrdinalIgnoreCase) &&
                IsRedundantJobDataField(item.FieldName));
            return;
        }

        var field = repository.PartJobDataFields.FirstOrDefault(item =>
            item.PartId == part.Id &&
            item.InspectionPhase.Equals(inspectionPhase, StringComparison.OrdinalIgnoreCase) &&
            item.FieldName.Equals(fieldName, StringComparison.OrdinalIgnoreCase));
        if (field is null)
        {
            field = new PartJobDataField { PartId = part.Id, InspectionPhase = inspectionPhase, FieldName = fieldName };
            repository.PartJobDataFields.Add(field);
        }

        field.IsRequired = OptionalBool(row, "IsRequired", true);
        field.Instruction = string.IsNullOrWhiteSpace(row.GetValueOrDefault("Location")) ? null : row["Location"].Trim();
        field.DisplayOrder = OptionalInt(row, "DisplayOrder", repository.PartJobDataFields.Count(item => item.PartId == part.Id && item.InspectionPhase.Equals(inspectionPhase, StringComparison.OrdinalIgnoreCase)));
    }

    private void RemoveInspectionArtifactsForJobDataField(Part part, string fieldName)
    {
        var characteristics =
            (from operation in repository.Operations
             join process in repository.Processes on operation.ProcessId equals process.Id
             join characteristic in repository.Characteristics on operation.Id equals characteristic.OperationId
             where operation.PartId == part.Id &&
                characteristic.Name.Equals(fieldName.Trim(), StringComparison.OrdinalIgnoreCase)
             select new { operation, process, characteristic })
            .ToArray();

        foreach (var item in characteristics)
        {
            repository.InspectionPlans.RemoveAll(plan => plan.CharacteristicId == item.characteristic.Id);
            repository.SpecLimits.RemoveAll(limit => limit.CharacteristicId == item.characteristic.Id);
            repository.ControlLimits.RemoveAll(limit =>
                limit.PartNum.Equals(part.PartNum, StringComparison.OrdinalIgnoreCase) &&
                limit.ProcessCode.Equals(item.process.ProcessCode, StringComparison.OrdinalIgnoreCase) &&
                limit.OperationSeq == item.operation.OperationSeq &&
                limit.CharacteristicName.Equals(item.characteristic.Name, StringComparison.OrdinalIgnoreCase));
            repository.Characteristics.RemoveAll(characteristic => characteristic.Id == item.characteristic.Id);
        }
    }

    private static bool IsRedundantJobDataField(string fieldName)
    {
        return IsPaperCountField(fieldName) || IsRedundantInspectionArtifact(fieldName);
    }

    private static bool IsPaperCountField(string fieldName)
    {
        var normalized = new string((fieldName ?? string.Empty).Where(char.IsLetterOrDigit).ToArray());
        return normalized.Equals("StartCount", StringComparison.OrdinalIgnoreCase) ||
            normalized.Equals("StartingCount", StringComparison.OrdinalIgnoreCase) ||
            normalized.Equals("InitialCount", StringComparison.OrdinalIgnoreCase) ||
            normalized.Equals("EndCount", StringComparison.OrdinalIgnoreCase) ||
            normalized.Equals("EndingCount", StringComparison.OrdinalIgnoreCase) ||
            normalized.Equals("FinalCount", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsRedundantInspectionArtifact(string? fieldName)
    {
        var normalized = new string((fieldName ?? string.Empty).Where(char.IsLetterOrDigit).ToArray());
        return normalized.Equals("NMJobSpool", StringComparison.OrdinalIgnoreCase) ||
            normalized.Equals("NMJobSpoolNumber", StringComparison.OrdinalIgnoreCase) ||
            normalized.Equals("NMSpool", StringComparison.OrdinalIgnoreCase) ||
            normalized.Equals("NMSpoolNumber", StringComparison.OrdinalIgnoreCase);
    }

    private void UpsertMaterialField(Dictionary<string, string> row, Part part)
    {
        var inspectionPhase = NormalizeInspectionPhase(row.GetValueOrDefault("InspectionPhase"));
        var materialName = row["MaterialName"].Trim();
        RemoveJobDataFieldsForMaterial(part, materialName);
        var materialPartNum = row["MaterialPartNum"].Trim();
        var materialNameImportKey = $"{part.Id}|{inspectionPhase}|{materialName}";
        var alreadySawSameMaterialNameThisImport = !materialNamesSeenInCurrentImport.Add(materialNameImportKey);
        var matchingMaterialNameFields = repository.PartMaterialFields
            .Where(item =>
                item.PartId == part.Id &&
                item.InspectionPhase.Equals(inspectionPhase, StringComparison.OrdinalIgnoreCase) &&
                item.MaterialName.Equals(materialName, StringComparison.OrdinalIgnoreCase))
            .ToArray();
        var field = matchingMaterialNameFields.FirstOrDefault(item =>
            item.MaterialPartNum.Equals(materialPartNum, StringComparison.OrdinalIgnoreCase)) ??
            (!alreadySawSameMaterialNameThisImport && matchingMaterialNameFields.Length == 1 ? matchingMaterialNameFields[0] : null);
        if (field is null)
        {
            field = new PartMaterialField
            {
                PartId = part.Id,
                InspectionPhase = inspectionPhase,
                MaterialName = materialName,
                MaterialPartNum = materialPartNum,
                MaterialDescription = row["MaterialDescription"].Trim()
            };
            repository.PartMaterialFields.Add(field);
        }

        field.MaterialPartNum = materialPartNum;
        field.MaterialDescription = row["MaterialDescription"].Trim();
        field.IsRequired = OptionalBool(row, "IsRequired", true);
        field.DisplayOrder = OptionalInt(row, "DisplayOrder", repository.PartMaterialFields.Count(item => item.PartId == part.Id));
    }

    private void RemoveJobDataFieldsForMaterial(Part part, string materialName)
    {
        repository.PartJobDataFields.RemoveAll(field =>
            field.PartId == part.Id &&
            IsMaterialLotFieldFor(field.FieldName, materialName));
    }

    private static bool IsMaterialLotFieldFor(string fieldName, string materialName)
    {
        var normalizedField = fieldName.Trim().ToLowerInvariant();
        var normalizedMaterial = materialName.Trim().ToLowerInvariant();
        return normalizedField.Contains("lot") &&
            (normalizedField.Contains(normalizedMaterial) || normalizedField.Contains("material"));
    }

    private static string DuplicateKey(Dictionary<string, string> row, string rowType)
    {
        var phase = NormalizeInspectionPhase(row.GetValueOrDefault("InspectionPhase"));
        var part = row.GetValueOrDefault("PartNum");
        return rowType switch
        {
            "Variable" or "Attribute" => $"{rowType}|{part}|{row.GetValueOrDefault("Operation")}|{phase}|{row.GetValueOrDefault("CharacteristicName")}",
            "JobData" => $"{rowType}|{part}|{phase}|{row.GetValueOrDefault("FieldName")}",
            "Material" => $"{rowType}|{part}|{phase}|{row.GetValueOrDefault("MaterialName")}",
            "Part" => $"{rowType}|{part}",
            _ => $"{rowType}|{part}|{phase}"
        };
    }

    private static bool IsValidFrequencyPair(FrequencyType type, FrequencyUnit unit)
    {
        return type switch
        {
            FrequencyType.Time => unit is FrequencyUnit.Minutes or FrequencyUnit.Hours,
            FrequencyType.Quantity => unit is FrequencyUnit.Pieces or FrequencyUnit.Box,
            FrequencyType.Event => unit is FrequencyUnit.StartOfJob or FrequencyUnit.MaterialChange or FrequencyUnit.ToolChange or FrequencyUnit.Restart or FrequencyUnit.Shift or FrequencyUnit.Spool,
            _ => false
        };
    }

    private static bool IsSupportedRuleSet(string ruleSet)
    {
        return string.Equals(ruleSet, "WesternElectric", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ruleSet, "GlobalDefault", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ruleSet, "NelsonRules", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ruleSet, "Cusum", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ruleSet, "Ewma", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ruleSet, "MovingAverageTrend", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ruleSet, "LinearTrendSlope", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ruleSet, "Custom", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ruleSet, "SpecLimitOnly", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(ruleSet, "None", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsValidInspectionPhase(string? value)
    {
        return string.IsNullOrWhiteSpace(value) ||
            value.Trim().Equals("Startup", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("Set Up", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("Setup", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("Coil Change", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("Spool", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("Spool Start", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("End of Spool", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("EndOfSpool", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("Spool End", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("In Process", StringComparison.OrdinalIgnoreCase);
    }

    private static string NormalizeInspectionPhase(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return "In Process";
        }

        var phase = value.Trim();
        if (phase.Equals("Startup", StringComparison.OrdinalIgnoreCase))
        {
            return "Startup";
        }
        if (phase.Equals("Spool", StringComparison.OrdinalIgnoreCase) ||
            phase.Equals("Spool Start", StringComparison.OrdinalIgnoreCase))
        {
            return "Spool";
        }
        if (phase.Equals("End of Spool", StringComparison.OrdinalIgnoreCase) ||
            phase.Equals("EndOfSpool", StringComparison.OrdinalIgnoreCase) ||
            phase.Equals("Spool End", StringComparison.OrdinalIgnoreCase))
        {
            return "End of Spool";
        }
        if (phase.Equals("Coil Change", StringComparison.OrdinalIgnoreCase))
        {
            return "Coil Change";
        }

        return phase.Equals("Set Up", StringComparison.OrdinalIgnoreCase) ||
            phase.Equals("Setup", StringComparison.OrdinalIgnoreCase)
            ? "Setup"
            : phase.Equals("In Process", StringComparison.OrdinalIgnoreCase) ||
                phase.Equals("InProcess", StringComparison.OrdinalIgnoreCase)
                ? "In Process"
                : phase;
    }

    private void UpsertControlLimit(Dictionary<string, string> row, Part part, ManufacturingProcess process, int operationSeq)
    {
        var hasExplicitLcl = OptionalDecimal(row, "LCL", out var parsedLcl) && parsedLcl.HasValue;
        var hasExplicitUcl = OptionalDecimal(row, "UCL", out var parsedUcl) && parsedUcl.HasValue;
        if (!hasExplicitLcl || !hasExplicitUcl)
        {
            repository.ControlLimits.RemoveAll(limit =>
                limit.PartNum.Equals(part.PartNum, StringComparison.OrdinalIgnoreCase) &&
                limit.ProcessCode.Equals(process.ProcessCode, StringComparison.OrdinalIgnoreCase) &&
                limit.OperationSeq == operationSeq &&
                limit.CharacteristicName.Equals(row["CharacteristicName"], StringComparison.OrdinalIgnoreCase));
            return;
        }

        var lcl = parsedLcl!.Value;
        var ucl = parsedUcl!.Value;
        OptionalDecimal(row, "Nominal", out var explicitNominal);
        var nominal = explicitNominal ?? (lcl + ucl) / 2m;

        if (lcl >= ucl)
        {
            repository.ControlLimits.RemoveAll(limit =>
                limit.PartNum.Equals(part.PartNum, StringComparison.OrdinalIgnoreCase) &&
                limit.ProcessCode.Equals(process.ProcessCode, StringComparison.OrdinalIgnoreCase) &&
                limit.OperationSeq == operationSeq &&
                limit.CharacteristicName.Equals(row["CharacteristicName"], StringComparison.OrdinalIgnoreCase));
            return;
        }

        var limit = repository.ControlLimits.FirstOrDefault(item =>
            item.PartNum.Equals(part.PartNum, StringComparison.OrdinalIgnoreCase) &&
            item.ProcessCode.Equals(process.ProcessCode, StringComparison.OrdinalIgnoreCase) &&
            item.OperationSeq == operationSeq &&
            item.CharacteristicName.Equals(row["CharacteristicName"], StringComparison.OrdinalIgnoreCase));

        if (limit is null)
        {
            repository.ControlLimits.Add(new ControlLimitSet
            {
                PartNum = part.PartNum,
                ProcessCode = process.ProcessCode,
                OperationSeq = operationSeq,
                CharacteristicName = row["CharacteristicName"].Trim(),
                CenterLine = nominal,
                Lcl = lcl,
                Ucl = ucl
            });
            return;
        }

        limit.CenterLine = nominal;
        limit.Lcl = lcl;
        limit.Ucl = ucl;
    }

    private static bool HasAnySpecValue(Dictionary<string, string> row)
    {
        return !string.IsNullOrWhiteSpace(row.GetValueOrDefault("LSL")) ||
            !string.IsNullOrWhiteSpace(row.GetValueOrDefault("USL"));
    }

    private static bool HasCompleteSpecValue(Dictionary<string, string> row)
    {
        return !string.IsNullOrWhiteSpace(row.GetValueOrDefault("LSL")) &&
            !string.IsNullOrWhiteSpace(row.GetValueOrDefault("USL"));
    }

    private static decimal ParsedNominalOrMidpoint(IReadOnlyDictionary<string, string> row)
    {
        if (OptionalDecimal(row, "Nominal", out var nominal) && nominal.HasValue)
        {
            return nominal.Value;
        }

        return (decimal.Parse(row["LSL"]) + decimal.Parse(row["USL"])) / 2m;
    }

    private static InspectionFrequency BuildFrequency(Dictionary<string, string> row)
    {
        var firstDueValue = OptionalInt(row, "FirstDueValue", 0);
        return new InspectionFrequency
        {
            Type = Enum.Parse<FrequencyType>(row["FrequencyType"], true),
            Value = int.Parse(row["FrequencyValue"]),
            Unit = Enum.Parse<FrequencyUnit>(row["FrequencyUnit"], true),
            FirstDueValue = firstDueValue > 0 ? firstDueValue : null
        };
    }

    private static bool OptionalDecimal(IReadOnlyDictionary<string, string> row, string field, out decimal? value)
    {
        value = null;
        if (!row.TryGetValue(field, out var text) || string.IsNullOrWhiteSpace(text))
        {
            return true;
        }

        if (!decimal.TryParse(text, out var parsed))
        {
            return false;
        }

        value = parsed;
        return true;
    }

    private static bool OptionalBool(Dictionary<string, string> row, string field, bool fallback)
    {
        if (!row.TryGetValue(field, out var value) || string.IsNullOrWhiteSpace(value))
        {
            return fallback;
        }

        return IsTruthy(value);
    }

    private static int OptionalInt(Dictionary<string, string> row, string field, int fallback)
    {
        return row.TryGetValue(field, out var value) && int.TryParse(value, out var parsed) ? parsed : fallback;
    }

    private static void Required(Dictionary<string, string> row, string field, int rowNumber, List<string> errors)
    {
        if (!row.TryGetValue(field, out var value) || string.IsNullOrWhiteSpace(value))
        {
            errors.Add($"Row {rowNumber}: Missing required field {field}.");
        }
    }

    private static string RowType(Dictionary<string, string> row) => CanonicalRowType(row.GetValueOrDefault("RowType"));

    private static string CanonicalRowType(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return "";
        }

        var clean = value.Trim().Replace(" ", "", StringComparison.OrdinalIgnoreCase);
        if (clean.Equals("AcceptReject", StringComparison.OrdinalIgnoreCase) || clean.Equals("Accept/Reject", StringComparison.OrdinalIgnoreCase) || clean.Equals("Attributes", StringComparison.OrdinalIgnoreCase))
        {
            return "Attribute";
        }

        return clean switch
        {
            _ when clean.Equals("Variable", StringComparison.OrdinalIgnoreCase) || clean.Equals("Variables", StringComparison.OrdinalIgnoreCase) => "Variable",
            _ when clean.Equals("Attribute", StringComparison.OrdinalIgnoreCase) => "Attribute",
            _ when clean.Equals("Part", StringComparison.OrdinalIgnoreCase) => "Part",
            _ when clean.Equals("Inspection", StringComparison.OrdinalIgnoreCase) => "Inspection",
            _ when clean.Equals("JobData", StringComparison.OrdinalIgnoreCase) => "JobData",
            _ when clean.Equals("Material", StringComparison.OrdinalIgnoreCase) || clean.Equals("Materials", StringComparison.OrdinalIgnoreCase) => "Material",
            _ => value.Trim()
        };
    }

    private static bool IsBooleanLike(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return false;
        }

        return value.Trim().Equals("false", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("no", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("n", StringComparison.OrdinalIgnoreCase) ||
            value.Trim().Equals("0", StringComparison.OrdinalIgnoreCase) ||
            IsTruthy(value);
    }

    private static bool IsValidRowType(string rowType) => rowType is "Part" or "Variable" or "Attribute" or "JobData" or "Material";

    private static string CleanProductGroup(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return "General Production";
        }

        var trimmed = value.Trim();
        return trimmed.Equals("General", StringComparison.OrdinalIgnoreCase) ? "General Production" : trimmed;
    }
}

internal sealed record PhaseMatrixDefinition(string CanonicalName, IReadOnlyList<string> Prefixes);
