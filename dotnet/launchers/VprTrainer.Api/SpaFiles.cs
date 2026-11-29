using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.FileProviders;
using Microsoft.Net.Http.Headers;

namespace VprTrainer.Api;

// One immutable release per commit. Build metadata and JavaScript share this identity.
public sealed class SpaFiles
{
    readonly byte[]? html;
    readonly EntityTagHeaderValue? etag;
    readonly HashSet<string> assets = new(StringComparer.Ordinal);

    public SpaFiles(IFileProvider files)
    {
        var index = files.GetFileInfo("index.html");
        if (index.Exists)
        {
            using var input = index.CreateReadStream();
            using var output = new MemoryStream();
            input.CopyTo(output);
            html = output.ToArray();
            var identity = files.GetFileInfo("spa-build.json");
            if (identity.Exists)
            {
                using var identityStream = identity.CreateReadStream();
                using var metadata = JsonDocument.Parse(identityStream);
                string? commit = metadata.RootElement.GetProperty("sourceCommit").GetString();
                if (commit is not null && Regex.IsMatch(commit, "\\A[a-f0-9]{40}\\z"))
                    etag = new EntityTagHeaderValue('"' + commit + '"');
            }
        }
        var manifest = files.GetFileInfo(".vite/manifest.json");
        if (!manifest.Exists) return; // No manifest means no immutable-cache allowance.
        using var stream = manifest.CreateReadStream();
        using var json = JsonDocument.Parse(stream);
        foreach (var entry in json.RootElement.EnumerateObject())
        {
            if (entry.Value.TryGetProperty("file", out var file)) Add(file.GetString());
            foreach (var key in new[] { "css", "assets" })
                if (entry.Value.TryGetProperty(key, out var list))
                    foreach (var asset in list.EnumerateArray()) Add(asset.GetString());
        }
    }

    void Add(string? file)
    {
        // Vite's emitted files live under assets/; public/ copies are not in the manifest.
        if (file is not null && file.StartsWith("assets/", StringComparison.Ordinal)
            && !file.Contains("..", StringComparison.Ordinal) && !file.Contains('\\'))
            assets.Add('/' + file);
    }

    public bool IsImmutableAsset(PathString path) => assets.Contains(path.Value ?? "");
    public string? VersionTag => etag?.ToString();

    public IResult Index(HttpContext context)
    {
        if (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method))
            return Results.StatusCode(StatusCodes.Status405MethodNotAllowed);
        if (html is null) return Results.NotFound();
        // Unpublished development files remain usable, but never invent a release validator.
        if (etag is null) return Results.File(html, "text/html; charset=utf-8");
        context.Response.Headers.CacheControl = "no-cache";
        return Results.File(html, "text/html; charset=utf-8", entityTag: etag);
    }
}
