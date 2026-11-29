using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Extensions.FileProviders;
using Microsoft.Net.Http.Headers;

namespace VprTrainer.Api;

// One immutable release per process. Hash the actual HTML, not its timestamp/size.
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
            etag = new EntityTagHeaderValue('"' + Convert.ToHexStringLower(SHA256.HashData(html)) + '"');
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

    public IResult Index(HttpContext context)
    {
        if (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method))
            return Results.StatusCode(StatusCodes.Status405MethodNotAllowed);
        if (html is null) return Results.NotFound();
        context.Response.Headers.CacheControl = "no-cache";
        return Results.File(html, "text/html; charset=utf-8", entityTag: etag);
    }
}
