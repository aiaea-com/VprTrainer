using System.Globalization;
using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace VprTrainer.Data;

public sealed class SectionDefinitionException() : Exception("Invalid section definition");
public sealed class SectionWorkException() : Exception("Invalid section work");

public sealed record AnswerPath(int Section, string? Part, string Aspect)
{
    public JsonArray ToJson() => Part is null ? new(Section, Aspect) : new(Section, Part, Aspect);
}
public sealed record SectionAnswer(AnswerPath Path, JsonElement Value);
public sealed record SectionTaskWork(string TaskId, IReadOnlyList<SectionAnswer> Values);
public sealed record AssessmentDiagnostic(string Code, string Text);
public sealed record SectionCheckResult(AnswerPath Path, string InputState, string Earned, string Maximum,
    IReadOnlyList<AssessmentDiagnostic> Diagnostics, string Status);
public sealed record SectionDeduction(AnswerPath Path, string Amount, AssessmentDiagnostic Diagnostic);
public sealed record SectionTaskResult(string Id, IReadOnlyList<SectionCheckResult> Checks, string BaseAward,
    IReadOnlyList<SectionDeduction> Deductions, string Earned, string Maximum, string Status);
public sealed record SectionVariantResult(IReadOnlyList<SectionTaskResult> Tasks, string Earned, string Maximum, int Mark);

/// <summary>Private admitted task. Return copies of presentation data, never the authoring rules.</summary>
public sealed class AssessedSectionTask
{
    internal AssessedSectionTask(string id, JsonObject presentation, string revision,
        IReadOnlyList<SectionAssessment.Leaf> leaves, IReadOnlyList<SectionAssessment.Check> checks,
        BigInteger maximum, IReadOnlyList<SectionAssessment.Threshold> thresholds)
    {
        Id = id; this.presentation = presentation; DefinitionRevision = revision;
        Leaves = leaves; Checks = checks; Maximum = maximum; Thresholds = thresholds;
    }
    readonly JsonObject presentation;
    public string Id { get; }
    public string DefinitionRevision { get; }
    public JsonObject Presentation() => (JsonObject)presentation.DeepClone();
    internal IReadOnlyList<SectionAssessment.Leaf> Leaves { get; }
    internal IReadOnlyList<SectionAssessment.Check> Checks { get; }
    internal BigInteger Maximum { get; }
    internal IReadOnlyList<SectionAssessment.Threshold> Thresholds { get; }
}

/// <summary>Pure server-side foundation; no HTTP, clock, attempt store or browser grading.</summary>
public static class SectionAssessment
{
    static readonly BigInteger Unit = 1_000_000;
    static readonly Regex Quantity = new(@"\A(?:0|[1-9][0-9]*)(?:\.[0-9]{0,5}[1-9])?\z", RegexOptions.CultureInvariant);
    static readonly Regex Spaces = new(@"\s+", RegexOptions.CultureInvariant);
    const string Vowels = "аеёиоуыэюяАЕЁИОУЫЭЮЯ";
    internal sealed record Leaf(AnswerPath Path, string Kind, JsonNode? Expected, string[] Options,
        string? Text, AnswerPath? Guard, IReadOnlyDictionary<string, JsonNode>? Cases);
    internal sealed record Award(JsonNode? Value, BigInteger Credit, string? Explanation);
    internal sealed record Check(Leaf Leaf, BigInteger Maximum, IReadOnlyList<Award> Awards, string Otherwise);
    internal sealed record Threshold(BigInteger At, BigInteger Points);
    sealed record Match(bool Present, bool Matched, bool Duplicates);

