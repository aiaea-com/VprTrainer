using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace VprTrainer.Data;

public sealed class CorpusLoader
{
    public IReadOnlyDictionary<string, SectionVariant> Assessments { get; private set; } =
        new Dictionary<string, SectionVariant>(StringComparer.Ordinal);
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public static bool IsId(string? value) => value is not null && Regex.IsMatch(value, "\\A[a-z0-9][a-z0-9-]{0,63}\\z", RegexOptions.CultureInvariant);
    public static readonly string[] Kinds = ["word-selection", "word-stress", "free-text", "outline", "morpheme-analysis", "noun-analysis", "adjective-pairs", "sections"];
    public static readonly string[] Capabilities = ["large-screen", "keyboard", "mouse", "word-drag"];
    static string Required(Dictionary<string, string?> row, string field, int max = 65536)
    {
        var value = row[field] ?? throw new CorpusException("Required null");
        if (TsvPlus.Utf8.GetByteCount(value) > max) throw new CorpusException("Field too large");
        return value;
    }
    static string Id(Dictionary<string, string?> row, string field)
    {
        string value = Required(row, field, 64);
        return IsId(value) ? value : throw new CorpusException("Invalid public ID");
    }
    static int Positive(string value) => int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out int n) && n > 0 ? n : throw new CorpusException("Invalid positive integer");
    static bool Boolean(string value) => value switch { "true" => true, "false" => false, _ => throw new CorpusException("Invalid boolean") };
    static JsonElement Decode(string value)
    {
        using var doc = JsonDocument.Parse(value, new JsonDocumentOptions { MaxDepth = 32 });
        return doc.RootElement.Clone();
    }
    static string[] Strings(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Array) throw new CorpusException("Expected string array");
        var result = value.EnumerateArray().Select(x => x.GetString() ?? throw new CorpusException("Null string")).ToArray();
        if (result.Length == 0 || result.Distinct(StringComparer.Ordinal).Count() != result.Length) throw new CorpusException("Empty/duplicate array");
        return result;
    }
    public async Task<IReadOnlyDictionary<string, byte[]>> Load(string root, CorpusDb db, CancellationToken cancellation = default)
    {
        TsvPlus.NoLink(root);
        string[] tables = ["tests", "categories", "question-types", "contexts", "text-sources", "questions"];
        foreach (string entry in Directory.EnumerateFileSystemEntries(root))
        {
            TsvPlus.NoLink(entry);
            string name = Path.GetFileName(entry);
            // Authoring/reference material is never part of the admitted runtime corpus.
            if (Directory.Exists(entry) && name is "refs" or "samples") continue;
            if (Directory.Exists(entry) ? !tables.Contains(name) : name != "README.md" && !tables.Any(t => name == t + ".tsv"))
                throw new CorpusException("Unknown resource entry");
        }
        IReadOnlyList<Dictionary<string, string?>> Read(string name, string cols, string keys) => TsvPlus.ReadTable(root, name, cols.Split(','), keys.Split(','));
        var tests = Read("tests", "Id,Title,EducationSystem,Grade,Subject,Language", "Id").Select(r => new TestEntity(Id(r,"Id"),Required(r,"Title"),Required(r,"EducationSystem"),Positive(Required(r,"Grade")),Required(r,"Subject"),Required(r,"Language"))).ToArray();
        var categories = Read("categories", "Id,Name,Operation", "Id").Select(r => new CategoryEntity(Id(r,"Id"),Required(r,"Name"),Required(r,"Operation"))).ToArray();
        var types = Read("question-types", "Id,Name,InteractionKind,RequiredCapabilitiesJson", "Id").Select(r => new QuestionTypeEntity(Id(r,"Id"),Required(r,"Name"),Required(r,"InteractionKind"),Required(r,"RequiredCapabilitiesJson",16384))).ToArray();
        var contexts = Read("contexts", "TestId,Id,Title,BodyMarkdown", "TestId,Id").Select(r => new ContextEntity(Id(r,"TestId"),Id(r,"Id"),r["Title"],Required(r,"BodyMarkdown"))).ToArray();
        var sources = Read("text-sources", "TestId,Id,OwnerKind,OwnerId,SentenceNumber,Text", "TestId,Id").Select(r => new TextSourceEntity(Id(r,"TestId"),Id(r,"Id"),Required(r,"OwnerKind"),Id(r,"OwnerId"),r["SentenceNumber"] is string number ? Positive(number) : null,Required(r,"Text"))).ToArray();
        var questions = Read("questions", "TestId,Id,Number,CategoryId,QuestionTypeId,PromptMarkdown,ShowContext,ContextId,ConfigJson", "TestId,Id").Select(r => new QuestionEntity(Id(r,"TestId"),Id(r,"Id"),Positive(Required(r,"Number")),Id(r,"CategoryId"),Id(r,"QuestionTypeId"),Required(r,"PromptMarkdown",16384),Boolean(Required(r,"ShowContext")),r["ContextId"],Required(r,"ConfigJson",16384))).ToArray();
        if (tests.Length == 0 || tests.Length > 256) throw new CorpusException("Invalid corpus size");
        var testIds = tests.Select(t => t.Id).ToHashSet(StringComparer.Ordinal);
        if (contexts.Any(c => !testIds.Contains(c.TestId)) || sources.Any(s => !testIds.Contains(s.TestId)) || questions.Any(q => !testIds.Contains(q.TestId))) throw new CorpusException("Unknown test reference");
        foreach (var type in types)
        {
            var caps = Strings(Decode(type.RequiredCapabilitiesJson));
            bool dragging = type.InteractionKind is "word-selection" or "morpheme-analysis" or "noun-analysis" or "adjective-pairs";
            if (!Kinds.Contains(type.InteractionKind) || caps.Any(c => !Capabilities.Contains(c)) ||
                new[] { "large-screen", "keyboard", "mouse" }.Any(c => !caps.Contains(c)) || dragging && !caps.Contains("word-drag"))
                throw new CorpusException("Unsupported type/capability");
        }
        var result = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        var assessments = new Dictionary<string, SectionVariant>(StringComparer.Ordinal);
        foreach (var test in tests)
        {
            var qs = questions.Where(q => q.TestId == test.Id).OrderBy(q => q.Number).ToArray();
            var cs = contexts.Where(c => c.TestId == test.Id).ToArray();
            var ss = sources.Where(s => s.TestId == test.Id).ToArray();
            if (qs.Length is 0 or > 256 || cs.Length > 64 || ss.Length > 4096 || qs.Select(q => q.Number).Distinct().Count() != qs.Length) throw new CorpusException("Invalid item cardinality");
            foreach (var source in ss)
            {
                if (source.OwnerKind == "question")
                {
                    if (!qs.Any(q => q.Id == source.OwnerId)) throw new CorpusException("Unknown source owner");
                }
                else if (source.OwnerKind == "context")
                {
                    var context = cs.SingleOrDefault(c => c.Id == source.OwnerId) ?? throw new CorpusException("Unknown source context");
                    if (!context.BodyMarkdown.Contains(source.Text, StringComparison.Ordinal)) throw new CorpusException("Source/article mismatch");
                }
                else throw new CorpusException("Unknown source owner kind");
            }
            if (ss.Where(s => s.SentenceNumber.HasValue).GroupBy(s => (s.OwnerKind,s.OwnerId,s.SentenceNumber)).Any(g => g.Count() > 1)) throw new CorpusException("Duplicate sentence number");
            foreach (var q in qs)
            {
                if (!categories.Any(c => c.Id == q.CategoryId)) throw new CorpusException("Unknown category");
                var type = types.SingleOrDefault(t => t.Id == q.QuestionTypeId) ?? throw new CorpusException("Unknown type");
                if (q.ShowContext ? !cs.Any(c => c.Id == q.ContextId) : q.ContextId is not null) throw new CorpusException("Invalid context binding");
                if (type.InteractionKind != "sections") ValidateConfig(type.InteractionKind, Decode(q.ConfigJson), q, ss);
            }
            if (qs.Any(q => types.Single(t => t.Id == q.QuestionTypeId).InteractionKind == "sections"))
            {
                if (qs.Any(q => types.Single(t => t.Id == q.QuestionTypeId).InteractionKind != "sections"))
                    throw new CorpusException("Mixed task schemas");
                var tasks = qs.Select(q => {
                    var task = SectionAssessment.AdmitTask(q.ConfigJson);
                    var projection = task.Presentation();
                    if (task.Id != q.Id || projection["number"]!.GetValue<int>() != q.Number ||
                        projection["context"]?.GetValue<string>() != q.ContextId)
                        throw new CorpusException("Task metadata mismatch");
                    return task;
                }).ToArray();
                var metadata = JsonSerializer.SerializeToNode(new {
                    test, categories = categories.Where(c => qs.Any(q => q.CategoryId == c.Id)),
                    contexts = cs.Select(c => new { c.Id, c.Title, c.BodyMarkdown }),
                    textSources = ss.Select(s => new { s.Id, s.OwnerKind, s.OwnerId, s.SentenceNumber, s.Text })
                }, Json)!.AsObject();
                var variant = new SectionVariant(metadata, tasks);
                assessments.Add(test.Id, variant);
                result.Add(test.Id, variant.Presentation());
                continue;
            }
            var item = new { schemaVersion = 1, test, categories = categories.Where(c => qs.Any(q => q.CategoryId == c.Id)),
                questionTypes = types.Where(t => qs.Any(q => q.QuestionTypeId == t.Id)).Select(t => new { t.Id,t.Name,t.InteractionKind, requiredCapabilities = Strings(Decode(t.RequiredCapabilitiesJson)) }),
                contexts = cs.Select(c => new { c.Id,c.Title,c.BodyMarkdown }),
                textSources = ss.Select(s => new { s.Id,s.OwnerKind,s.OwnerId,s.SentenceNumber,s.Text }),
                questions = qs.Select(q => new { q.Id,q.Number,q.CategoryId,q.QuestionTypeId,q.PromptMarkdown,q.ShowContext,q.ContextId, config = Decode(q.ConfigJson) }) };
            byte[] bytes = JsonSerializer.SerializeToUtf8Bytes(item, Json);
            if (bytes.Length > 2 * 1024 * 1024) throw new CorpusException("Complete item too large");
            result.Add(test.Id, bytes);
        }
        // Validate the entire corpus before any EF state or Ready snapshot is published.
        db.AddRange(tests); db.AddRange(categories); db.AddRange(types); db.AddRange(contexts); db.AddRange(sources); db.AddRange(questions);
        await db.SaveChangesAsync(cancellation);
        Assessments = assessments;
        return result;
    }

    static void ValidateConfig(string kind, JsonElement config, QuestionEntity q, TextSourceEntity[] sources)
    {
        string[] fields = kind switch {
            "word-selection" => ["sourceIds","selectionMode"], "word-stress" => ["words"],
            "free-text" => ["label","prefix"], "outline" => ["labels"],
            "morpheme-analysis" => ["sourceIds","targetDiagramMarkdown"],
            "noun-analysis" or "adjective-pairs" => ["sourceIds"], _ => throw new CorpusException("Unsupported kind") };
        if (config.ValueKind != JsonValueKind.Object || !config.EnumerateObject().Select(p => p.Name).Order().SequenceEqual(fields.Order())) throw new CorpusException("Unknown/missing configuration fields");
        if (config.TryGetProperty("sourceIds", out var ids))
            foreach (string id in Strings(ids))
            {
                var s = sources.SingleOrDefault(s => s.Id == id) ?? throw new CorpusException("Unknown allowed source");
                if (s.OwnerKind == "question" ? s.OwnerId != q.Id : !q.ShowContext || s.OwnerId != q.ContextId) throw new CorpusException("Foreign question source");
            }
        if (kind == "word-selection" && config.GetProperty("selectionMode").GetString() is not ("single" or "multiple")) throw new CorpusException("Invalid mode");
        if (kind == "free-text")
        {
            if (string.IsNullOrEmpty(config.GetProperty("label").GetString())) throw new CorpusException("Missing label");
            if (config.GetProperty("prefix").ValueKind is not (JsonValueKind.String or JsonValueKind.Null)) throw new CorpusException("Invalid prefix");
        }
        if (kind == "outline" && (config.GetProperty("labels").GetArrayLength() != 3 || config.GetProperty("labels").EnumerateArray().Any(x => string.IsNullOrEmpty(x.GetString())))) throw new CorpusException("Invalid outline");
        if (kind == "morpheme-analysis" && config.GetProperty("targetDiagramMarkdown").ValueKind is not (JsonValueKind.String or JsonValueKind.Null)) throw new CorpusException("Invalid diagram");
        if (kind == "word-stress")
        {
            var wordIds = new HashSet<string>(StringComparer.Ordinal);
            var words = config.GetProperty("words").EnumerateArray().ToArray();
            if (words.Length is 0 or > 256) throw new CorpusException("Invalid stress word count");
            foreach (var word in words)
                if (!word.EnumerateObject().Select(p => p.Name).Order().SequenceEqual(new[] {"id","text"}) || !IsId(word.GetProperty("id").GetString()) || !wordIds.Add(word.GetProperty("id").GetString()!) || !Regex.IsMatch(word.GetProperty("text").GetString() ?? "", "^[\\p{L}\\p{M}]+$") || !Regex.IsMatch(word.GetProperty("text").GetString()!, "[аеёиоуыэюя]",RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)) throw new CorpusException("Invalid stress word");
        }
    }
}
