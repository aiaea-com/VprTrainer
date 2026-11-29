using Microsoft.EntityFrameworkCore;

namespace VprTrainer.Data;

public sealed record TestEntity(string Id, string Title, string EducationSystem, int Grade, string Subject, string Language);
public sealed record CategoryEntity(string Id, string Name, string Operation);
public sealed record QuestionTypeEntity(string Id, string Name, string InteractionKind, string RequiredCapabilitiesJson);
public sealed record ContextEntity(string TestId, string Id, string? Title, string BodyMarkdown);
public sealed record TextSourceEntity(string TestId, string Id, string OwnerKind, string OwnerId, int? SentenceNumber, string Text);
public sealed record QuestionEntity(string TestId, string Id, int Number, string CategoryId, string QuestionTypeId,
    string PromptMarkdown, bool ShowContext, string? ContextId, string ConfigJson);

public sealed class CorpusDb(DbContextOptions<CorpusDb> options) : DbContext(options)
{
    public DbSet<TestEntity> Tests => Set<TestEntity>();
    public DbSet<CategoryEntity> Categories => Set<CategoryEntity>();
    public DbSet<QuestionTypeEntity> QuestionTypes => Set<QuestionTypeEntity>();
    public DbSet<ContextEntity> Contexts => Set<ContextEntity>();
    public DbSet<TextSourceEntity> TextSources => Set<TextSourceEntity>();
    public DbSet<QuestionEntity> Questions => Set<QuestionEntity>();
    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<TestEntity>().HasKey(x => x.Id);
        model.Entity<CategoryEntity>().HasKey(x => x.Id);
        model.Entity<QuestionTypeEntity>().HasKey(x => x.Id);
        model.Entity<ContextEntity>().HasKey(x => new { x.TestId, x.Id });
        model.Entity<TextSourceEntity>().HasKey(x => new { x.TestId, x.Id });
        model.Entity<QuestionEntity>().HasKey(x => new { x.TestId, x.Id });
    }
}
