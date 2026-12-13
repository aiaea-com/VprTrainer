using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using NUnit.Framework;

namespace VprTrainer.Tests;

public class EvaluationApiTests
{
    const string Task = """
        {"id":"task-1","number":1,"sections":[
          "Выполните задания.",
          {"type":"string-collection","validation":["хвост","лапы"]},
          {"type":"selection","options":{"yes":"Да","no":"Нет"},"validation":{"value":"yes"}},
          {"type":"ru-word","text":"вода","validation":{"accent":4}}
        ],"scoring":{"maximum":"1","thresholds":[{"at":"0.7","points":"0.5"},{"at":"0.9","points":"1"}],
        "checks":[
          {"path":[1,"value"],"maximum":"1","awards":[{"when":"matched","credit":"1"}],"otherwise":"Нужны оба слова."},
          {"path":[2,"value"],"maximum":"1","awards":[{"when":"matched","credit":"1"}],"otherwise":"Неверный выбор."},
          {"path":[3,"accent"],"maximum":"1","awards":[{"when":"matched","credit":"1"}],"otherwise":"Неверное ударение."}
        ]}}
        """;

    [Test]
    public async Task PublicProjectionAndFinishUseTheSamePrivateRevisionWithoutLeakingRules()
    {
        using var site = new Site();
        using var client = site.Host.CreateClient();
        var request = await Request(client);
        using var presentation = await client.GetAsync("/api/tests/fixture");
        var text = await presentation.Content.ReadAsStringAsync();
        Assert.That(text, Does.Not.Contain("\"validation\"").And.Not.Contain("\"scoring\"").And.Not.Contain("\"awards\""));
        Assert.That(JsonNode.Parse(text)!["tasks"]![0]!["sections"]![2]!["count"]!.GetValue<int>(), Is.EqualTo(1));
        using var response = await Post(client, request);
        Assert.That(response.StatusCode, Is.EqualTo(HttpStatusCode.OK));
        Assert.That(response.Headers.CacheControl?.NoStore, Is.True);
        Assert.That(response.Headers.ETag?.ToString(), Is.EqualTo('"' + new string('1', 40) + '"'));
        var result = JsonNode.Parse(await response.Content.ReadAsStringAsync())!;
        Assert.Multiple(() => {
            Assert.That(result["earned"]!.GetValue<string>(), Is.EqualTo("1"));
            Assert.That(result["mark"]!.GetValue<int>(), Is.EqualTo(5));
            Assert.That(result["requestId"]!.GetValue<string>(), Is.EqualTo("finish-1"));
            Assert.That(result["definitionRevision"]!.GetValue<string>(), Is.EqualTo(request["definitionRevision"]!.GetValue<string>()));
            Assert.That(result["tasks"]![0]!["checks"]![0]!["path"]!.ToJsonString(), Is.EqualTo("[1,\"value\"]"));
            Assert.That(result.ToJsonString(), Does.Not.Contain("\"validation\"").And.Not.Contain("\"options\""));
        });
    }

    [Test]
    public async Task MissingWorkIsGradedAndDuplicatePenaltyIsAppliedAfterThresholds()
    {
        using var site = new Site();
        using var client = site.Host.CreateClient();
        var request = await Request(client);
        request["answers"]![0]!["values"]![0]!["value"] = "хвост; лапы; хвост";
        using var duplicate = await Post(client, request);
        var result = JsonNode.Parse(await duplicate.Content.ReadAsStringAsync())!;
        Assert.That(result["earned"]!.GetValue<string>(), Is.EqualTo("0.9"));
        Assert.That(result["tasks"]![0]!["deductions"]!.AsArray(), Has.Count.EqualTo(1));
        request["answers"] = new JsonArray();
        using var missing = await Post(client, request);
        Assert.That(missing.StatusCode, Is.EqualTo(HttpStatusCode.OK));
        result = JsonNode.Parse(await missing.Content.ReadAsStringAsync())!;
        Assert.That(result["earned"]!.GetValue<string>(), Is.EqualTo("0"));
        Assert.That(result["maximum"]!.GetValue<string>(), Is.EqualTo("1"));
    }

