using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace Minyunstories.Kanban
{
    public class KanbanException : Exception
    {
        public readonly HttpStatusCode? Status;

        public KanbanException(string message, HttpStatusCode? status = null) : base(message)
        {
            Status = status;
        }
    }

    /// <summary>
    /// Reads and writes the app's records in its GitHub repository (the same one the app syncs to).
    /// A change touches one record: its file is read fresh, the record changed and stamped, and the
    /// file written with the hash it had. If the file changed in the meantime, it is read again.
    /// </summary>
    public class KanbanRepository
    {
        const int Attempts = 4;
        static readonly HttpClient Http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };

        readonly string repository;
        readonly string token;
        readonly string apiBase;
        string branch;
        /// <summary>Blob hash of every record file at the last load or write.</summary>
        readonly Dictionary<string, string> shas = new Dictionary<string, string>();
        readonly Dictionary<string, List<JObject>> blobCache = new Dictionary<string, List<JObject>>();

        public KanbanData Data { get; private set; } = new KanbanData();

        public KanbanRepository(string repository, string token, string apiBase = "https://api.github.com")
        {
            this.apiBase = apiBase.TrimEnd('/');
            this.repository = (repository ?? "").Trim().Trim('/');
            this.token = (token ?? "").Trim();
        }

        public string Repository => repository;

        async Task<JToken> Send(HttpMethod method, string path, JObject body = null)
        {
            using (var request = new HttpRequestMessage(method, apiBase + path))
            {
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
                request.Headers.UserAgent.Add(new ProductInfoHeaderValue("Kanban-Unity", "1.0"));
                request.Headers.Add("X-GitHub-Api-Version", "2022-11-28");
                request.Headers.CacheControl = new CacheControlHeaderValue { NoCache = true };
                if (body != null) request.Content = new StringContent(body.ToString(Newtonsoft.Json.Formatting.None), Encoding.UTF8, "application/json");
                HttpResponseMessage response;
                try
                {
                    response = await Http.SendAsync(request);
                }
                catch (Exception error) when (error is HttpRequestException || error is TaskCanceledException)
                {
                    throw new KanbanException("GitHub ist nicht erreichbar. Bist du online?");
                }
                using (response)
                {
                    var text = await response.Content.ReadAsStringAsync();
                    if (response.IsSuccessStatusCode) return string.IsNullOrEmpty(text) ? null : JToken.Parse(text);
                    switch (response.StatusCode)
                    {
                        case HttpStatusCode.Unauthorized:
                            throw new KanbanException("Der Token ist ungültig oder abgelaufen.", response.StatusCode);
                        case HttpStatusCode.Forbidden:
                            throw new KanbanException(text.Contains("rate limit") ? "GitHub bremst gerade (zu viele Anfragen). Versuch es in ein paar Minuten." : "Der Token darf dieses Repository nicht lesen oder schreiben (Contents: Read and write).", response.StatusCode);
                        case HttpStatusCode.NotFound:
                            throw new KanbanException($"Repository „{repository}“ nicht gefunden, oder der Token hat keinen Zugriff darauf.", response.StatusCode);
                        default:
                            throw new KanbanException($"GitHub antwortet mit {(int)response.StatusCode}.", response.StatusCode);
                    }
                }
            }
        }

        static string Escape(string path) => string.Join("/", path.Split('/').Select(Uri.EscapeDataString));

        async Task<Dictionary<string, string>> RecordFiles()
        {
            if (branch == null)
                branch = (await Send(HttpMethod.Get, $"/repos/{repository}"))?.Value<string>("default_branch") ?? "main";
            JToken tree;
            try
            {
                tree = await Send(HttpMethod.Get, $"/repos/{repository}/git/trees/{Uri.EscapeDataString(branch)}?recursive=1");
            }
            catch (KanbanException error) when (error.Status == HttpStatusCode.NotFound || error.Status == (HttpStatusCode)409)
            {
                throw new KanbanException("Das Repository ist leer. Verbinde es zuerst in der Kanban-App (Einstellungen → Synchronisation).");
            }
            var files = new Dictionary<string, string>();
            var marked = false;
            foreach (var entry in tree["tree"].OfType<JObject>())
            {
                var path = entry.Value<string>("path");
                if (path == KanbanFiles.Marker) marked = true;
                if (entry.Value<string>("type") == "blob" && KanbanFiles.IsRecordFile(path)) files[path] = entry.Value<string>("sha");
            }
            if (!marked) throw new KanbanException("In diesem Repository liegen keine Kanban-Daten. Verbinde es zuerst in der Kanban-App.");
            return files;
        }

        async Task<List<JObject>> ReadBlob(string sha)
        {
            if (blobCache.TryGetValue(sha, out var cached)) return cached.Select(r => (JObject)r.DeepClone()).ToList();
            var blob = await Send(HttpMethod.Get, $"/repos/{repository}/git/blobs/{sha}");
            var text = Encoding.UTF8.GetString(Convert.FromBase64String(blob.Value<string>("content").Replace("\n", "")));
            var records = KanbanFiles.Parse(text);
            blobCache[sha] = records.Select(r => (JObject)r.DeepClone()).ToList();
            return records;
        }

        /// <summary>Reads all boards, lists and cards. Files that did not change are not downloaded again.</summary>
        public async Task<KanbanData> Load()
        {
            var files = await RecordFiles();
            var data = new KanbanData();
            foreach (var pair in files.OrderBy(p => p.Key, StringComparer.Ordinal))
            {
                List<JObject> records;
                try
                {
                    records = await ReadBlob(pair.Value);
                }
                catch (Exception error) when (error is FormatException || error is Newtonsoft.Json.JsonException)
                {
                    continue; // The app skips unreadable files, too.
                }
                data.Add(pair.Key, records);
            }
            shas.Clear();
            foreach (var pair in files) shas[pair.Key] = pair.Value;
            Data = data;
            return data;
        }

        /// <summary>
        /// Changes one record (or makes it, when change gets null) in its file and writes the file.
        /// change gets a copy of the newest version and returns the new record (updatedAt is set here).
        /// </summary>
        public async Task<JObject> Change(string path, string id, Func<JObject, JObject> change, string message)
        {
            for (var attempt = 1; ; attempt++)
            {
                shas.TryGetValue(path, out var sha);
                var records = sha != null ? await ReadBlob(sha) : new List<JObject>();
                var index = records.FindIndex(r => r.Value<string>("id") == id);
                var old = index >= 0 ? records[index] : null;
                var next = change(old == null ? null : (JObject)old.DeepClone());
                if (next == null) return old;
                next["id"] = id;
                next["updatedAt"] = KanbanTime.After(old?.Value<string>("updatedAt"));
                if (index >= 0) records[index] = next;
                else records.Add(next);
                var body = new JObject
                {
                    ["message"] = message,
                    ["content"] = Convert.ToBase64String(Encoding.UTF8.GetBytes(KanbanFiles.Write(records))),
                    ["branch"] = branch,
                };
                if (sha != null) body["sha"] = sha;
                try
                {
                    var result = await Send(HttpMethod.Put, $"/repos/{repository}/contents/{Escape(path)}", body);
                    var newSha = result?["content"]?.Value<string>("sha");
                    if (newSha != null)
                    {
                        shas[path] = newSha;
                        blobCache[newSha] = records.Select(r => (JObject)r.DeepClone()).ToList();
                    }
                    Data.Add(path, new[] { next });
                    return next;
                }
                catch (KanbanException error) when ((error.Status == HttpStatusCode.Conflict || (int?)error.Status == 422) && attempt < Attempts)
                {
                    // Someone (the app) wrote in the meantime: read the file again and repeat the change on it.
                    var files = await RecordFiles();
                    shas.Clear();
                    foreach (var pair in files) shas[pair.Key] = pair.Value;
                }
            }
        }

        public Task<JObject> ChangeCard(JObject card, Action<JObject> change, string message)
        {
            var id = card.Value<string>("id");
            var path = Data.CardFile.TryGetValue(id, out var known) ? known : KanbanFiles.CardPath(card.Value<string>("createdAt"));
            return Change(path, id, current =>
            {
                if (current == null || !KanbanData.Live(current)) return null; // Deleted in the meantime.
                change(current);
                return current;
            }, message);
        }

        public Task<JObject> AddCard(JObject card)
        {
            var createdAt = card.Value<string>("createdAt");
            return Change(KanbanFiles.CardPath(createdAt), card.Value<string>("id"), current => current ?? (JObject)card.DeepClone(), $"Kanban (Unity): Karte „{card.Value<string>("title")}“");
        }
    }
}
