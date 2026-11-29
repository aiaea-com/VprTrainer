using System.Net;
using System.Text;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using NUnit.Framework;

namespace VprTrainer.Tests;

public class SpaCacheTests
{
    const string FirstHtml = "<!doctype html><script type=\"module\" src=\"/assets/main-11111111.js\"></script>";
    const string NextHtml = "<!doctype html><script type=\"module\" src=\"/assets/main-22222222.js\"></script>";

    [Test]
    public async Task HtmlGetHeadAndDeepLinksShareBuildCommitAndRevalidate()
    {
        using var site = new Site(FirstHtml);
        using var client = site.Host.CreateClient();
        string etag = '"' + new string('1', 40) + '"';
        foreach (string path in new[] { "/", "/index.html", "/workshops/ru-ru/grade4/russian/trainings/1", "/account/subscribe" })
        {
            using var get = await client.GetAsync(path);
            Assert.That(get.StatusCode, Is.EqualTo(HttpStatusCode.OK));
            Assert.That(await get.Content.ReadAsStringAsync(), Is.EqualTo(FirstHtml));
            Assert.That(get.Headers.ETag?.ToString(), Is.EqualTo(etag));
            Assert.That(get.Headers.CacheControl?.ToString(), Is.EqualTo("no-cache"));
            using var head = await client.SendAsync(new(HttpMethod.Head, path));
            Assert.That(head.StatusCode, Is.EqualTo(HttpStatusCode.OK));
            Assert.That(head.Headers.ETag, Is.EqualTo(get.Headers.ETag));
            Assert.That(head.Content.Headers.ContentLength, Is.EqualTo(get.Content.Headers.ContentLength));
            Assert.That(head.Content.Headers.ContentType, Is.EqualTo(get.Content.Headers.ContentType));
            Assert.That(await head.Content.ReadAsByteArrayAsync(), Is.Empty);
            foreach (var method in new[] { HttpMethod.Get, HttpMethod.Head })
            {
                using var request = new HttpRequestMessage(method, path);
                request.Headers.TryAddWithoutValidation("If-None-Match", "\"other\", W/" + etag);
                using var unchanged = await client.SendAsync(request);
                Assert.That(unchanged.StatusCode, Is.EqualTo(HttpStatusCode.NotModified));
                Assert.That(unchanged.Headers.ETag?.ToString(), Is.EqualTo(etag));
                Assert.That(unchanged.Headers.CacheControl?.NoCache, Is.True);
                Assert.That(await unchanged.Content.ReadAsByteArrayAsync(), Is.Empty);
            }
        }
    }

    [Test]
    public async Task SameSizeSameTimestampNewReleaseChangesEtagAndReturnsNewAssetReference()
    {
        using var oldSite = new Site(FirstHtml);
        using var newSite = new Site(NextHtml);
        using var oldClient = oldSite.Host.CreateClient();
        using var newClient = newSite.Host.CreateClient();
        using var old = await oldClient.GetAsync("/index.html");
        using var request = new HttpRequestMessage(HttpMethod.Get, "/index.html");
        request.Headers.IfNoneMatch.Add(old.Headers.ETag!);
        using var changed = await newClient.SendAsync(request);
        Assert.That(changed.StatusCode, Is.EqualTo(HttpStatusCode.OK));
        Assert.That(changed.Headers.ETag, Is.Not.EqualTo(old.Headers.ETag));
        Assert.That(await changed.Content.ReadAsStringAsync(), Is.EqualTo(NextHtml));
        using var head = await newClient.SendAsync(new(HttpMethod.Head, "/index.html"));
        Assert.That(head.Headers.ETag, Is.EqualTo(changed.Headers.ETag));
        using var staleHead = new HttpRequestMessage(HttpMethod.Head, "/index.html");
        staleHead.Headers.IfNoneMatch.Add(old.Headers.ETag!);
        using var response = await newClient.SendAsync(staleHead);
        Assert.That(response.StatusCode, Is.EqualTo(HttpStatusCode.OK));
        Assert.That(response.Headers.ETag, Is.EqualTo(changed.Headers.ETag));
        Assert.That(await response.Content.ReadAsByteArrayAsync(), Is.Empty);
        using var script = await newClient.GetAsync("/assets/main-22222222.js");
        Assert.That(script.StatusCode, Is.EqualTo(HttpStatusCode.OK));
        Assert.That(script.Headers.CacheControl?.ToString(), Is.EqualTo("public, max-age=31536000, immutable"));
    }

    [Test]
    public async Task MissingManifestNeverMakesPublicFilesImmutable()
    {
        using var site = new Site(FirstHtml, manifest: false);
        using var client = site.Host.CreateClient();
        using var response = await client.GetAsync("/assets/main-11111111.js");
        Assert.That(response.StatusCode, Is.EqualTo(HttpStatusCode.OK));
        Assert.That(response.Headers.CacheControl?.NoStore, Is.True);
    }