    public static AssessedSectionTask AdmitTask(string json)
    {
        try
        {
            if (Encoding.UTF8.GetByteCount(json) > 2 * 1024 * 1024) throw new SectionDefinitionException();
            using var document = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 32 });
            CheckUniqueProperties(document.RootElement);
            var root = JsonNode.Parse(document.RootElement.GetRawText()) as JsonObject ?? throw new SectionDefinitionException();
            RemoveNulls(root);
            Shape(root, ["id", "number", "context", "sections", "scoring"]);
            var id = Text(root["id"]);
            if (!CorpusLoader.IsId(id) || Integer(root["number"]) < 1) throw new SectionDefinitionException();
            if (root.ContainsKey("context")) Text(root["context"]);
            var sections = Array(root["sections"]);
            var leaves = new List<Leaf>();
            for (var i = 0; i < sections.Count; i++)
            {
                if (sections[i] is JsonValue paragraph && paragraph.TryGetValue<string>(out _)) continue;
                var section = Object(sections[i]);
                if (Text(section["type"]) == "multipart") Multipart(section, i, leaves);
                else AddLeaf(section, i, null, null, null, leaves);
            }
            if (leaves.Count is 0 or > 4096) throw new SectionDefinitionException();
            var scoring = Object(root["scoring"]);
            Shape(scoring, ["maximum", "thresholds", "checks"]);
            var maximum = Amount(scoring["maximum"], positive: true);
            var thresholds = new List<Threshold>();
            foreach (var item in Array(scoring["thresholds"]))
            {
                var row = Object(item); Shape(row, ["at", "points"]);
                var at = Amount(row["at"]); var points = Amount(row["points"]);
                if (at > Unit || points > maximum || thresholds.Count > 0 &&
                    (at <= thresholds[^1].At || points < thresholds[^1].Points)) throw new SectionDefinitionException();
                thresholds.Add(new(at, points));
            }
            if (thresholds.Count == 0 || thresholds[^1].Points != maximum) throw new SectionDefinitionException();
            var checks = new List<Check>();
            var seen = new HashSet<AnswerPath>();
            foreach (var item in Array(scoring["checks"]))
            {
                var row = Object(item); Shape(row, ["path", "maximum", "awards", "otherwise"]);
                var path = Path(row["path"]);
                var leaf = leaves.SingleOrDefault(l => l.Path == path) ?? throw new SectionDefinitionException();
                if (!seen.Add(path)) throw new SectionDefinitionException();
                var checkMaximum = Amount(row["maximum"], positive: true);
                var awards = new List<Award>();
                foreach (var value in Array(row["awards"]))
                {
                    var award = Object(value); Shape(award, ["when", "credit", "explanation"]);
                    var credit = Amount(award["credit"]);
                    if (credit > checkMaximum) throw new SectionDefinitionException();
                    JsonNode? predicate = null;
                    string? explanation = null;
                    if (award["when"] is JsonValue matched && matched.TryGetValue<string>(out var name) && name == "matched")
                    {
                        if (credit != checkMaximum || awards.Any(a => a.Value is null) || award.ContainsKey("explanation"))
                            throw new SectionDefinitionException();
                    }
                    else
                    {
                        var condition = Object(award["when"]); Shape(condition, ["value"]);
                        predicate = condition["value"] ?? throw new SectionDefinitionException();
                        ValidateValue(leaf, predicate);
                        if (credit >= checkMaximum || ExpectedMatches(leaf, predicate) ||
                             awards.Any(a => a.Value is not null && SameAnswer(leaf, a.Value, predicate))) throw new SectionDefinitionException();
                        explanation = Text(award["explanation"]);
                    }
                    awards.Add(new(predicate?.DeepClone(), credit, explanation));
                }
                if (awards.Count(a => a.Value is null) != 1) throw new SectionDefinitionException();
                checks.Add(new(leaf, checkMaximum, awards, Text(row["otherwise"])));
            }
            if (checks.Count != leaves.Count) throw new SectionDefinitionException();
            var canonical = Canonical(root);
            var revision = Convert.ToHexStringLower(SHA256.HashData(canonical));
            var presentation = (JsonObject)root.DeepClone();
            Project(presentation);
            return new(id, presentation, revision, leaves.AsReadOnly(), checks.AsReadOnly(), maximum, thresholds.AsReadOnly());
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException or FormatException or OverflowException or ArgumentException)
        {
            throw new SectionDefinitionException();
        }
    }

    public static SectionVariantResult Evaluate(IReadOnlyList<AssessedSectionTask> tasks, IReadOnlyList<SectionTaskWork> work)
    {
        if (tasks.Count is 0 or > 4096 || tasks.Select(t => t.Id).Distinct(StringComparer.Ordinal).Count() != tasks.Count)
            throw new SectionDefinitionException();
        if (work.Sum(w => (long)w.Values.Count) > 4096) throw new SectionWorkException();
        var snapshots = new Dictionary<string, Dictionary<AnswerPath, JsonNode>>(StringComparer.Ordinal);
        foreach (var taskWork in work)
        {
            var task = tasks.SingleOrDefault(t => t.Id == taskWork.TaskId);
            if (task is null || snapshots.ContainsKey(taskWork.TaskId)) throw new SectionWorkException();
            var values = new Dictionary<AnswerPath, JsonNode>();
            foreach (var answer in taskWork.Values)
            {
                var leaf = task.Leaves.SingleOrDefault(l => l.Path == answer.Path);
                if (leaf is null || answer.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
                    throw new SectionWorkException();
                JsonNode value;
                try
                {
                    value = JsonNode.Parse(answer.Value.GetRawText(), documentOptions: new JsonDocumentOptions { MaxDepth = 32 })!;
                    ValidateValue(leaf, value);
                }
                catch (Exception e) when (e is SectionDefinitionException or JsonException or InvalidOperationException)
                { throw new SectionWorkException(); }
                if (!values.TryAdd(answer.Path, value)) throw new SectionWorkException();
            }
            snapshots.Add(taskWork.TaskId, values);
        }
        var results = new List<SectionTaskResult>();
        BigInteger total = 0, maximum = 0;
        foreach (var task in tasks)
        {
            var values = snapshots.GetValueOrDefault(task.Id) ?? [];
            var matches = task.Leaves.ToDictionary(l => l.Path, l => Compare(l, values.GetValueOrDefault(l.Path), l.Expected));
            var checks = new List<SectionCheckResult>();
            var deductions = new List<SectionDeduction>();
            BigInteger credit = 0, creditMaximum = 0;
            foreach (var check in task.Checks)
            {
                var leaf = check.Leaf;
                var value = values.GetValueOrDefault(leaf.Path);
                var match = matches[leaf.Path];
                var blocked = leaf.Guard is { } guard && !matches[guard].Matched;
                if (!blocked && leaf.Guard is { } selector)
                {
                    var key = Text(values[selector]);
                    match = Compare(leaf, value, leaf.Cases![key]);
                }
                var diagnostics = new List<AssessmentDiagnostic>();
                BigInteger earned = 0;
                if (blocked) diagnostics.Add(new("dependency", "Сначала нужно выбрать допустимое слово"));
                else if (!match.Present) diagnostics.Add(new("missing", "Ответ не дан"));
                else
                {
                    var award = check.Awards.SingleOrDefault(a => a.Value is null ? match.Matched : SameAnswer(leaf, a.Value, value));
                    if (award is null) diagnostics.Add(new("mismatch", check.Otherwise));
                    else
                    {
                        earned = award.Credit;
                        if (award.Explanation is { } explanation) diagnostics.Add(new("partial", explanation));
                    }
                }
                if (match.Duplicates)
                {
                    var diagnostic = new AssessmentDiagnostic("duplicate", "Повторяющиеся слова в ответе: снято 0,1 балла за задание.");
                    diagnostics.Add(diagnostic);
                    deductions.Add(new(leaf.Path, "0.1", diagnostic));
                }
                credit += earned; creditMaximum += check.Maximum;
                checks.Add(new(leaf.Path, blocked ? "blocked" : match.Present ? "present" : "missing",
                    Format(earned), Format(check.Maximum), diagnostics.AsReadOnly(), Status(earned, check.Maximum, diagnostics.Count > 0)));
            }
            BigInteger baseAward = 0;
            foreach (var threshold in task.Thresholds)
                if (credit * Unit >= creditMaximum * threshold.At) baseAward = threshold.Points;
            var final = BigInteger.Max(0, baseAward - deductions.Count * (Unit / 10));
            results.Add(new(task.Id, checks.AsReadOnly(), Format(baseAward), deductions.AsReadOnly(), Format(final),
                Format(task.Maximum), Status(final, task.Maximum, checks.Any(c => c.Diagnostics.Count > 0))));
            total += final; maximum += task.Maximum;
        }
        var mark = total * 100 >= maximum * 95 ? 5 : total * 100 >= maximum * 80 ? 4 :
            total * 100 >= maximum * 65 ? 3 : total * 100 >= maximum * 50 ? 2 : 1;
        return new(results.AsReadOnly(), Format(total), Format(maximum), mark);
    }

    static void AddLeaf(JsonObject section, int index, string? part, AnswerPath? guard,
        IReadOnlyDictionary<string, JsonNode>? cases, List<Leaf> leaves)
    {
        var kind = Text(section["type"]);
        Shape(section, kind switch {
            "string" or "word" or "string-collection" or "text-input" => ["type", "key", "label", "prefix", "validation"],
            "selection" => ["type", "key", "label", "prefix", "options", "validation"],
            "ru-word" => ["type", "key", "label", "text", "parts", "validation"],
            _ => throw new SectionDefinitionException()
        });
        if (part is null && section.ContainsKey("key")) throw new SectionDefinitionException();
        foreach (var field in new[] { "label", "prefix" }) if (section.ContainsKey(field)) Text(section[field]);
        string[] options = [];
        string? text = null;
        JsonNode? expected = section["validation"];
        if (kind == "selection")
        {
            var dictionary = Object(section["options"]);
            if (dictionary.Count == 0) throw new SectionDefinitionException();
            foreach (var entry in dictionary) { if (!CorpusLoader.IsId(entry.Key)) throw new SectionDefinitionException(); Text(entry.Value); }
            options = dictionary.Select(p => p.Key).ToArray();
            if (expected is not null) { var validation = Object(expected); Shape(validation, ["value"]); expected = validation["value"]; }
        }
        if (kind == "text-input" && expected is not null)
        { var validation = Object(expected); Shape(validation, ["value"]); expected = validation["value"]; }
        if (kind == "ru-word")
        {
            if (section.ContainsKey("parts"))
            {
                if (section.ContainsKey("text") || expected is not null || cases is not null) throw new SectionDefinitionException();
                var parts = Array(section["parts"]);
                if (parts.Count == 0) throw new SectionDefinitionException();
                foreach (var entry in parts)
                {
                    var piece = Object(entry); Shape(piece, ["type", "length"]);
                    if (Text(piece["type"]) is not ("prefix" or "root" or "suffix" or "ending") ||
                        piece.ContainsKey("length") && Integer(piece["length"]) <= 0) throw new SectionDefinitionException();
                }
                return;
            }
            text = Text(section["text"]);
            if (expected is null) return;
            var validation = Object(expected); Shape(validation, ["accent"]); expected = validation["accent"];
        }
        if (expected is null && cases is null) throw new SectionDefinitionException();
        var leaf = new Leaf(new(index, part, kind == "ru-word" ? "accent" : "value"), kind, expected?.DeepClone(), options, text, guard, cases);
        if (cases is not null) foreach (var value in cases.Values) ValidateExpected(leaf, value);
        else ValidateExpected(leaf, expected!);
        leaves.Add(leaf);
    }

    static void Multipart(JsonObject section, int index, List<Leaf> leaves)
    {
        Shape(section, ["type", "parts", "validation"]);
        var parts = Array(section["parts"]).Select(Object).ToArray();
        var byKey = new Dictionary<string, JsonObject>(StringComparer.Ordinal);
        foreach (var part in parts)
            if (!byKey.TryAdd(Text(part["key"]), part) || !CorpusLoader.IsId(Text(part["key"]))) throw new SectionDefinitionException();
        if (!byKey.TryGetValue("word", out var selector) || Text(selector["type"]) is not ("word" or "string")) throw new SectionDefinitionException();
        var allowed = Strings(selector["validation"]);
        var branches = new Dictionary<string, JsonObject>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in Array(section["validation"]))
        {
            var row = Object(item); Shape(row, ["when", "then"]);
            var when = Object(row["when"]); Shape(when, ["word"]);
            var word = Text(when["word"]);
            var then = Object(row["then"]);
            if (!allowed.Contains(word, StringComparer.OrdinalIgnoreCase) || !branches.TryAdd(word, then) ||
                then.Count != parts.Length - 1 || then.Any(p => p.Key == "word" || !byKey.ContainsKey(p.Key))) throw new SectionDefinitionException();
        }
        if (branches.Count != allowed.Length || parts.Length < 2) throw new SectionDefinitionException();
        foreach (var part in parts)
        {
            var key = Text(part["key"]);
            if (key == "word") AddLeaf(part, index, key, null, null, leaves);
            else
            {
                if (part.ContainsKey("validation") || Text(part["type"]) != "selection") throw new SectionDefinitionException();
                var cases = branches.ToDictionary(p => p.Key, p => p.Value[key] ?? throw new SectionDefinitionException(), StringComparer.OrdinalIgnoreCase);
                AddLeaf(part, index, key, new(index, "word", "value"), cases, leaves);
            }
        }
    }

    static void ValidateExpected(Leaf leaf, JsonNode expected)
    {
        if (leaf.Kind is "string" or "word" or "text-input" or "string-collection")
        {
            var strings = Strings(expected);
            if (leaf.Kind == "string-collection")
            {
                var normalized = strings.Select(Normalize).ToArray();
                if (normalized.Any(s => s.All(c => c == '.' || char.IsWhiteSpace(c)) || s.Contains(',') || s.Contains(';')) ||
                    normalized.Distinct(StringComparer.OrdinalIgnoreCase).Count() != normalized.Length) throw new SectionDefinitionException();
            }
        }
        else ValidateValue(leaf, expected);
        if (leaf.Kind == "selection" && expected is JsonArray keys && keys.Count == 0) throw new SectionDefinitionException();
    }

    static void ValidateValue(Leaf leaf, JsonNode? value)
    {
        if (leaf.Kind == "ru-word")
        {
            var position = Integer(value);
            var letters = StringInfo.GetTextElementEnumerator(leaf.Text!);
            var elements = new List<string>();
            while (letters.MoveNext()) elements.Add(letters.GetTextElement());
            if (position < 1 || position > elements.Count || !Vowels.Contains(elements[position - 1].Normalize(NormalizationForm.FormC)[0]))
                throw new SectionDefinitionException();
        }
        else if (leaf.Kind == "selection")
        {
            var multiple = leaf.Expected is JsonArray || leaf.Cases?.Values.FirstOrDefault() is JsonArray;
            if (multiple)
            {
                var keys = Array(value).Select(Text).ToArray();
                if (keys.Distinct(StringComparer.Ordinal).Count() != keys.Length || keys.Any(k => !leaf.Options.Contains(k, StringComparer.Ordinal)))
                    throw new SectionDefinitionException();
            }
            else if (!leaf.Options.Contains(Text(value), StringComparer.Ordinal)) throw new SectionDefinitionException();
        }
        else if (value is not JsonValue scalar || !scalar.TryGetValue<string>(out var text) || Encoding.UTF8.GetByteCount(text) > 4096)
            throw new SectionDefinitionException();
    }

    static Match Compare(Leaf leaf, JsonNode? value, JsonNode? expected)
    {
        if (value is null) return new(false, false, false);
        if (leaf.Kind == "string-collection")
        {
            var collection = ParseCollection(TextAllowEmpty(value));
            var wanted = expected is null ? [] : Strings(expected).Select(Normalize).ToArray();
            return new(collection.Items.Count > 0, expected is not null && collection.Items.SetEquals(wanted), collection.Duplicates);
        }
        var present = value is JsonArray array ? array.Count > 0 : leaf.Kind == "ru-word" || !string.IsNullOrWhiteSpace(TextAllowEmpty(value));
        var matches = expected is not null && (leaf.Kind is "string" or "word" or "text-input"
            ? Strings(expected).Contains(TextAllowEmpty(value), StringComparer.OrdinalIgnoreCase) : Same(value, expected));
        return new(present, matches, false);
    }

    static bool ExpectedMatches(Leaf leaf, JsonNode value) => leaf.Cases is null ? Compare(leaf, value, leaf.Expected).Matched :
        leaf.Cases.Values.Any(expected => Compare(leaf, value, expected).Matched);

    static (HashSet<string> Items, bool Duplicates) ParseCollection(string text)
    {
        var items = new HashSet<string>(StringComparer.OrdinalIgnoreCase); var duplicates = false;
        foreach (var segment in text.Split([',', ';']))
        {
            var normalized = Normalize(segment);
            if (normalized.Length == 0 || normalized.All(c => c == '.' || char.IsWhiteSpace(c))) continue;
            if (!items.Add(normalized)) duplicates = true;
        }
        return (items, duplicates);
    }
    static string Normalize(string value) => Spaces.Replace(value.Trim(), " ");
    static bool SameAnswer(Leaf leaf, JsonNode? left, JsonNode? right) =>
        leaf.Kind is "string" or "word" or "text-input" or "string-collection"
            ? string.Equals(Text(left), Text(right), StringComparison.OrdinalIgnoreCase) : Same(left, right);
    static string Status(BigInteger earned, BigInteger maximum, bool diagnostics) => earned == maximum ? diagnostics ? "attention" : "correct" :
        earned * 2 >= maximum ? "partial" : "incorrect";
    static bool Same(JsonNode? left, JsonNode? right) => left is JsonArray a && right is JsonArray b
        ? a.Count == b.Count && a.Select(Text).ToHashSet(StringComparer.Ordinal).SetEquals(b.Select(Text)) : JsonNode.DeepEquals(left, right);
    static BigInteger Amount(JsonNode? value, bool positive = false)
    {
        var text = Text(value);
        if (text.Length > 14 || !Quantity.IsMatch(text)) throw new SectionDefinitionException();
        var parts = text.Split('.');
        var amount = BigInteger.Parse(parts[0], CultureInfo.InvariantCulture) * Unit +
            (parts.Length == 2 ? BigInteger.Parse(parts[1].PadRight(6, '0'), CultureInfo.InvariantCulture) : 0);
        if (amount > 1_000_000 * Unit || positive && amount == 0) throw new SectionDefinitionException();
        return amount;
    }
    static string Format(BigInteger amount)
    {
        var whole = BigInteger.DivRem(amount, Unit, out var fraction);
        return whole.ToString(CultureInfo.InvariantCulture) + (fraction == 0 ? "" : "." + fraction.ToString("D6", CultureInfo.InvariantCulture).TrimEnd('0'));
    }
    static AnswerPath Path(JsonNode? value)
    {
        var path = Array(value);
        if (path.Count is not (2 or 3)) throw new SectionDefinitionException();
        return new(Integer(path[0]), path.Count == 3 ? Text(path[1]) : null, Text(path[^1]));
    }
    static JsonObject Object(JsonNode? node) => node as JsonObject ?? throw new SectionDefinitionException();
    static JsonArray Array(JsonNode? node) => node as JsonArray ?? throw new SectionDefinitionException();
    static string TextAllowEmpty(JsonNode? node) => node is JsonValue value && value.TryGetValue<string>(out var text) ? text : throw new SectionDefinitionException();
    static string Text(JsonNode? node) => !string.IsNullOrWhiteSpace(TextAllowEmpty(node)) ? TextAllowEmpty(node) : throw new SectionDefinitionException();
    static int Integer(JsonNode? node) => node is JsonValue value && value.TryGetValue<int>(out var number) ? number : throw new SectionDefinitionException();
    static string[] Strings(JsonNode? node)
    {
        var strings = Array(node).Select(Text).ToArray();
        if (strings.Length == 0 || strings.Distinct(StringComparer.Ordinal).Count() != strings.Length) throw new SectionDefinitionException();
        return strings;
    }
    static void Shape(JsonObject value, string[] keys)
    { if (value.Any(p => !keys.Contains(p.Key, StringComparer.Ordinal))) throw new SectionDefinitionException(); }
    static void RemoveNulls(JsonNode? node)
    {
        if (node is JsonObject obj)
            foreach (var key in obj.Select(p => p.Key).ToArray())
                if (obj[key] is null) obj.Remove(key); else RemoveNulls(obj[key]);
        else if (node is JsonArray array) foreach (var item in array) RemoveNulls(item);
    }
    public static void CheckUniqueProperties(JsonElement node)
    {
        if (node.ValueKind == JsonValueKind.Object)
        {
            var keys = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in node.EnumerateObject())
            { if (!keys.Add(property.Name)) throw new SectionDefinitionException(); CheckUniqueProperties(property.Value); }
        }
        else if (node.ValueKind == JsonValueKind.Array) foreach (var item in node.EnumerateArray()) CheckUniqueProperties(item);
    }
    static void Project(JsonObject task)
    {
        task.Remove("scoring");
        foreach (var section in Array(task["sections"]).OfType<JsonObject>()) ProjectSection(section);
    }
    static void ProjectSection(JsonObject section)
    {
        if (Text(section["type"]) == "selection")
        {
            var expected = section["validation"]?["value"];
            section["count"] = expected is JsonArray array ? array.Count : 1;
        }
        section.Remove("validation");
        if (Text(section["type"]) == "multipart")
            foreach (var part in Array(section["parts"])) ProjectSection(Object(part));
    }
    internal static byte[] Canonical(JsonNode node)
    {
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream)) WriteCanonical(writer, node);
        return stream.ToArray();
    }
    static void WriteCanonical(Utf8JsonWriter writer, JsonNode? node)
    {
        if (node is JsonObject obj)
        {
            writer.WriteStartObject();
            foreach (var property in obj.OrderBy(p => p.Key, StringComparer.Ordinal))
            { writer.WritePropertyName(property.Key); WriteCanonical(writer, property.Value); }
            writer.WriteEndObject();
        }
        else if (node is JsonArray array)
        { writer.WriteStartArray(); foreach (var item in array) WriteCanonical(writer, item); writer.WriteEndArray(); }
        else if (node is null) writer.WriteNullValue();
        else node.WriteTo(writer);
    }
}
