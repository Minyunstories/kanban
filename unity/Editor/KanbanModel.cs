using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Minyunstories.Kanban
{
    /// <summary>
    /// The files the Kanban app keeps in its GitHub repository. Every file is a JSON array of records;
    /// each record has an id and an updatedAt (ISO time). A deleted record stays as { deleted: true }.
    /// When two places change the same record, the newer updatedAt wins. That is why the editor can
    /// change one record and write its file, and the app takes it over like a change from another device.
    /// </summary>
    public static class KanbanFiles
    {
        public const string Marker = "kanban/.minyunkanban.json";
        public const string Groups = "kanban/gruppen.json";
        public const string Boards = "kanban/boards.json";
        public const string Lists = "kanban/listen.json";
        static readonly Regex CardFile = new Regex(@"^kanban/karten/\d{4}-\d{2}\.json$");

        public static bool IsCardFile(string path) => CardFile.IsMatch(path);

        public static bool IsRecordFile(string path) => path == Groups || path == Boards || path == Lists || IsCardFile(path);

        /// <summary>Cards live in the file of the month they were made in.</summary>
        public static string CardPath(string createdAt) =>
            createdAt != null && Regex.IsMatch(createdAt, @"^\d{4}-\d{2}") ? $"kanban/karten/{createdAt.Substring(0, 7)}.json" : "kanban/karten/0000-00.json";

        /// <summary>Reads a record file. Entries without id or updatedAt are left out.</summary>
        public static List<JObject> Parse(string text)
        {
            var result = new List<JObject>();
            var settings = new JsonLoadSettings { DuplicatePropertyNameHandling = DuplicatePropertyNameHandling.Replace };
            JToken parsed;
            using (var reader = new JsonTextReader(new System.IO.StringReader(text)) { DateParseHandling = DateParseHandling.None, FloatParseHandling = FloatParseHandling.Double })
                parsed = JToken.ReadFrom(reader, settings);
            if (!(parsed is JArray array)) throw new FormatException("Keine Liste von Einträgen.");
            foreach (var item in array)
                if (item is JObject record && record.Value<string>("id") is string id && id != "" && record["updatedAt"]?.Type == JTokenType.String)
                    result.Add(record);
            return result;
        }

        /// <summary>The file text the app writes: one record per line, sorted by id, keys sorted.</summary>
        public static string Write(IEnumerable<JObject> records)
        {
            var sorted = records.OrderBy(r => r.Value<string>("id"), StringComparer.Ordinal).ToList();
            if (sorted.Count == 0) return "[]\n";
            return "[\n" + string.Join(",\n", sorted.Select(r => "  " + StableJson(r))) + "\n]\n";
        }

        /// <summary>JSON with sorted keys, like the app's stableJson.</summary>
        public static string StableJson(JToken token)
        {
            var builder = new StringBuilder();
            WriteStable(token, builder);
            return builder.ToString();
        }

        static void WriteStable(JToken token, StringBuilder builder)
        {
            switch (token)
            {
                case JObject obj:
                    builder.Append('{');
                    var first = true;
                    foreach (var property in obj.Properties().Where(p => p.Value.Type != JTokenType.Undefined).OrderBy(p => p.Name, StringComparer.Ordinal))
                    {
                        if (!first) builder.Append(',');
                        first = false;
                        builder.Append(JsonConvert.ToString(property.Name));
                        builder.Append(':');
                        WriteStable(property.Value, builder);
                    }
                    builder.Append('}');
                    break;
                case JArray array:
                    builder.Append('[');
                    for (var i = 0; i < array.Count; i++)
                    {
                        if (i > 0) builder.Append(',');
                        WriteStable(array[i], builder);
                    }
                    builder.Append(']');
                    break;
                case JValue value when value.Type == JTokenType.Float:
                    builder.Append(Number(value.Value<double>()));
                    break;
                default:
                    builder.Append(token.ToString(Formatting.None));
                    break;
            }
        }

        /// <summary>Numbers as JavaScript prints them (1 not 1.0).</summary>
        static string Number(double value)
        {
            if (value == Math.Floor(value) && Math.Abs(value) < 1e15) return ((long)value).ToString(CultureInfo.InvariantCulture);
            var text = value.ToString("R", CultureInfo.InvariantCulture);
            var e = text.IndexOf('E');
            if (e < 0) return text;
            // 1E-07 → 1e-7, as JavaScript writes it.
            var exponent = int.Parse(text.Substring(e + 1), CultureInfo.InvariantCulture);
            return text.Substring(0, e) + "e" + (exponent < 0 ? "-" : "+") + Math.Abs(exponent).ToString(CultureInfo.InvariantCulture);
        }
    }

    /// <summary>Times as the app writes them: ISO with milliseconds, always later than the one before.</summary>
    public static class KanbanTime
    {
        public static string Iso(DateTime utc) => utc.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

        public static string Now() => Iso(DateTime.UtcNow);

        public static string After(string previous)
        {
            var now = DateTime.UtcNow;
            if (previous != null && DateTime.TryParse(previous, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var before) && before >= now)
                now = before.AddMilliseconds(1);
            return Iso(now);
        }
    }

    public class KanbanLabel
    {
        public string Id, Name, Color;
    }

    /// <summary>All records of the repository, deleted ones included, and where each card is stored.</summary>
    public class KanbanData
    {
        public readonly Dictionary<string, JObject> Groups = new Dictionary<string, JObject>();
        public readonly Dictionary<string, JObject> Boards = new Dictionary<string, JObject>();
        public readonly Dictionary<string, JObject> Lists = new Dictionary<string, JObject>();
        public readonly Dictionary<string, JObject> Cards = new Dictionary<string, JObject>();
        public readonly Dictionary<string, string> CardFile = new Dictionary<string, string>();

        /// <summary>Adds the records of one file. A record found twice keeps its newer version.</summary>
        public void Add(string path, IEnumerable<JObject> records)
        {
            var store = path == KanbanFiles.Groups ? Groups : path == KanbanFiles.Boards ? Boards : path == KanbanFiles.Lists ? Lists : KanbanFiles.IsCardFile(path) ? Cards : null;
            if (store == null) return;
            foreach (var record in records)
            {
                var id = record.Value<string>("id");
                if (store.TryGetValue(id, out var known) && string.CompareOrdinal(known.Value<string>("updatedAt"), record.Value<string>("updatedAt")) >= 0) continue;
                store[id] = record;
                if (store == Cards) CardFile[id] = path;
            }
        }

        public static bool Live(JObject record) => record != null && record.Value<bool?>("deleted") != true;

        public static double Order(JObject record) => record.Value<double?>("order") ?? 0;

        public IEnumerable<JObject> LiveGroups() => Groups.Values.Where(Live).OrderBy(Order);

        /// <summary>Boards that are not templates, by group and then order.</summary>
        public IEnumerable<JObject> LiveBoards() => Boards.Values.Where(b => Live(b) && b.Value<bool?>("template") != true).OrderBy(Order);

        public IEnumerable<JObject> ListsOf(string boardId) => Lists.Values.Where(l => Live(l) && l.Value<string>("boardId") == boardId).OrderBy(Order);

        /// <summary>The open (not archived) cards of a list, in order.</summary>
        public IEnumerable<JObject> CardsOf(string listId) =>
            Cards.Values.Where(c => Live(c) && c.Value<string>("listId") == listId && c.Value<bool?>("archived") != true).OrderBy(Order);

        public List<KanbanLabel> LabelsOf(JObject board)
        {
            var result = new List<KanbanLabel>();
            if (board?["labels"] is JArray labels)
                foreach (var label in labels.OfType<JObject>())
                    result.Add(new KanbanLabel { Id = label.Value<string>("id"), Name = label.Value<string>("name") ?? "", Color = label.Value<string>("color") ?? "#a3b1c2" });
            return result;
        }

        /// <summary>The board an import of this project made, e.g. "github:Minyunstories/MyGame".</summary>
        public JObject BoardWithImportKey(string key) =>
            key == null ? null : LiveBoards().FirstOrDefault(b => string.Equals(b.Value<string>("importKey"), key, StringComparison.OrdinalIgnoreCase));

        /// <summary>A place between two neighbours, like the app's orderAt.</summary>
        public static double OrderBetween(JObject before, JObject after)
        {
            if (before == null && after == null) return 1;
            if (before == null) return Order(after) - 1;
            if (after == null) return Order(before) + 1;
            return (Order(before) + Order(after)) / 2;
        }
    }

    public static class KanbanIds
    {
        /// <summary>The same kind of id the app makes (a UUID).</summary>
        public static string New() => Guid.NewGuid().ToString();
    }
}
