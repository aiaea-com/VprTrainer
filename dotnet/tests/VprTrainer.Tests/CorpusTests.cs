using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using NUnit.Framework;
using VprTrainer.Data;

namespace VprTrainer.Tests;

public class CorpusTests
{
    static string Root => Path.GetFullPath(Path.Combine(TestContext.CurrentContext.TestDirectory, "../../../../../../data"));
    static CorpusDb Db() => new(new DbContextOptionsBuilder<CorpusDb>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    [Test]
    public void QuotedRecordsPreserveWhitespaceNewlinesEscapesAndTrailingNull()
    {
        var rows = TsvPlus.Parse("\uFEFFA\tB\tC\r\n\" x\t\"\"y\"\"\n z \"\t\\n\t\r\n\n");
        Assert.That(rows.Count, Is.EqualTo(2));
        Assert.That(rows[1], Is.EqualTo(new string?[] {" x\t\"y\"\n z ", "\\n", null}));
    }

    [TestCase("a\nb\"c\n")]
    [TestCase("a\n\"b")]
    [TestCase("a\n\"b\" x\n")]
    [TestCase("a\rb")]
    public void MalformedQuotingIsRejected(string text) => Assert.Throws<CorpusException>(() => TsvPlus.Parse(text));

    [Test]
    public void ExplicitEmptyRecordIsNotDiscardedAsTrailingWhitespace()
    {
        Assert.That(TsvPlus.Parse("Id\n\"\"\n").Count, Is.EqualTo(2));
        Assert.That(TsvPlus.Parse("Id\nvalue\n\n\n").Count, Is.EqualTo(2));
    }

    [Test]
    public async Task CompleteSyntheticCorpusSeedsTypedEfAndHasNoAnswers()
    {
        await using var db = Db();
        var items = await new CorpusLoader().Load(Root, db);
        var item = JsonDocument.Parse(items["demo"]).RootElement;
        Assert.Multiple(() => {
            Assert.That(item.GetProperty("schemaVersion").GetInt32(), Is.EqualTo(1));
            Assert.That(item.GetProperty("questions").GetArrayLength(), Is.EqualTo(8));
            Assert.That(db.Questions.Count(q => q.TestId == "demo"), Is.EqualTo(8));
            Assert.That(db.Contexts.Single(c => c.TestId == "demo").BodyMarkdown, Does.Contain("маленькая птица"));
            Assert.That(Encoding.UTF8.GetString(items["demo"]), Does.Not.Contain("answerKey"));
        });
    }

    [Test]
    public async Task SourceOnlyDirectoriesAreIgnoredWithoutAdmittingTheirContents()
    {
        using var copy = new CorpusCopy(Root);
        foreach (var name in new[] { "refs", "samples" })
        {
            Directory.CreateDirectory(Path.Combine(copy.Path, name));
            File.WriteAllText(Path.Combine(copy.Path, name, "tests.tsv"), "Not a runtime corpus");
        }
        await using var db = Db();
        Assert.That((await new CorpusLoader().Load(copy.Path, db)).Count, Is.EqualTo(9));
    }

    [Test]
    public async Task UnknownRootDirectoryStillFailsClosed()
    {
        using var copy = new CorpusCopy(Root);
        Directory.CreateDirectory(Path.Combine(copy.Path, "unreviewed"));
        await using var db = Db();
        Assert.ThrowsAsync<CorpusException>(async () => await new CorpusLoader().Load(copy.Path, db));
        Assert.That(await db.Tests.CountAsync(), Is.Zero);
    }

    [TestCase("refs")]
    [TestCase("samples")]
    public async Task SourceOnlyDirectoryCannotHideALink(string name)
    {
        using var copy = new CorpusCopy(Root);
        // Use a separate test-owned path; never replace the preserved source directories.
        var alias = Path.Combine(copy.Path, "linked-corpus");
        Directory.CreateDirectory(alias);
        File.WriteAllText(Path.Combine(alias, "tests.tsv"), "not admitted");
        var emptyRoot = Path.Combine(copy.Path, "link-root");
        Directory.CreateDirectory(emptyRoot);
        Directory.CreateSymbolicLink(Path.Combine(emptyRoot, name), alias);
        await using var db = Db();
        Assert.ThrowsAsync<CorpusException>(async () => await new CorpusLoader().Load(emptyRoot, db));
        Assert.That(await db.Tests.CountAsync(), Is.Zero);
    }

    [TestCase("rainbow",16)]
    [TestCase("fog",16)]
    [TestCase("snow",16)]
    [TestCase("wind",16)]
    [TestCase("ice",15)]
    [TestCase("rain",16)]
    [TestCase("road",16)]
    [TestCase("gas",16)]
    public async Task ApprovedPublicationItemsHaveCompleteTypedQuestionsAndNoPlans(string id, int sentences)
    {
        await using var db = Db();
        var items = await new CorpusLoader().Load(Root, db);
        Assert.That(items.Count, Is.EqualTo(9), "Source corpus retains the separate synthetic test fixture");
        var item = JsonDocument.Parse(items[id]).RootElement;
        var questions = item.GetProperty("tasks").EnumerateArray().ToArray();
        Assert.That(item.GetProperty("schemaVersion").GetInt32(), Is.EqualTo(2));
        Assert.That(questions.Select(q => q.GetProperty("number").GetInt32()), Is.EqualTo(Enumerable.Range(1, 12)));
        Assert.That(db.Questions.Count(q => q.TestId == id), Is.EqualTo(12));
        Assert.That(item.GetProperty("definitionRevision").GetString(), Does.Match("^[a-f0-9]{64}$"));
        var body = item.GetProperty("contexts")[0].GetProperty("bodyMarkdown").GetString()!;
        Assert.That(body.Trim().Split("\n\n").Length, Is.EqualTo(3));
        Assert.That(System.Text.RegularExpressions.Regex.Matches(body, @"\(\d+\)").Count, Is.EqualTo(sentences));
        Assert.That(item.GetProperty("textSources").EnumerateArray().Count(s => s.GetProperty("ownerKind").GetString() == "context"), Is.EqualTo(sentences));
        Assert.That(questions.Take(2).All(q => !q.TryGetProperty("context", out _)), Is.True);
        Assert.That(questions.Where(q => new[] { 3, 4, 5, 7, 8, 9, 10, 11 }.Contains(q.GetProperty("number").GetInt32()))
            .All(q => q.GetProperty("context").GetString() == "reading"), Is.True);
        Assert.That(new[] { questions[5], questions[11] }.All(q => !q.TryGetProperty("context", out _)), Is.True,
            "Local vocabulary sentence and independent situation selection do not bind an unrelated reading context");
        Assert.That(body, Does.Not.Contain("Внутренний план"));
        Assert.That(body, Does.Not.Contain("План:"));
        Assert.That(Encoding.UTF8.GetString(items[id]), Does.Not.Contain("answerKey"));
        Assert.That(Encoding.UTF8.GetString(items[id]), Does.Not.Contain("\"validation\"").And.Not.Contain("\"scoring\"").And.Not.Contain("\"awards\""));
        Assert.That(item.GetProperty("test").GetProperty("educationSystem").GetString(), Is.EqualTo("author-practice"));
    }

    [TestCase("orphan")]
    [TestCase("duplicate")]
    [TestCase("foreign-source")]
    [TestCase("unknown-config")]
    [TestCase("oversize")]
    [TestCase("bad-utf8")]
    [TestCase("utf16")]
    [TestCase("source-mismatch")]
    public async Task InvalidCorpusNeverSeedsEf(string fault)
    {
        using var copy = new CorpusCopy(Root);
        switch (fault)
        {
            case "orphan": File.WriteAllText(Path.Combine(copy.Path,"questions/demo.absent.ConfigJson.json"), "{}"); break;
            case "duplicate": File.Copy(Path.Combine(copy.Path,"questions/demo.q2.ConfigJson.json"), Path.Combine(copy.Path,"questions/demo.q2.ConfigJson.txt")); break;
            case "foreign-source": File.WriteAllText(Path.Combine(copy.Path,"questions/demo.q2.ConfigJson.json"), "{\"sourceIds\":[\"garden1\"],\"selectionMode\":\"single\"}"); break;
            case "unknown-config": File.WriteAllText(Path.Combine(copy.Path,"questions/demo.q2.ConfigJson.json"), "{\"sourceIds\":[\"local\"],\"selectionMode\":\"single\",\"extra\":true}"); break;
            case "oversize": File.WriteAllText(Path.Combine(copy.Path,"contexts/demo.garden.BodyMarkdown.md"),new string('x',65537)); break;
            case "bad-utf8": File.WriteAllBytes(Path.Combine(copy.Path,"contexts/demo.garden.BodyMarkdown.md"),[0xff]); break;
            case "utf16": File.WriteAllText(Path.Combine(copy.Path,"contexts/demo.garden.BodyMarkdown.md"),"UTF16 is not UTF8",Encoding.Unicode); break;
            case "source-mismatch": File.WriteAllText(Path.Combine(copy.Path,"contexts/demo.garden.BodyMarkdown.md"),"Unrelated source"); break;
        }
        await using var db = Db();
        Assert.That(async () => await new CorpusLoader().Load(copy.Path, db), Throws.Exception);
        Assert.That(await db.Questions.CountAsync(), Is.Zero);
    }

    [Test]
    public void EncodedKeysAndCaseAliasesCollideBeforeSidecarBinding()
    {
        using var copy = new CorpusCopy(Root);
        File.AppendAllText(Path.Combine(copy.Path,"tests.tsv"),"de-mo\tx\tx\t4\tx\tru\n");
        Assert.Throws<CorpusException>(() => TsvPlus.ReadTable(copy.Path,"tests",["Id","Title","EducationSystem","Grade","Subject","Language"],["Id"]));
    }

    [TestCase(16384, true)]
    [TestCase(16385, false)]
    public async Task PromptUtf8BoundaryIsExact(int bytes, bool valid)
    {
        using var copy = new CorpusCopy(Root);
        File.WriteAllText(Path.Combine(copy.Path,"questions/demo.q1.PromptMarkdown.md"),new string('x',bytes),new UTF8Encoding(false));
        await using var db = Db();
        if (valid) Assert.That((await new CorpusLoader().Load(copy.Path,db)).Count,Is.EqualTo(9));
        else Assert.ThrowsAsync<CorpusException>(async () => await new CorpusLoader().Load(copy.Path,db));
    }

    [Test]
    public async Task AggregateSerializedLimitIsCheckedBeforeSeeding()
    {
        using var copy = new CorpusCopy(Root);
        for (int i=0;i<40;i++)
        {
            string id="extra"+i;
            File.AppendAllText(Path.Combine(copy.Path,"contexts.tsv"),$"demo\t{id}\tExtra\t\n");
            File.WriteAllText(Path.Combine(copy.Path,$"contexts/demo.{id}.BodyMarkdown.md"),new string('x',65536),new UTF8Encoding(false));
        }
        await using var db=Db();
        Assert.ThrowsAsync<CorpusException>(async () => await new CorpusLoader().Load(copy.Path,db));
        Assert.That(await db.Tests.CountAsync(),Is.Zero);
    }

    [TestCase("Demo")]
    [TestCase("demo_test")]
    [TestCase("demo\n")]
    [TestCase("../demo")]
    public void InvalidPublicIdsAreNotAccepted(string id) => Assert.That(CorpusLoader.IsId(id),Is.False);

    [Test]
    public async Task ApiDeliversOneCompleteItemWithExplicitErrorsAndNoStore()
    {
        using var host = new ApiHost(Root);
        using var client = host.CreateClient();
        await Ready(client);
        var response = await client.GetAsync("/api/tests/demo");
        Assert.That(response.StatusCode, Is.EqualTo(HttpStatusCode.OK));
        Assert.That(response.Headers.CacheControl?.NoStore, Is.True);
        Assert.That(response.Content.Headers.ContentType?.MediaType, Is.EqualTo("application/json"));
        Assert.That((await client.GetAsync("/api/tests/unknown")).StatusCode, Is.EqualTo(HttpStatusCode.NotFound));
        Assert.That((await client.GetAsync("/api/tests/bad.id")).StatusCode, Is.EqualTo(HttpStatusCode.BadRequest));
        Assert.That((await client.GetAsync("/api/tests/demo?answer=x")).StatusCode, Is.EqualTo(HttpStatusCode.BadRequest));
        var body = new HttpRequestMessage(HttpMethod.Get,"/api/tests/demo") { Content = new StringContent("x") };
        Assert.That((await client.SendAsync(body)).StatusCode, Is.EqualTo(HttpStatusCode.BadRequest));
        var tooLarge = new HttpRequestMessage(HttpMethod.Get,"/api/tests/demo") { Content = new StringContent(new string('x',1025)) };
        Assert.That((await client.SendAsync(tooLarge)).StatusCode, Is.EqualTo(HttpStatusCode.RequestEntityTooLarge));
        var missing = await client.GetAsync("/api/missing");
        Assert.That(missing.StatusCode, Is.EqualTo(HttpStatusCode.NotFound));
        Assert.That(missing.Content.Headers.ContentType?.MediaType, Is.EqualTo("application/problem+json"));
        Assert.That((await client.PostAsync("/api/tests/demo",new StringContent("x"))).IsSuccessStatusCode, Is.False);
        var unsupported = new HttpRequestMessage(HttpMethod.Get,"/api/tests/demo");
        unsupported.Headers.Accept.ParseAdd("text/html");
        Assert.That((await client.SendAsync(unsupported)).StatusCode,Is.EqualTo(HttpStatusCode.NotAcceptable));
        Assert.That((await client.PostAsync("/api/tests/demo",new StringContent("x"))).StatusCode,Is.EqualTo(HttpStatusCode.MethodNotAllowed));
    }

    [Test]
    public async Task FaultedCorpusStaysLiveButUnreadyAndReturnsSanitized503()
    {
        using var host = new ApiHost("/nonexistent-vprtrainer-corpus");
        using var client = host.CreateClient();
        Assert.That((await client.GetAsync("/health/live")).IsSuccessStatusCode, Is.True);
        Assert.That((await client.GetAsync("/health/ready")).StatusCode, Is.EqualTo(HttpStatusCode.ServiceUnavailable));
        var response = await client.GetAsync("/api/tests/demo");
        Assert.That(response.StatusCode, Is.EqualTo(HttpStatusCode.ServiceUnavailable));
        Assert.That(await response.Content.ReadAsStringAsync(), Does.Not.Contain("nonexistent-vprtrainer"));
    }

    static async Task Ready(HttpClient client)
    {
        for (int i = 0; i < 100; i++)
        {
            if ((await client.GetAsync("/health/ready")).IsSuccessStatusCode) return;
            await Task.Delay(20);
        }
        Assert.Fail("Corpus did not become ready");
    }

    sealed class ApiHost(string root) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder) => builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string,string?> { ["ResourcesDirectory"] = root }));
    }

    sealed class CorpusCopy : IDisposable
    {
        public string Path { get; } = System.IO.Path.Combine(TestContext.CurrentContext.WorkDirectory, "corpus-"+Guid.NewGuid());
        public CorpusCopy(string source)
        {
            Directory.CreateDirectory(Path);
            foreach (string directory in Directory.EnumerateDirectories(source,"*",SearchOption.AllDirectories)) Directory.CreateDirectory(System.IO.Path.Combine(Path,System.IO.Path.GetRelativePath(source,directory)));
            foreach (string file in Directory.EnumerateFiles(source,"*",SearchOption.AllDirectories)) File.Copy(file,System.IO.Path.Combine(Path,System.IO.Path.GetRelativePath(source,file)));
        }
        public void Dispose() => Directory.Delete(Path,true);
    }
}
