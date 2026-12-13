using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace VprTrainer.Data;

/// <summary>One atomically admitted private definition and its answer-free public bytes.</summary>
public sealed class SectionVariant
{
    readonly byte[] presentation;
    readonly IReadOnlyList<AssessedSectionTask> tasks;
    public string Id { get; }
    public string DefinitionRevision { get; }

    public SectionVariant(JsonObject metadata, IReadOnlyList<AssessedSectionTask> tasks)
    {
        Id = metadata["test"]?["id"]?.GetValue<string>() ?? throw new SectionDefinitionException();
        if (!CorpusLoader.IsId(Id) || tasks.Count is 0 or > 256 ||
            tasks.Select(t => t.Id).Distinct(StringComparer.Ordinal).Count() != tasks.Count)
            throw new SectionDefinitionException();
        var contexts = metadata["contexts"]?.AsArray().Select(c => c!["id"]!.GetValue<string>())
            .ToHashSet(StringComparer.Ordinal) ?? throw new SectionDefinitionException();
        var numbers = new HashSet<int>();
        foreach (var task in tasks)
        {
            var item = task.Presentation();
            if (!numbers.Add(item["number"]!.GetValue<int>()) ||
                item["context"] is { } context && !contexts.Contains(context.GetValue<string>()))
                throw new SectionDefinitionException();
        }
        this.tasks = tasks.ToArray();
        var identity = new JsonObject {
            ["metadata"] = metadata.DeepClone(),
            ["tasks"] = new JsonArray(tasks.Select(t => (JsonNode)new JsonObject {
                ["id"] = t.Id, ["revision"] = t.DefinitionRevision
            }).ToArray())
        };
        DefinitionRevision = Convert.ToHexStringLower(SHA256.HashData(SectionAssessment.Canonical(identity)));
        var projection = (JsonObject)metadata.DeepClone();
        projection["schemaVersion"] = 2;
        projection["definitionRevision"] = DefinitionRevision;
        projection["assessment"] = new JsonObject { ["durationSeconds"] = 2700 };
        projection["tasks"] = new JsonArray(tasks.Select(t => (JsonNode)t.Presentation()).ToArray());
        presentation = JsonSerializer.SerializeToUtf8Bytes(projection, CorpusLoader.Json);
        if (presentation.Length > 2 * 1024 * 1024) throw new SectionDefinitionException();
    }

    public byte[] Presentation() => (byte[])presentation.Clone();
    public SectionVariantResult Evaluate(IReadOnlyList<SectionTaskWork> answers) => SectionAssessment.Evaluate(tasks, answers);
}
