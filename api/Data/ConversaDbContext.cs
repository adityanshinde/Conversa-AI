using Conversa.Api.Domain;
using Microsoft.EntityFrameworkCore;

namespace Conversa.Api.Data;

public sealed class ConversaDbContext(DbContextOptions<ConversaDbContext> options) : DbContext(options)
{
    public DbSet<Conversation> Conversations => Set<Conversation>();
    public DbSet<Message> Messages => Set<Message>();
    public DbSet<AnalysisRecord> AnalysisRecords => Set<AnalysisRecord>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Conversation>(entity =>
        {
            entity.ToTable("Conversations");
            entity.HasKey(c => c.Id);
            entity.Property(c => c.Id).HasMaxLength(64);
            entity.Property(c => c.CustomerName).HasMaxLength(120);
            entity.Property(c => c.Subject).HasMaxLength(200);
            entity.Property(c => c.CaseKey).HasMaxLength(40);
            entity.Property(c => c.CaseReference).HasMaxLength(40);
            entity.HasIndex(c => c.LastActivityAt);
        });

        modelBuilder.Entity<Message>(entity =>
        {
            entity.ToTable("Messages");
            entity.HasKey(m => m.Id);
            entity.Property(m => m.ClientMessageId).HasMaxLength(100);
            entity.Property(m => m.Role).HasMaxLength(16);
            entity.Property(m => m.Text).HasMaxLength(8000);
            entity.HasOne(m => m.Conversation)
                .WithMany(c => c.Messages)
                .HasForeignKey(m => m.ConversationId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(m => new { m.ConversationId, m.ClientMessageId }).IsUnique();
            entity.HasIndex(m => new { m.ConversationId, m.CreatedAt });
        });

        modelBuilder.Entity<AnalysisRecord>(entity =>
        {
            entity.ToTable("AnalysisRecords");
            entity.HasKey(a => a.Id);
            entity.Property(a => a.Sentiment).HasMaxLength(16);
            entity.Property(a => a.Intent).HasMaxLength(80);
            entity.Property(a => a.Summary).HasMaxLength(600);
            entity.Property(a => a.NextAction).HasMaxLength(600);
            entity.Property(a => a.Provider).HasMaxLength(40);
            entity.HasOne(a => a.Conversation)
                .WithMany(c => c.Analyses)
                .HasForeignKey(a => a.ConversationId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(a => new { a.ConversationId, a.SourceRevision }).IsUnique();
        });
    }
}
