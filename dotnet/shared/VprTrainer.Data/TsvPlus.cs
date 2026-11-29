using System.Globalization;
using System.Text;

namespace VprTrainer.Data;

public sealed class CorpusException(string message) : Exception(message);

/// <summary>Product-owned TSV+ reader; no dependency on a testing framework.</summary>
public static class TsvPlus
{
    public static readonly UTF8Encoding Utf8 = new(false, true);

    public static IReadOnlyList<string?[]> Parse(string text)
    {
        if (text.StartsWith('\uFEFF')) text = text[1..];
        var records = new List<string?[]>();
        var blankRecords = new List<bool>();
        var fields = new List<string?>();
        var value = new StringBuilder();
        bool quoted = false, closed = false, started = false;
        void Field() { fields.Add(value.Length == 0 ? null : value.ToString()); value.Clear(); closed = false; started = false; }
        void Record()
        {
            blankRecords.Add(fields.Count == 0 && value.Length == 0 && !started && !closed);
            Field(); records.Add(fields.ToArray()); fields.Clear();
        }
        for (int i = 0; i < text.Length; i++)
        {
            char c = text[i];
            if (quoted)
            {
                if (c != '"') { value.Append(c); continue; }
                if (i + 1 < text.Length && text[i + 1] == '"') { value.Append('"'); i++; }
                else { quoted = false; closed = true; }
                continue;
            }
            if (c == '\t') { Field(); continue; }
            if (c is '\r' or '\n')
            {
                if (c == '\r')
                {
                    if (i + 1 >= text.Length || text[i + 1] != '\n') throw new CorpusException("Invalid record separator");
                    i++;
                }
                Record(); continue;
            }
            if (closed) throw new CorpusException("Unexpected content after quoted field");
            if (c == '"')
            {
                if (started) throw new CorpusException("Quote inside unquoted field");
                quoted = true; started = true; continue;
            }
            started = true; value.Append(c);
        }
        if (quoted) throw new CorpusException("Unterminated quoted field");
        if (started || closed || fields.Count > 0 || value.Length > 0) Record();
        // Only trailing empty separators are ignored. Interior empty records fail table validation.
        while (records.Count > 1 && blankRecords[^1]) { records.RemoveAt(records.Count - 1); blankRecords.RemoveAt(blankRecords.Count - 1); }
        return records;
    }

    public static IReadOnlyList<Dictionary<string, string?>> ReadTable(
        string root, string table, string[] columns, string[] keys)
    {
        var path = Path.Combine(root, table + ".tsv");
        NoLink(path);
        if (new FileInfo(path).Length > 8 * 1024 * 1024) throw new CorpusException("Oversized table");
        var records = Parse(ReadUtf8(path));
        if (records.Count == 0) throw new CorpusException("Missing header");
        var header = records[0];
        if (header.Any(c => c is null || !columns.Contains(c)) || header.Distinct().Count() != header.Length || keys.Any(k => !header.Contains(k)))
            throw new CorpusException("Invalid table header");
        var rows = new Dictionary<string, Dictionary<string, string?>>(StringComparer.Ordinal);
        var tuples = new HashSet<string>(StringComparer.Ordinal);
        var aliases = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var record in records.Skip(1))
        {
            if (record.Length != header.Length) throw new CorpusException("Invalid record width");
            var row = header.Select((name, i) => (name: name!, value: record[i])).ToDictionary(x => x.name, x => x.value, StringComparer.Ordinal);
            var original = keys.Select(k => row[k] ?? throw new CorpusException("Missing key")).ToArray();
            var prefix = string.Join('.', original.Select(EncodeKey));
            if (!tuples.Add(System.Text.Json.JsonSerializer.Serialize(original)) || !aliases.Add(prefix))
                throw new CorpusException("Duplicate/colliding key");
            rows.Add(prefix, row);
        }
        var sidecars = Path.Combine(root, table);
        if (Directory.Exists(sidecars))
        {
            NoLink(sidecars);
            var targets = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var file in Directory.EnumerateFileSystemEntries(sidecars))
            {
                NoLink(file);
                if (Directory.Exists(file) || new FileInfo(file).Length > 65536) throw new CorpusException("Invalid sidecar");
                string name = Path.GetFileName(file);
                var matches = rows.Keys.Where(p => name.StartsWith(p + ".", StringComparison.Ordinal)).ToArray();
                if (matches.Length != 1) throw new CorpusException("Orphan/ambiguous sidecar");
                string prefix = matches[0], suffix = name[(prefix.Length + 1)..];
                int dot = suffix.IndexOf('.');
                if (dot < 1) throw new CorpusException("Missing sidecar suffix");
                string column = suffix[..dot];
                if (!columns.Contains(column) || keys.Contains(column) || !targets.Add(prefix + "." + column))
                    throw new CorpusException("Invalid/duplicate sidecar column");
                string content = ReadUtf8(file);
                rows[prefix][column] = content.Length == 0 ? null : content;
            }
        }
        foreach (var row in rows.Values)
            if (columns.Any(c => !row.ContainsKey(c))) throw new CorpusException("Omitted required field");
        return rows.Values.ToArray();
    }

    static string EncodeKey(string key)
    {
        string result = string.Concat(key.EnumerateRunes().Where(r => Rune.IsLetter(r) || Rune.GetUnicodeCategory(r) == UnicodeCategory.DecimalDigitNumber));
        return result.Length == 0 ? throw new CorpusException("Empty encoded key") : result;
    }

    static string ReadUtf8(string path)
    {
        // StreamReader BOM autodetection would silently admit UTF-16, outside TSV+.
        string value = Utf8.GetString(File.ReadAllBytes(path));
        return value.StartsWith('\uFEFF') ? value[1..] : value;
    }

    public static void NoLink(string path)
    {
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) throw new CorpusException("Resource links are not allowed");
    }
}
