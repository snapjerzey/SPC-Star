using SPCStar.Core.Domain;

namespace SPCStar.Core.Services;

public static class InspectionSamplePositionRules
{
    public static bool IsGroupedLayout(string? layout) => layout is "FrontBack" or "LowerUpper";

    public static bool MatchesSavedName(string part, string current, string saved) =>
        saved.Equals(current, StringComparison.OrdinalIgnoreCase) ||
        part == "61033" &&
        (saved.Equals(current + " - Lower", StringComparison.OrdinalIgnoreCase) ||
         saved.Equals(current + " - Upper", StringComparison.OrdinalIgnoreCase));

    private static readonly HashSet<string> Checks = new(StringComparer.OrdinalIgnoreCase)
    {
        "Jaw Height", "Brazed Contact To Jaw Shear Force", "Jaw Width", "Jaw Length", "Jaw Length With Contact",
        "Jaw With Contact Thickness", "Side Contact Location", "Jaw With Contact Angle", "Bottom Contact Location",
        "Contact Diameter After Welding", "Jaw Leg Width", "Jaw Tab Width", "Jaw Tab Center", "Jaw Tab Angle"
    };

    public static bool IsFrontBackCheck(string part, string name, string phase) =>
        part is "70305" or "70307" or "70310" && Checks.Contains(name.Trim()) &&
        phase is "Setup" or "Startup" or "In Process";

    public static string? CreateLabel(string part, string name, string phase, int count, int? index, string? sampleLayout = null,
        string? productGroup = null, int? measurementsPerSample = null)
    {
        if (measurementsPerSample is > 0 && sampleLayout is "Standard" or "FrontBack" or "LowerUpper" &&
            index is int configuredIndex && configuredIndex >= 0 && configuredIndex < count)
        {
            var sections = IsGroupedLayout(sampleLayout) ? 2 : 1;
            var perSection = count / sections;
            if (count % sections != 0 || perSection % measurementsPerSample.Value != 0) return null;
            var offset = configuredIndex % perSection;
            var section = sampleLayout == "FrontBack" ? configuredIndex < perSection ? "Front" : "Back" :
                sampleLayout == "LowerUpper" ? configuredIndex < perSection ? "Lower" : "Upper" : null;
            return (section is null ? "" : section + " - ") + $"Sample {offset / measurementsPerSample.Value + 1}" +
                (measurementsPerSample > 1 ? $" - Place {offset % measurementsPerSample.Value + 1}" : "");
        }
        if (sampleLayout == "Standard") return null;
        if (index is int pairedIndex && pairedIndex >= 0 && pairedIndex < count)
        {
            if (part == "61033" && count == 6 &&
                (name.Equals("Semi Shears to Spring Top - Lower", StringComparison.OrdinalIgnoreCase) ||
                 name.Equals("Semi Shears to Spring Top - Upper", StringComparison.OrdinalIgnoreCase)))
                return $"Sample {pairedIndex / 2 + 1} - Place {pairedIndex % 2 + 1}";
            if (part == "70123" && count == 2 &&
                (name.Equals("Contact Centered On Arm", StringComparison.OrdinalIgnoreCase) ||
                 name.Equals("Terminal Legs Bend", StringComparison.OrdinalIgnoreCase)))
                return $"Sample 1 - Place {pairedIndex + 1}";
            if (part == "70306" && name.Equals("Weld Nub Dia. (2x)", StringComparison.OrdinalIgnoreCase) && count == 6)
                return $"Sample {pairedIndex / 2 + 1} - Weld nub {pairedIndex % 2 + 1}";
            if (productGroup?.Contains("Cutting Edge", StringComparison.OrdinalIgnoreCase) == true &&
                !productGroup.Contains("Drilled", StringComparison.OrdinalIgnoreCase) &&
                name.Contains("L3", StringComparison.OrdinalIgnoreCase) && count is 2 or 6)
                return $"Sample {pairedIndex / 2 + 1} - {(pairedIndex % 2 == 0 ? "Left" : "Right")}";
        }
        if (IsGroupedLayout(sampleLayout) && count > 0 && count % 2 == 0 && index is int position && position >= 0 && position < count)
        {
            var placesPerPiece = sampleLayout == "LowerUpper" || name.Equals("Jaw Height", StringComparison.OrdinalIgnoreCase) ? 2 : 1;
            var perSideCount = count / 2;
            var selectedSide = sampleLayout == "LowerUpper" ? position < perSideCount ? "Lower" : "Upper"
                : position < perSideCount ? "Front" : "Back";
            var offset = position % perSideCount;
            return $"{selectedSide} - Sample {offset / placesPerPiece + 1}" +
                (placesPerPiece > 1 ? $" - Place {offset % placesPerPiece + 1}" : "");
        }
        if (!IsFrontBackCheck(part, name, phase) || index is null) return null;
        var places = name.Equals("Jaw Height", StringComparison.OrdinalIgnoreCase) ? 2 : 1;
        var pieces = phase != "In Process" ? 1 : name.Equals("Brazed Contact To Jaw Shear Force", StringComparison.OrdinalIgnoreCase) ? 3 : 2;
        var perSide = pieces * places;
        if (count != perSide * 2 || index < 0 || index >= count) return null;
        var side = index < perSide ? "Front" : "Back";
        var sideIndex = index.Value % perSide;
        return $"{side} - Sample {sideIndex / places + 1}" + (places > 1 ? $" - Place {sideIndex % places + 1}" : "");
    }

    public static string? DisplayLabel(InspectionMeasurement measurement) =>
        !string.IsNullOrWhiteSpace(measurement.SampleLabel) ? measurement.SampleLabel :
        IsFrontBackCheck(measurement.PartNum, measurement.CharacteristicName, measurement.InspectionPhase)
            ? "Position not recorded" : null;
}
