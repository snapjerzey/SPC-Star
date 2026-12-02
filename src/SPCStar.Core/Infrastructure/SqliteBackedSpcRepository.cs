using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Data.Sqlite;
using SPCStar.Core.Services;

namespace SPCStar.Core.Infrastructure;

public sealed class SqliteBackedSpcRepository : InMemorySpcRepository, IRepositoryPersistence, IAtomicSetupPersistence
{
    private const int CurrentSchemaVersion = 1;
    private readonly object sync = new();
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = false,
        Converters = { new JsonStringEnumConverter() }
    };

    public SqliteBackedSpcRepository(string storagePath)
    {
        StoragePath = storagePath;
        EnsureDatabase();
        Load();
    }

    public string StoragePath { get; }

    public void ImportFrom(ISpcRepository repository)
    {
        RepositorySnapshot.FromRepository(repository).CopyTo(this);
    }

    public void SaveChanges()
    {
        lock (sync)
        {
            SaveChangesCore();
        }
    }

    public ServiceResult SaveSetup(Func<ISpcRepository, ServiceResult> update)
        => SaveConfiguration(ConfigurationArea.PartsAndInspections, update);

    public ServiceResult SaveConfiguration(ConfigurationArea area, Func<ISpcRepository, ServiceResult> update)
        => SaveAtomic(area, update, null);

    public ServiceResult SaveOperational(string? jobNum, Func<ISpcRepository, ServiceResult> update)
        => SaveAtomic(ConfigurationArea.OperationalRecords, update, jobNum);

    private ServiceResult SaveAtomic(ConfigurationArea area, Func<ISpcRepository, ServiceResult> update, string? jobNum)
    {
        lock (sync)
        {
            // Validate and edit detached objects. Rejected edits never enter the live repository.
            var staged = new InMemorySpcRepository();
            if (area == ConfigurationArea.OperationalRecords)
                RepositorySnapshot.FromRepository(this).StageOperational(jobNum, JsonOptions).CopyTo(staged);
            else
                JsonSerializer.Deserialize<RepositorySnapshot>(JsonSerializer.Serialize(RepositorySnapshot.FromRepository(this), JsonOptions), JsonOptions)!.CopyTo(staged);
            var result = update(staged);
            if (!result.Succeeded) return result;
            var snapshot = RepositorySnapshot.FromRepository(this).WithConfiguration(RepositorySnapshot.FromRepository(staged), area);
            var next = PrepareConfiguration(snapshot, area);
            SaveChangesCore(snapshot);
            PublishConfiguration(next, snapshot);
            return result;
        }
    }

    public void BackupTo(string backupPath)
    {
        lock (sync)
        {
            SaveChangesCore();
            var directory = Path.GetDirectoryName(backupPath);
            if (!string.IsNullOrWhiteSpace(directory))
            {
                Directory.CreateDirectory(directory);
            }

            using var source = OpenConnection();
            using var destination = new SqliteConnection(new SqliteConnectionStringBuilder
            {
                DataSource = backupPath,
                Pooling = false
            }.ToString());
            destination.Open();
            source.BackupDatabase(destination);
        }
    }

    public void RestoreFrom(string backupPath)
    {
        lock (sync)
        {
            var restored = new SqliteBackedSpcRepository(backupPath);
            RepositorySnapshot.FromRepository(restored).CopyTo(this);
            SaveChangesCore();
        }
    }

    private void Load()
    {
        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT payload_json FROM repository_snapshots WHERE id = 1;";
        var json = command.ExecuteScalar() as string;
        if (string.IsNullOrWhiteSpace(json))
        {
            return;
        }

        var snapshot = JsonSerializer.Deserialize<RepositorySnapshot>(json, JsonOptions);
        snapshot?.CopyTo(this);
    }

    private void EnsureDatabase()
    {
        var directory = Path.GetDirectoryName(StoragePath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }

        using var connection = OpenConnection();
        ExecuteNonQuery(connection, "PRAGMA journal_mode=WAL;");
        ExecuteNonQuery(connection, "PRAGMA foreign_keys=ON;");
        ExecuteNonQuery(
            connection,
            """
            CREATE TABLE IF NOT EXISTS repository_snapshots (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                schema_version INTEGER NOT NULL,
                saved_at_utc TEXT NOT NULL,
                payload_json TEXT NOT NULL
            );
            """);
    }

    private SqliteConnection OpenConnection()
    {
        var builder = new SqliteConnectionStringBuilder
        {
            DataSource = StoragePath,
            Cache = SqliteCacheMode.Shared,
            Pooling = false
        };
        var connection = new SqliteConnection(builder.ToString());
        connection.Open();
        return connection;
    }

    private void SaveChangesCore(RepositorySnapshot? candidate = null)
    {
        var snapshot = candidate ?? RepositorySnapshot.FromRepository(this);
        var json = JsonSerializer.Serialize(snapshot, JsonOptions);

        using var connection = OpenConnection();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO repository_snapshots (id, schema_version, saved_at_utc, payload_json)
            VALUES (1, $schemaVersion, $savedAtUtc, $payloadJson)
            ON CONFLICT(id) DO UPDATE SET
                schema_version = excluded.schema_version,
                saved_at_utc = excluded.saved_at_utc,
                payload_json = excluded.payload_json;
            """;
        command.Parameters.AddWithValue("$schemaVersion", CurrentSchemaVersion);
        command.Parameters.AddWithValue("$savedAtUtc", DateTimeOffset.UtcNow.ToString("O"));
        command.Parameters.AddWithValue("$payloadJson", json);
        command.ExecuteNonQuery();
        transaction.Commit();
    }

    private static void ExecuteNonQuery(SqliteConnection connection, string commandText)
    {
        using var command = connection.CreateCommand();
        command.CommandText = commandText;
        command.ExecuteNonQuery();
    }
}
