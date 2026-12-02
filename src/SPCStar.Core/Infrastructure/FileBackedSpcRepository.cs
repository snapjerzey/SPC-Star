using System.Text.Json;
using System.Text.Json.Serialization;
using SPCStar.Core.Services;

namespace SPCStar.Core.Infrastructure;

public sealed class FileBackedSpcRepository : InMemorySpcRepository, IRepositoryPersistence, IAtomicSetupPersistence
{
    private readonly object sync = new();
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        Converters = { new JsonStringEnumConverter() }
    };

    public FileBackedSpcRepository(string storagePath)
    {
        StoragePath = storagePath;
        Load();
    }

    public string StoragePath { get; }

    public void SaveChanges()
    {
        lock (sync) WriteSnapshot(RepositorySnapshot.FromRepository(this));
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
            var staged = new InMemorySpcRepository();
            if (area == ConfigurationArea.OperationalRecords)
                RepositorySnapshot.FromRepository(this).StageOperational(jobNum, JsonOptions).CopyTo(staged);
            else
                JsonSerializer.Deserialize<RepositorySnapshot>(JsonSerializer.Serialize(RepositorySnapshot.FromRepository(this), JsonOptions), JsonOptions)!.CopyTo(staged);
            var result = update(staged);
            if (!result.Succeeded) return result;
            var snapshot = RepositorySnapshot.FromRepository(this).WithConfiguration(RepositorySnapshot.FromRepository(staged), area);
            var next = PrepareConfiguration(snapshot, area);
            WriteSnapshot(snapshot);
            PublishConfiguration(next, snapshot);
            return result;
        }
    }

    private void WriteSnapshot(RepositorySnapshot snapshot)
    {
        var directory = Path.GetDirectoryName(StoragePath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }

        var json = JsonSerializer.Serialize(snapshot, JsonOptions);
        var tempPath = $"{StoragePath}.tmp";
        File.WriteAllText(tempPath, json);

        if (File.Exists(StoragePath))
        {
            File.Replace(tempPath, StoragePath, null);
            return;
        }

        File.Move(tempPath, StoragePath);
    }

    public void BackupTo(string backupPath)
    {
        SaveChanges();
        var directory = Path.GetDirectoryName(backupPath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }

        File.Copy(StoragePath, backupPath, overwrite: true);
    }

    public void RestoreFrom(string backupPath)
    {
        if (!File.Exists(backupPath))
        {
            throw new FileNotFoundException("Backup file was not found.", backupPath);
        }

        var json = File.ReadAllText(backupPath);
        var snapshot = JsonSerializer.Deserialize<RepositorySnapshot>(json, JsonOptions);
        snapshot?.CopyTo(this);
        SaveChanges();
    }

    private void Load()
    {
        if (!File.Exists(StoragePath))
        {
            return;
        }

        var json = File.ReadAllText(StoragePath);
        if (string.IsNullOrWhiteSpace(json))
        {
            return;
        }

        var snapshot = JsonSerializer.Deserialize<RepositorySnapshot>(json, JsonOptions);
        snapshot?.CopyTo(this);
    }
}