    [TestCase("revision", 409)]
    [TestCase("unknown-task", 400)]
    [TestCase("unknown-path", 400)]
    [TestCase("duplicate-task", 400)]
    [TestCase("duplicate-path", 400)]
    [TestCase("unknown-key", 400)]
    [TestCase("consonant", 400)]
    [TestCase("wrong-value-type", 400)]
    [TestCase("extra", 400)]
    [TestCase("too-long", 400)]
    [TestCase("request-id", 400)]
    public async Task InvalidWorkNeverProducesAMark(string fault, int status)
    {
        using var site = new Site();
        using var client = site.Host.CreateClient();
        var request = await Request(client);
        var task = request["answers"]![0]!;
        switch (fault)
        {
            case "revision": request["definitionRevision"] = new string('0', 64); break;
            case "unknown-task": task["taskId"] = "absent"; break;
            case "unknown-path": task["values"]![0]!["path"]![0] = 99; break;
            case "duplicate-task": request["answers"]!.AsArray().Add(task.DeepClone()); break;
            case "duplicate-path": task["values"]!.AsArray().Add(task["values"]![0]!.DeepClone()); break;
            case "unknown-key": task["values"]![1]!["value"] = "absent"; break;
            case "consonant": task["values"]![2]!["value"] = 3; break;
            case "wrong-value-type": task["values"]![0]!["value"] = 1; break;
            case "extra": request["elapsedSeconds"] = 0; break;
            case "too-long": task["values"]![0]!["value"] = new string('я', 2049); break;
            case "request-id": request["requestId"] = "не-ascii"; break;
        }
        using var response = await Post(client, request);
        Assert.That((int)response.StatusCode, Is.EqualTo(status));
        var text = await response.Content.ReadAsStringAsync();
        Assert.That(text, Does.Not.Contain("\"mark\"").And.Not.Contain("\"earned\"").And.Not.Contain("Нужны оба слова"));
        Assert.That(response.Content.Headers.ContentType?.MediaType, Is.EqualTo("application/problem+json"));
        Assert.That(response.Headers.ETag?.ToString(), Is.EqualTo('"' + new string('1', 40) + '"'));
    }

    [TestCase(false)]
    [TestCase(true)]
    public async Task AggregateBodyLimitAppliesWithOrWithoutContentLength(bool unknownLength)
    {
        using var site = new Site();
        using var client = site.Host.CreateClient();
        await Request(client);
        var bytes = Encoding.UTF8.GetBytes(new string(' ', 256 * 1024 + 1));
        using HttpContent content = unknownLength ? new Chunked(bytes) : new ByteArrayContent(bytes);
        content.Headers.ContentType = new("application/json");
        using var response = await client.PostAsync("/api/tests/fixture/evaluate", content);
        Assert.That(response.StatusCode, Is.EqualTo(HttpStatusCode.RequestEntityTooLarge));
        Assert.That(await response.Content.ReadAsStringAsync(), Does.Not.Contain("\"mark\""));
    }

    [TestCase("{", "application/json", 400)]
    [TestCase("{}", "application/json", 400)]
    [TestCase("{\"schemaVersion\":2,\"schemaVersion\":2}", "application/json", 400)]
    [TestCase("{}", "text/plain", 415)]
    public async Task MalformedOrUnsupportedRequestsAreSanitized(string text, string type, int status)
    {
        using var site = new Site();
        using var client = site.Host.CreateClient();
        await Request(client);
        using var response = await client.PostAsync("/api/tests/fixture/evaluate", new StringContent(text, Encoding.UTF8, type));
        Assert.That((int)response.StatusCode, Is.EqualTo(status));
    }

    [Test]
    public async Task UnreadyUnknownAndInvalidTargetsNeverProduceAnAssessment()
    {
        using var site = new Site();
        using var client = site.Host.CreateClient();
        var request = await Request(client);
        foreach (var (path, code) in new[] {
            ("/api/tests/unknown/evaluate", 404), ("/api/tests/bad.id/evaluate", 400),
            ("/api/tests/fixture/evaluate?answer=yes", 400)
        })
        {
            using var response = await client.PostAsync(path, new StringContent(request.ToJsonString(), Encoding.UTF8, "application/json"));
            Assert.That((int)response.StatusCode, Is.EqualTo(code));
            Assert.That(response.Headers.ETag?.ToString(), Is.EqualTo('"' + new string('1', 40) + '"'));
            Assert.That(await response.Content.ReadAsStringAsync(), Does.Not.Contain("\"mark\""));
        }
        using var unready = new ApiHost(Path.Combine(TestContext.CurrentContext.WorkDirectory, "absent-" + Guid.NewGuid()), site.WebRoot);
        using var unreadyClient = unready.CreateClient();
        using var unavailable = await unreadyClient.PostAsync("/api/tests/fixture/evaluate", new StringContent(request.ToJsonString(), Encoding.UTF8, "application/json"));
        Assert.That(unavailable.StatusCode, Is.EqualTo(HttpStatusCode.ServiceUnavailable));
        Assert.That(await unavailable.Content.ReadAsStringAsync(), Does.Not.Contain("\"mark\"").And.Not.Contain("absent-"));
    }

