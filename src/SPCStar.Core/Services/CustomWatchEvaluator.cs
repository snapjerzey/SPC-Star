using SPCStar.Core.Domain;

namespace SPCStar.Core.Services;

internal static class CustomWatchEvaluator
{
    internal static bool IsNear(decimal value, decimal? lower, decimal? upper, CustomDriftRuleSettings rule, bool high)
    {
        var o = rule.Options;
        if ((lower.HasValue && value < lower) || (upper.HasValue && value > upper)) return false;
        if (high && upper.HasValue && rule.Direction != "Below" && value == upper.Value) return true;
        if (!high && lower.HasValue && rule.Direction != "Above" && value == lower.Value) return true;
        var width = o.ZoneMode == "Distance" ? o.ZoneDistance : lower.HasValue && upper.HasValue && upper > lower
            ? (upper.Value - lower.Value) * o.ZonePercent / 100m : 0m;
        if (width <= 0) return false;
        return high ? upper.HasValue && rule.Direction != "Below" && upper.Value - value <= width
            : lower.HasValue && rule.Direction != "Above" && value - lower.Value <= width;
    }

    internal sealed record Evaluation(IReadOnlyList<string> Reasons, bool IsNormal);

    internal sealed class Sequence(decimal? lower, decimal? upper, CustomDriftRuleSettings rule)
    {
        private decimal? previous;
        private int up = 1;
        private int down = 1;
        private readonly Queue<(bool High, bool Low)> recent = new();

        public void Reset()
        {
            previous = null;
            up = down = 1;
            recent.Clear();
        }

        public Evaluation Push(decimal value)
        {
            var o = rule.Options;
            if (!o.Enabled || (lower.HasValue && value < lower) || (upper.HasValue && value > upper))
            {
                Reset();
                return new([], false);
            }
            if (previous.HasValue)
            {
                if (value > previous)
                {
                    up++;
                    if (o.ResetOnReversal) down = 1;
                }
                else if (value < previous)
                {
                    down++;
                    if (o.ResetOnReversal) up = 1;
                }
                else if (o.ResetOnEqual) up = down = 1;
            }
            previous = value;
            var nearUpper = IsNear(value, lower, upper, rule, true);
            var nearLower = IsNear(value, lower, upper, rule, false);
            recent.Enqueue((nearUpper, nearLower));
            while (recent.Count > Math.Max(1, o.RepeatedWindow)) recent.Dequeue();

            var conditions = new List<(bool Matched, string Reason)>();
            if (o.TrendEnabled)
            {
                var high = upper.HasValue && rule.Direction != "Below" && up >= rule.WindowSize;
                var low = lower.HasValue && rule.Direction != "Above" && down >= rule.WindowSize;
                conditions.Add((high || low, $"Trending toward {(high ? "upper" : "lower")} specification limit ({rule.WindowSize} consecutive samples)."));
            }
            if (o.NearLimitEnabled)
                conditions.Add((nearUpper || nearLower, $"Near {(nearUpper && nearLower ? "upper and lower" : nearUpper ? "upper" : "lower")} specification limit."));
            if (o.RepeatedNearLimitEnabled)
            {
                var high = recent.Count(item => item.High);
                var low = recent.Count(item => item.Low);
                var matched = recent.Count >= o.RepeatedWindow && (high >= o.RepeatedCount || low >= o.RepeatedCount);
                conditions.Add((matched, $"Repeated near-{(high >= o.RepeatedCount ? "upper" : "lower")}-limit results ({o.RepeatedCount} of {o.RepeatedWindow} samples)."));
            }
            var normal = conditions.All(item => !item.Matched);
            if (o.Combination == "All" && conditions.Any(item => !item.Matched)) return new([], normal);
            return new(conditions.Where(item => item.Matched).Select(item => item.Reason).ToArray(), normal);
        }
    }
}