    [TestCase(null)]
    [TestCase("not-a-commit")]
    public async Task MissingOrInvalidBuildIdentityHasNoCommitEtag(string? commit)
    {
        using var site = new Site(FirstHtml, identity: commit);
        using var client = site.Host.CreateClient();
        using var response = await client.GetAsync("/index.html");
        Assert.That(response.StatusCode, Is.EqualTo(HttpStatusCode.OK));
        Assert.That(response.Headers.ETag, Is.Null);
        Assert.That(response.Headers.CacheControl?.NoStore, Is.True);
    }

    [Test]
    public async Task OnlyManifestAssetsAreImmutableAndApiErrorsNeverBecomeHtml()
    {
        using var site = new Site(FirstHtml);
        using var client = site.Host.CreateClient();
        foreach (string path in new[] { "/assets/main-11111111.js", "/assets/style-11111111.css", "/assets/image-11111111.svg" })
        {
            using var response = await client.GetAsync(path);
            Assert.That(response.StatusCode, Is.EqualTo(HttpStatusCode.OK));
            Assert.That(response.Headers.CacheControl?.ToString(), Is.EqualTo("public, max-age=31536000, immutable"));
        }
        foreach (string path in new[] { "/public.txt", "/assets/copied-11111111.js", "/health/live", "/api/missing", "/assets/missing.js", "/missing.html" })
        {
            using var response = await client.GetAsync(path);
            Assert.That(response.Headers.CacheControl?.NoStore, Is.True, path);
            if (path.Contains("missing", StringComparison.Ordinal))
            {
                Assert.That(response.StatusCode, Is.EqualTo(HttpStatusCode.NotFound), path);
                Assert.That(response.Content.Headers.ContentType?.MediaType, Is.Not.EqualTo("text/html"));
            }
        }
        using var apiHead = await client.SendAsync(new(HttpMethod.Head, "/api/tests/rainbow"));
        Assert.That(apiHead.StatusCode, Is.EqualTo(HttpStatusCode.MethodNotAllowed));
        Assert.That(apiHead.Headers.CacheControl?.NoStore, Is.True);
    }

    [Test]
    public async Task EveryApiResponseUsesPackagedCommitEtagWithoutEnablingApiCaching()
    {
        using var site = new Site(FirstHtml);
        using var client = site.Host.CreateClient();
        using var html = await client.GetAsync("/index.html");
        for (int i = 0; i < 100; i++)
        {
            using var health = await client.GetAsync("/health/ready");
            if (health.IsSuccessStatusCode) break;
            await Task.Delay(20);
        }
        foreach (var (path, method, status) in new[] {
            ("/api/tests/rainbow", HttpMethod.Get, HttpStatusCode.OK),
            ("/api/tests/rainbow?x=1", HttpMethod.Get, HttpStatusCode.BadRequest),
            ("/api/missing", HttpMethod.Get, HttpStatusCode.NotFound),
            ("/api/tests/rainbow", HttpMethod.Head, HttpStatusCode.MethodNotAllowed) })
        {
            using var request = new HttpRequestMessage(method, path);
            request.Headers.IfNoneMatch.Add(html.Headers.ETag!);
            using var response = await client.SendAsync(request);
            Assert.That(response.StatusCode, Is.EqualTo(status));
            Assert.That(response.Headers.ETag, Is.EqualTo(html.Headers.ETag));
            Assert.That(response.Headers.CacheControl?.NoStore, Is.True);
        }
    }

    sealed class Site : IDisposable
    {
        readonly string root = Path.Combine(TestContext.CurrentContext.WorkDirectory, "spa-" + Guid.NewGuid());
        public WebApplicationFactory<Program> Host { get; }
        public Site(string html, bool manifest = true, string? identity = "auto")
        {
            Directory.CreateDirectory(Path.Combine(root, "assets"));
            Directory.CreateDirectory(Path.Combine(root, ".vite"));
            File.WriteAllText(Path.Combine(root, "index.html"), html, new UTF8Encoding(false));
            File.SetLastWriteTimeUtc(Path.Combine(root, "index.html"), new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc));
            string version = html == NextHtml ? "22222222" : "11111111";
            if (identity is not null) File.WriteAllText(Path.Combine(root, "spa-build.json"),
                System.Text.Json.JsonSerializer.Serialize(new { sourceCommit = identity == "auto" ? new string(version[0], 40) : identity }));
            if (manifest) File.WriteAllText(Path.Combine(root, ".vite/manifest.json"), """
                {"index.html":{"file":"assets/main-11111111.js","css":["assets/style-11111111.css"],"assets":["assets/image-11111111.svg"]}}
                """.Replace("11111111", version, StringComparison.Ordinal));
            foreach (string file in new[] { "assets/main-11111111.js", "assets/style-11111111.css", "assets/image-11111111.svg", "assets/copied-11111111.js", "public.txt" })
                File.WriteAllText(Path.Combine(root, file.Replace("11111111", version, StringComparison.Ordinal)), "fixture");
            Host = new WebApplicationFactory<Program>().WithWebHostBuilder(builder => builder.UseWebRoot(root));
        }
        public void Dispose()
        {
            Host.Dispose();
            Directory.Delete(root, true);
        }
    }
}