    static async Task<HttpResponseMessage> Post(HttpClient client, JsonObject request) =>
        await client.PostAsync("/api/tests/fixture/evaluate", new StringContent(request.ToJsonString(), Encoding.UTF8, "application/json"));

    static async Task<JsonObject> Request(HttpClient client)
    {
        for (var i = 0; i < 100; i++)
        {
            using var health = await client.GetAsync("/health/ready");
            if (health.IsSuccessStatusCode) break;
            await System.Threading.Tasks.Task.Delay(20);
        }
        using var get = await client.GetAsync("/api/tests/fixture");
        Assert.That(get.StatusCode, Is.EqualTo(HttpStatusCode.OK));
        var item = JsonNode.Parse(await get.Content.ReadAsStringAsync())!;
        return new JsonObject {
            ["schemaVersion"] = 2, ["definitionRevision"] = item["definitionRevision"]!.DeepClone(), ["requestId"] = "finish-1",
            ["answers"] = JsonNode.Parse("""
                [{"taskId":"task-1","values":[
                  {"path":[1,"value"],"value":"хвост; лапы"},
                  {"path":[2,"value"],"value":"yes"},
                  {"path":[3,"accent"],"value":4}
                ]}]
                """)
        };
    }

    sealed class Chunked(byte[] bytes) : HttpContent
    {
        protected override bool TryComputeLength(out long length) { length = 0; return false; }
        protected override System.Threading.Tasks.Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
            stream.WriteAsync(bytes).AsTask();
    }

    sealed class Site : IDisposable
    {
        readonly string root = Path.Combine(TestContext.CurrentContext.WorkDirectory, "evaluation-" + Guid.NewGuid());
        public string WebRoot => root + "-wwwroot";
        public WebApplicationFactory<Program> Host { get; }
        public Site()
        {
            Directory.CreateDirectory(root);
            File.WriteAllText(Path.Combine(root, "tests.tsv"), "Id\tTitle\tEducationSystem\tGrade\tSubject\tLanguage\nfixture\tПроверка\tpractice\t4\trussian\tru\n");
            File.WriteAllText(Path.Combine(root, "categories.tsv"), "Id\tName\tOperation\npractice\tПрактика\tpractice\n");
            File.WriteAllText(Path.Combine(root, "question-types.tsv"), "Id\tName\tInteractionKind\tRequiredCapabilitiesJson\nsections\tЗадание\tsections\t\"[\"\"large-screen\"\",\"\"keyboard\"\",\"\"mouse\"\"]\"\n");
            File.WriteAllText(Path.Combine(root, "contexts.tsv"), "TestId\tId\tTitle\tBodyMarkdown\n");
            File.WriteAllText(Path.Combine(root, "text-sources.tsv"), "TestId\tId\tOwnerKind\tOwnerId\tSentenceNumber\tText\n");
            File.WriteAllText(Path.Combine(root, "questions.tsv"), "TestId\tId\tNumber\tCategoryId\tQuestionTypeId\tPromptMarkdown\tShowContext\tContextId\tConfigJson\nfixture\ttask-1\t1\tpractice\tsections\tВыполните задания.\tfalse\t\t\n");
            Directory.CreateDirectory(Path.Combine(root, "questions"));
            File.WriteAllText(Path.Combine(root, "questions/fixture.task1.ConfigJson.json"), Task);
            Directory.CreateDirectory(WebRoot);
            File.WriteAllText(Path.Combine(WebRoot, "index.html"), "<!doctype html><title>Fixture</title>");
            File.WriteAllText(Path.Combine(WebRoot, "spa-build.json"), "{\"sourceCommit\":\"" + new string('1', 40) + "\"}");
            Host = new ApiHost(root, WebRoot);
        }
        public void Dispose() { Host.Dispose(); Directory.Delete(root, true); Directory.Delete(WebRoot, true); }
    }
    sealed class ApiHost(string root, string webRoot) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder) =>
            builder.UseWebRoot(webRoot).ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(
                new Dictionary<string, string?> { ["ResourcesDirectory"] = root }));
    }
}
