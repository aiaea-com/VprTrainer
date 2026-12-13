using System.Text.Json;
using System.Text.Json.Nodes;
using VprTrainer.Data;

namespace VprTrainer.Api;

public static class EvaluationEndpoint
{
    public const int MaximumBodyBytes = 256 * 1024;

    public static async Task<IResult> Evaluate(string testId, HttpContext context, CorpusState state)
    {
        if (!CorpusLoader.IsId(testId) || context.Request.QueryString.HasValue)
            return Problem(400, "Invalid evaluation request");
        var snapshot = state.Snapshot;
        if (snapshot is null) return Problem(503, "Corpus unavailable");
        if (!snapshot.Assessments.TryGetValue(testId, out var variant))
            return Problem(404, "Test not found");
        if (context.Request.ContentLength > MaximumBodyBytes)
            return Problem(413, "Request body too large");
        if (!System.Net.Http.Headers.MediaTypeHeaderValue.TryParse(context.Request.ContentType, out var media) ||
            !string.Equals(media.MediaType, "application/json", StringComparison.OrdinalIgnoreCase) ||
            media.CharSet is { } charset && !string.Equals(charset.Trim('"'), "utf-8", StringComparison.OrdinalIgnoreCase))
            return Problem(415, "JSON request required");
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
        budget.CancelAfter(TimeSpan.FromSeconds(20));
        try
        {
            using var body = new MemoryStream();
            var buffer = new byte[8192];
            while (true)
            {
                var read = await context.Request.Body.ReadAsync(buffer, budget.Token);
                if (read == 0) break;
                if (body.Length + read > MaximumBodyBytes) return Problem(413, "Request body too large");
                body.Write(buffer, 0, read);
            }
            using var document = JsonDocument.Parse(body.ToArray(), new JsonDocumentOptions { MaxDepth = 32 });
            var request = document.RootElement;
            try { SectionAssessment.CheckUniqueProperties(request); }
            catch (SectionDefinitionException) { throw new SectionWorkException(); }
            Shape(request, "schemaVersion", "definitionRevision", "requestId", "answers");
            if (request.GetProperty("schemaVersion").GetInt32() != 2) throw new SectionWorkException();
            var revision = request.GetProperty("definitionRevision").GetString();
            if (revision is null || revision.Length != 64 || revision.Any(c => !char.IsAsciiHexDigitLower(c)))
                throw new SectionWorkException();
            var requestId = request.GetProperty("requestId").GetString();
            if (requestId is null || requestId.Length is 0 or > 64 || requestId.Any(c => c > 127 || char.IsControl(c)))
                throw new SectionWorkException();
            var answers = new List<SectionTaskWork>();
            var count = 0;
            foreach (var task in request.GetProperty("answers").EnumerateArray())
            {
                budget.Token.ThrowIfCancellationRequested();
                Shape(task, "taskId", "values");
                var taskId = task.GetProperty("taskId").GetString();
                if (!CorpusLoader.IsId(taskId)) throw new SectionWorkException();
                var values = new List<SectionAnswer>();
                foreach (var answer in task.GetProperty("values").EnumerateArray())
                {
                    if (++count > 4096) throw new SectionWorkException();
                    Shape(answer, "path", "value");
                    var path = answer.GetProperty("path").EnumerateArray().ToArray();
                    if (path.Length is not (2 or 3)) throw new SectionWorkException();
                    var section = path[0].GetInt32();
                    var part = path.Length == 3 ? path[1].GetString() : null;
                    var aspect = path[^1].GetString();
                    if (section < 0 || path.Length == 3 && !CorpusLoader.IsId(part) || aspect is not ("value" or "accent"))
                        throw new SectionWorkException();
                    values.Add(new(new(section, part, aspect), answer.GetProperty("value").Clone()));
                }
                answers.Add(new(taskId!, values));
            }
            // No score or answer disclosure against a different rule revision.
            if (revision != variant.DefinitionRevision)
                return Results.Problem(statusCode: 409, title: "Definition changed",
                    extensions: new Dictionary<string, object?> { ["code"] = "definition-changed" });
            var result = variant.Evaluate(answers);
            budget.Token.ThrowIfCancellationRequested();
            var response = new JsonObject {
                ["schemaVersion"] = 2, ["testId"] = testId, ["definitionRevision"] = revision,
                ["requestId"] = requestId, ["earned"] = result.Earned, ["maximum"] = result.Maximum, ["mark"] = result.Mark,
                ["tasks"] = new JsonArray(result.Tasks.Select(TaskResult).ToArray())
            };
            var bytes = JsonSerializer.SerializeToUtf8Bytes(response, CorpusLoader.Json);
            if (bytes.Length > 2 * 1024 * 1024) return Problem(500, "Assessment unavailable");
            return Results.Bytes(bytes, "application/json; charset=utf-8");
        }
        catch (SectionDefinitionException)
        { return Problem(500, "Assessment unavailable"); }
        catch (Exception error) when (error is JsonException or SectionWorkException or
            InvalidOperationException or KeyNotFoundException or FormatException or OverflowException)
        { return Problem(400, "Invalid evaluation request"); }
        catch (BadHttpRequestException error) when (error.StatusCode == 413)
        { return Problem(413, "Request body too large"); }
        catch (OperationCanceledException) when (!context.RequestAborted.IsCancellationRequested)
        { return Problem(503, "Assessment timed out"); }
    }

    static IResult Problem(int status, string title) => Results.Problem(statusCode: status, title: title);
    static void Shape(JsonElement value, params string[] fields)
    {
        if (value.ValueKind != JsonValueKind.Object ||
            !value.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal)
                .SequenceEqual(fields.Order(StringComparer.Ordinal))) throw new SectionWorkException();
    }
    static JsonNode TaskResult(SectionTaskResult task) => new JsonObject {
        ["id"] = task.Id, ["baseAward"] = task.BaseAward, ["earned"] = task.Earned,
        ["maximum"] = task.Maximum, ["status"] = task.Status,
        ["checks"] = new JsonArray(task.Checks.Select(check => (JsonNode)new JsonObject {
            ["path"] = check.Path.ToJson(), ["inputState"] = check.InputState, ["earned"] = check.Earned,
            ["maximum"] = check.Maximum, ["status"] = check.Status,
            ["diagnostics"] = JsonSerializer.SerializeToNode(check.Diagnostics, CorpusLoader.Json)
        }).ToArray()),
        ["deductions"] = new JsonArray(task.Deductions.Select(deduction => (JsonNode)new JsonObject {
            ["path"] = deduction.Path.ToJson(), ["amount"] = deduction.Amount,
            ["diagnostic"] = JsonSerializer.SerializeToNode(deduction.Diagnostic, CorpusLoader.Json)
        }).ToArray())
    };
}
