using Microsoft.EntityFrameworkCore;
using VprTrainer.Data;
using VprTrainer.Api;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options => {
    options.Limits.MaxRequestHeadersTotalSize = 16384;
    options.Limits.MaxRequestLineSize = 4096;
    options.Limits.MaxRequestBodySize = EvaluationEndpoint.MaximumBodyBytes;
    options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(10);
});
builder.Services.AddProblemDetails();
builder.Services.AddDbContextFactory<CorpusDb>(options => options.UseInMemoryDatabase("corpus-" + Guid.NewGuid()));
builder.Services.AddSingleton<CorpusState>();
builder.Services.AddHostedService<CorpusStartup>();
var app = builder.Build();
var spa = new SpaFiles(app.Environment.WebRootFileProvider);
app.UseExceptionHandler();
app.Use(async (context, next) => {
    context.Response.Headers.CacheControl = "no-store";
    if (context.Request.Path.StartsWithSegments("/api") && spa.VersionTag is { } versionTag)
        context.Response.OnStarting(() => { context.Response.Headers.ETag = versionTag; return Task.CompletedTask; });
    await next();
});
app.MapGet("/health/live", () => Results.Ok(new { status = "live" }));
app.MapGet("/health/ready", (CorpusState state) => state.Items is null
    ? Results.Problem(statusCode:503, title:"Corpus unavailable") : Results.Ok(new { status = "ready" }));
app.MapPost("/api/tests/{testId}/evaluate", EvaluationEndpoint.Evaluate);
app.MapGet("/api/tests/{testId}", async (string testId, HttpContext context, CorpusState state) => {
    if (!CorpusLoader.IsId(testId) || context.Request.QueryString.HasValue)
        return Results.Problem(statusCode:400, title:"Invalid test request");
    if (context.Request.ContentLength > 1024) return Results.Problem(statusCode:413, title:"Request body too large");
    var accept = context.Request.GetTypedHeaders().Accept;
    if (accept is { Count: > 0 } && !accept.Any(a => a.Quality is not 0 && a.MediaType.Value is "application/json" or "application/*" or "*/*"))
        return Results.Problem(statusCode:406, title:"JSON response required");
    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
    timeout.CancelAfter(TimeSpan.FromSeconds(20));
    byte[] probe = new byte[1];
    if (await context.Request.Body.ReadAsync(probe, timeout.Token) != 0)
        return Results.Problem(statusCode:400, title:"Request body is not allowed");
    if (state.Items is not { } items) return Results.Problem(statusCode:503, title:"Corpus unavailable");
    return items.TryGetValue(testId, out byte[]? bytes)
        ? Results.Bytes(bytes, "application/json; charset=utf-8")
        : Results.Problem(statusCode:404, title:"Test not found");
});
app.MapMethods("/api/tests/{testId}", ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
    () => Results.Problem(statusCode:405, title:"Method not allowed"));
app.Map("/api/{**path}", () => Results.Problem(statusCode:404, title:"API route not found"));
app.UseStaticFiles(new StaticFileOptions {
    OnPrepareResponse = response => {
        if (spa.IsImmutableAsset(response.Context.Request.Path))
            response.Context.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
    }
});
app.MapMethods("/", ["GET", "HEAD"], (HttpContext context) => spa.Index(context));
app.MapMethods("/index.html", ["GET", "HEAD"], (HttpContext context) => spa.Index(context));
app.MapFallback(context => spa.Index(context).ExecuteAsync(context));
app.Run();

public partial class Program;

public sealed class CorpusState
{
    public sealed record CorpusSnapshot(IReadOnlyDictionary<string, byte[]> Items,
        IReadOnlyDictionary<string, SectionVariant> Assessments);
    CorpusSnapshot? snapshot;
    public CorpusSnapshot? Snapshot => Volatile.Read(ref snapshot);
    public IReadOnlyDictionary<string, byte[]>? Items => Snapshot?.Items;
    public void Publish(IReadOnlyDictionary<string, byte[]> value, IReadOnlyDictionary<string, SectionVariant> assessments) =>
        Volatile.Write(ref snapshot, new(value, assessments));
}

public sealed class CorpusStartup(IDbContextFactory<CorpusDb> factory, CorpusState state,
    IConfiguration config, ILogger<CorpusStartup> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken cancellation)
    {
        try
        {
            await using var db = await factory.CreateDbContextAsync(cancellation);
            var root = config["ResourcesDirectory"] ?? Path.Combine(AppContext.BaseDirectory, "resources");
            var loader = new CorpusLoader();
            var items = await loader.Load(root, db, cancellation);
            state.Publish(items, loader.Assessments);
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            // Never log resource payloads, paths or answer content.
            logger.LogError("Corpus admission failed ({FailureType}); readiness remains unavailable", error.GetType().Name);
        }
    }
}
