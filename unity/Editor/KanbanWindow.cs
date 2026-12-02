using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using UnityEditor;
using UnityEditor.UIElements;
using UnityEngine;
using UnityEngine.UIElements;

namespace Minyunstories.Kanban
{
    /// <summary>
    /// A dockable window with one board of the Kanban app: lists, cards, and a side panel to change a card.
    /// Window ▸ Kanban. Data comes from the app's GitHub repository (see KanbanRepository).
    /// </summary>
    public class KanbanWindow : EditorWindow
    {
        const string AppUrl = "https://minyunstories.github.io/kanban/";
        const string PrefRepository = "Minyunstories.Kanban.Repository";
        const string PrefToken = "Minyunstories.Kanban.Token";
        static string PrefBoard => "Minyunstories.Kanban.Board." + Application.dataPath;

        static readonly Color Panel = Hex("#151a21");
        static readonly Color Column = Hex("#1d232c");
        static readonly Color CardColor = Hex("#2a313c");
        static readonly Color CardHover = Hex("#323a47");
        static readonly Color Text = Hex("#e8edf3");
        static readonly Color Muted = Hex("#9aa6b5");
        static readonly Color Accent = Hex("#a594ff");
        static readonly Color Late = Hex("#ff6b6b");
        static readonly Color Soon = Hex("#f2c14e");
        static readonly Color Ok = Hex("#3ddc97");
        static readonly string[] PriorityNames = { "Keine", "Hoch", "Mittel", "Niedrig" };
        static readonly Color[] PriorityColors = { Color.clear, Hex("#ff6b6b"), Hex("#f2c14e"), Hex("#5aa9ff") };

        KanbanRepository repository;
        string boardId;
        string openCardId;
        bool loading;
        bool showSettings;
        double lastLoad = -1000;
        Task queue = Task.CompletedTask;

        Label status;
        ToolbarMenu boardMenu;
        VisualElement content;

        // Dragging a card.
        string dragId;
        Vector2 dragStart;
        bool dragging;
        VisualElement ghost;
        VisualElement dropLine;
        (string listId, int index)? dropTarget;

        [MenuItem("Window/Kanban")]
        public static void Open()
        {
            var window = GetWindow<KanbanWindow>("Kanban", true, typeof(SceneView));
            window.minSize = new Vector2(360, 240);
            window.Show();
        }

        static Color Hex(string hex) => ColorUtility.TryParseHtmlString(hex, out var color) ? color : Color.gray;

        void OnEnable()
        {
            titleContent = new GUIContent("Kanban");
            boardId = EditorPrefs.GetString(PrefBoard, null);
        }

        void OnFocus()
        {
            // Back from the app or another window: fetch what changed, at most every 20 seconds.
            if (repository != null && !loading && EditorApplication.timeSinceStartup - lastLoad > 20) _ = Reload();
        }

        public void CreateGUI()
        {
            var root = rootVisualElement;
            root.style.backgroundColor = Panel;
            root.style.color = Text;

            var toolbar = new Toolbar();
            boardMenu = new ToolbarMenu { text = "Board" };
            boardMenu.style.minWidth = 160;
            toolbar.Add(boardMenu);
            toolbar.Add(new ToolbarButton(() => _ = Reload()) { text = "Aktualisieren", tooltip = "Neu laden (geschieht auch, wenn du ins Fenster zurückkommst)" });
            toolbar.Add(new ToolbarSpacer { flex = true });
            status = new Label { style = { unityTextAlign = TextAnchor.MiddleRight, marginRight = 6, color = Muted, overflow = Overflow.Hidden } };
            toolbar.Add(status);
            toolbar.Add(new ToolbarButton(OpenInBrowser) { text = "Im Browser", tooltip = "Board in der Kanban-App öffnen" });
            toolbar.Add(new ToolbarButton(() =>
            {
                showSettings = !showSettings;
                Rebuild();
            }) { text = "Einstellungen" });
            root.Add(toolbar);

            content = new VisualElement { style = { flexGrow = 1, flexDirection = FlexDirection.Row } };
            root.Add(content);

            var repo = EditorPrefs.GetString(PrefRepository, "");
            var token = EditorPrefs.GetString(PrefToken, "");
            if (repo != "" && token != "")
            {
                repository = new KanbanRepository(repo, token);
                _ = Reload();
            }
            else showSettings = true;
            Rebuild();
        }

        // ───────────── Loading and saving ─────────────

        async Task Reload()
        {
            if (repository == null || loading) return;
            loading = true;
            SetStatus("Lädt …");
            try
            {
                var data = await repository.Load();
                lastLoad = EditorApplication.timeSinceStartup;
                if (boardId == null || !data.Boards.TryGetValue(boardId, out var board) || !KanbanData.Live(board))
                {
                    var guess = data.BoardWithImportKey(ProjectKey()) ?? data.LiveBoards().FirstOrDefault(b => b.Value<bool?>("starred") == true) ?? data.LiveBoards().FirstOrDefault();
                    boardId = guess?.Value<string>("id");
                }
                SetStatus("Stand " + DateTime.Now.ToString("HH:mm", CultureInfo.InvariantCulture));
            }
            catch (KanbanException error)
            {
                SetStatus(error.Message, true);
            }
            catch (Exception error)
            {
                Debug.LogException(error);
                SetStatus("Laden fehlgeschlagen: " + error.Message, true);
            }
            finally
            {
                loading = false;
            }
            Rebuild();
        }

        /// <summary>Saves one after the other, so two quick changes do not race.</summary>
        void Enqueue(Func<Task> work) => queue = After(queue, work);

        static async Task After(Task previous, Func<Task> work)
        {
            try
            {
                await previous;
            }
            catch
            {
                // Reported by the work itself.
            }
            await work();
        }

        /// <summary>Shows the change at once, then writes it to the repository.</summary>
        void EditCard(JObject card, Action<JObject> change, string message)
        {
            var id = card.Value<string>("id");
            var preview = (JObject)card.DeepClone();
            change(preview);
            repository.Data.Cards[id] = preview;
            Rebuild();
            Enqueue(async () =>
            {
                SetStatus("Speichert …");
                try
                {
                    await repository.ChangeCard(card, change, message);
                    SetStatus("Gespeichert " + DateTime.Now.ToString("HH:mm", CultureInfo.InvariantCulture));
                }
                catch (Exception error)
                {
                    SetStatus(error is KanbanException ? error.Message : "Speichern fehlgeschlagen: " + error.Message, true);
                    if (!(error is KanbanException)) Debug.LogException(error);
                    repository.Data.Cards[id] = card;
                }
                Rebuild();
            });
        }

        void AddCard(string listId, string title)
        {
            title = title.Trim();
            if (title == "" || repository == null) return;
            var last = repository.Data.CardsOf(listId).LastOrDefault();
            var now = KanbanTime.Now();
            var card = new JObject
            {
                ["id"] = KanbanIds.New(),
                ["createdAt"] = now,
                ["boardId"] = boardId,
                ["listId"] = listId,
                ["title"] = title,
                ["order"] = KanbanData.OrderBetween(last, null),
                ["updatedAt"] = now,
            };
            var id = card.Value<string>("id");
            repository.Data.Cards[id] = card;
            repository.Data.CardFile[id] = KanbanFiles.CardPath(now);
            Rebuild();
            Enqueue(async () =>
            {
                SetStatus("Speichert …");
                try
                {
                    await repository.AddCard(card);
                    SetStatus("Gespeichert " + DateTime.Now.ToString("HH:mm", CultureInfo.InvariantCulture));
                }
                catch (Exception error)
                {
                    SetStatus(error is KanbanException ? error.Message : "Speichern fehlgeschlagen: " + error.Message, true);
                    repository.Data.Cards.Remove(id);
                }
                Rebuild();
            });
        }

        void MoveCard(JObject card, string listId, int index)
        {
            var others = repository.Data.CardsOf(listId).Where(c => c.Value<string>("id") != card.Value<string>("id")).ToList();
            index = Mathf.Clamp(index, 0, others.Count);
            var order = KanbanData.OrderBetween(index > 0 ? others[index - 1] : null, index < others.Count ? others[index] : null);
            if (card.Value<string>("listId") == listId && Math.Abs(KanbanData.Order(card) - order) < 1e-12) return;
            EditCard(card, c =>
            {
                c["listId"] = listId;
                c["order"] = order;
            }, $"Kanban (Unity): „{card.Value<string>("title")}“ verschoben");
        }

        // ───────────── Building the view ─────────────

        void SetStatus(string text, bool error = false)
        {
            if (status == null) return;
            status.text = text;
            status.tooltip = text;
            status.style.color = error ? Late : Muted;
        }

        bool rebuilding;
        bool rebuildAgain;

        void Rebuild()
        {
            if (content == null) return;
            // Clearing can blur a field, and a blurred field may save and ask for a rebuild.
            if (rebuilding)
            {
                rebuildAgain = true;
                return;
            }
            rebuilding = true;
            try
            {
                do
                {
                    rebuildAgain = false;
                    Build();
                } while (rebuildAgain);
            }
            finally
            {
                rebuilding = false;
            }
        }

        void Build()
        {
            content.Clear();
            ghost = null;
            dropLine = null;
            BuildBoardMenu();
            if (showSettings || repository == null)
            {
                content.Add(Settings());
                return;
            }
            var data = repository.Data;
            if (boardId == null || !data.Boards.TryGetValue(boardId, out var board) || !KanbanData.Live(board))
            {
                content.Add(Message(loading ? "Lädt …" : "Noch kein Board da. Leg in der Kanban-App eines an oder importiere den Stand eines Projekts."));
                return;
            }
            content.Add(BoardView(board));
            if (openCardId != null && data.Cards.TryGetValue(openCardId, out var card) && KanbanData.Live(card) && card.Value<string>("boardId") == boardId)
                content.Add(CardPanel(board, card));
            else openCardId = null;
        }

        void BuildBoardMenu()
        {
            if (boardMenu == null) return;
            var menu = boardMenu.menu;
            while (menu.MenuItems().Count > 0) menu.RemoveItemAt(0);
            if (repository == null)
            {
                boardMenu.text = "Board";
                return;
            }
            var data = repository.Data;
            var groups = data.LiveGroups().ToList();
            var boards = data.LiveBoards().ToList();
            foreach (var board in boards.Where(b => b.Value<bool?>("starred") == true))
                AddBoardItem(menu, "★ " + board.Value<string>("name"), board);
            foreach (var group in groups)
                foreach (var board in boards.Where(b => b.Value<string>("groupId") == group.Value<string>("id")))
                    AddBoardItem(menu, MenuText(group.Value<string>("name")) + "/" + MenuText(board.Value<string>("name")), board);
            var groupIds = new HashSet<string>(groups.Select(g => g.Value<string>("id")));
            foreach (var board in boards.Where(b => b.Value<string>("groupId") == null || !groupIds.Contains(b.Value<string>("groupId"))))
                AddBoardItem(menu, MenuText(board.Value<string>("name")), board);
            boardMenu.text = boardId != null && data.Boards.TryGetValue(boardId, out var current) ? current.Value<string>("name") : "Board wählen";
        }

        static string MenuText(string text) => (text ?? "").Replace("/", "∕");

        void AddBoardItem(DropdownMenu menu, string path, JObject board)
        {
            var id = board.Value<string>("id");
            menu.AppendAction(path, _ =>
            {
                boardId = id;
                openCardId = null;
                showSettings = false;
                EditorPrefs.SetString(PrefBoard, id);
                Rebuild();
            }, _ => id == boardId ? DropdownMenuAction.Status.Checked : DropdownMenuAction.Status.Normal);
        }

        static VisualElement Message(string text)
        {
            var label = new Label(text) { style = { whiteSpace = WhiteSpace.Normal, color = Muted, marginLeft = 16, marginTop = 16, marginRight = 16, fontSize = 13 } };
            return label;
        }

        static void Round(VisualElement element, float radius)
        {
            element.style.borderTopLeftRadius = radius;
            element.style.borderTopRightRadius = radius;
            element.style.borderBottomLeftRadius = radius;
            element.style.borderBottomRightRadius = radius;
        }

        static void Pad(VisualElement element, float vertical, float horizontal)
        {
            element.style.paddingTop = vertical;
            element.style.paddingBottom = vertical;
            element.style.paddingLeft = horizontal;
            element.style.paddingRight = horizontal;
        }

        VisualElement BoardView(JObject board)
        {
            var data = repository.Data;
            var labels = data.LabelsOf(board).ToDictionary(l => l.Id);
            var scroll = new ScrollView(ScrollViewMode.VerticalAndHorizontal) { style = { flexGrow = 1, flexShrink = 1, minWidth = 0, backgroundColor = Hex(board.Value<string>("color") ?? "#2f6fb3") } };
            scroll.contentContainer.style.flexDirection = FlexDirection.Row;
            scroll.contentContainer.style.alignItems = Align.FlexStart;
            Pad(scroll.contentContainer, 10, 10);
            foreach (var list in data.ListsOf(board.Value<string>("id")))
                scroll.Add(ListColumn(list, labels));
            if (scroll.contentContainer.childCount == 0) scroll.Add(Message("Dieses Board hat noch keine Listen."));
            return scroll;
        }

        VisualElement ListColumn(JObject list, Dictionary<string, KanbanLabel> labels)
        {
            var listId = list.Value<string>("id");
            var cards = repository.Data.CardsOf(listId).ToList();
            var collapsed = list.Value<bool?>("collapsed") == true;
            var column = new VisualElement { name = "list", userData = listId };
            column.style.width = collapsed ? 150 : 264;
            column.style.flexShrink = 0;
            column.style.marginRight = 10;
            column.style.backgroundColor = Column;
            Round(column, 10);
            Pad(column, 8, 8);

            var head = new VisualElement { style = { flexDirection = FlexDirection.Row, alignItems = Align.Center, marginBottom = 6 } };
            head.Add(new Label(list.Value<string>("name")) { style = { unityFontStyleAndWeight = FontStyle.Bold, flexGrow = 1, fontSize = 13, color = Text, whiteSpace = WhiteSpace.Normal } });
            var limit = list.Value<int?>("limit");
            var count = new Label(limit.HasValue ? $"{cards.Count}/{limit}" : cards.Count.ToString()) { style = { color = limit.HasValue && cards.Count > limit ? Late : Muted, fontSize = 11 } };
            head.Add(count);
            column.Add(head);
            if (collapsed)
            {
                column.Add(new Label("eingeklappt") { style = { color = Muted, fontSize = 11 } });
                return column;
            }

            var cardBox = new VisualElement { name = "cards", userData = listId, style = { minHeight = 8 } };
            foreach (var card in cards) cardBox.Add(CardTile(card, labels));
            column.Add(cardBox);

            var add = new TextField { tooltip = "Neue Karte: Titel eingeben und Enter drücken" };
            add.style.marginTop = 4;
            add.style.marginLeft = 0;
            add.style.marginRight = 0;
            SetPlaceholder(add, "+ Karte hinzufügen");
            add.RegisterCallback<KeyDownEvent>(e =>
            {
                if (e.keyCode != KeyCode.Return && e.keyCode != KeyCode.KeypadEnter) return;
                var title = add.value;
                add.SetValueWithoutNotify("");
                AddCard(listId, title);
                // Stay in the field for the next card.
                rootVisualElement.schedule.Execute(() => FindAddField(listId)?.Focus());
            }, TrickleDown.TrickleDown);
            add.name = "add-" + listId;
            column.Add(add);
            return column;
        }

        TextField FindAddField(string listId) => rootVisualElement.Q<TextField>("add-" + listId);

        /// <summary>A grey hint in an empty text field (UI Toolkit has none before Unity 2023).</summary>
        static void SetPlaceholder(TextField field, string hint)
        {
            var label = new Label(hint) { pickingMode = PickingMode.Ignore, style = { position = Position.Absolute, left = 6, top = 2, color = Muted, fontSize = 12 } };
            field.Add(label);
            var focused = false;
            void Update() => label.style.display = string.IsNullOrEmpty(field.value) && !focused ? DisplayStyle.Flex : DisplayStyle.None;
            field.RegisterValueChangedCallback(_ => Update());
            field.RegisterCallback<FocusInEvent>(_ =>
            {
                focused = true;
                Update();
            });
            field.RegisterCallback<FocusOutEvent>(_ =>
            {
                focused = false;
                Update();
            });
        }

        VisualElement CardTile(JObject card, Dictionary<string, KanbanLabel> labels)
        {
            var id = card.Value<string>("id");
            var tile = new VisualElement { name = "card", userData = id };
            tile.style.backgroundColor = id == openCardId ? CardHover : CardColor;
            tile.style.marginBottom = 6;
            Round(tile, 7);
            Pad(tile, 6, 8);
            var priority = card.Value<int?>("priority") ?? 0;
            if (priority >= 1 && priority <= 3)
            {
                tile.style.borderLeftWidth = 3;
                tile.style.borderLeftColor = PriorityColors[priority];
            }
            if (id == openCardId)
            {
                tile.style.borderRightWidth = tile.style.borderTopWidth = tile.style.borderBottomWidth = 1;
                tile.style.borderRightColor = tile.style.borderTopColor = tile.style.borderBottomColor = Accent;
                if (priority == 0)
                {
                    tile.style.borderLeftWidth = 1;
                    tile.style.borderLeftColor = Accent;
                }
            }

            var chips = LabelChips(card, labels);
            if (chips != null) tile.Add(chips);
            tile.Add(new Label(card.Value<string>("title")) { style = { whiteSpace = WhiteSpace.Normal, fontSize = 12, color = Text } });
            var meta = new VisualElement { style = { flexDirection = FlexDirection.Row, flexWrap = Wrap.Wrap, marginTop = 2 } };
            var due = DueText(card, out var dueColor);
            if (due != null) meta.Add(Meta(due, dueColor));
            if (card["checklist"] is JArray checklist && checklist.Count > 0)
            {
                var done = checklist.Count(i => i.Value<bool?>("done") == true);
                meta.Add(Meta($"✓ {done}/{checklist.Count}", done == checklist.Count ? Ok : Muted));
            }
            if (!string.IsNullOrWhiteSpace(card.Value<string>("text"))) meta.Add(Meta("≡", Muted));
            if (card["images"] is JArray images && images.Count > 0) meta.Add(Meta(images.Count == 1 ? "1 Bild" : $"{images.Count} Bilder", Muted));
            if (meta.childCount > 0) tile.Add(meta);

            tile.RegisterCallback<MouseEnterEvent>(_ => tile.style.backgroundColor = CardHover);
            tile.RegisterCallback<MouseLeaveEvent>(_ => tile.style.backgroundColor = id == openCardId ? CardHover : CardColor);
            tile.RegisterCallback<PointerDownEvent>(e =>
            {
                if (e.button != 0) return;
                dragId = id;
                dragStart = e.position;
                dragging = false;
                tile.CapturePointer(e.pointerId);
                e.StopPropagation();
            });
            tile.RegisterCallback<PointerMoveEvent>(e =>
            {
                if (dragId != id || !tile.HasPointerCapture(e.pointerId)) return;
                if (!dragging && Vector2.Distance(dragStart, e.position) < 6) return;
                if (!dragging) StartDrag(card);
                DragTo(e.position);
            });
            tile.RegisterCallback<PointerUpEvent>(e =>
            {
                if (dragId != id) return;
                tile.ReleasePointer(e.pointerId);
                var wasDragging = dragging;
                var target = dropTarget;
                EndDrag();
                if (!wasDragging)
                {
                    openCardId = openCardId == id ? null : id;
                    Rebuild();
                }
                else if (target.HasValue) MoveCard(card, target.Value.listId, target.Value.index);
            });
            tile.RegisterCallback<PointerCaptureOutEvent>(_ =>
            {
                if (dragId == id && dragging) EndDrag();
            });
            return tile;
        }

        static VisualElement LabelChips(JObject card, Dictionary<string, KanbanLabel> labels)
        {
            if (!(card["labels"] is JArray ids) || ids.Count == 0) return null;
            var row = new VisualElement { style = { flexDirection = FlexDirection.Row, flexWrap = Wrap.Wrap, marginBottom = 3 } };
            foreach (var labelId in ids.Values<string>())
            {
                if (labelId == null || !labels.TryGetValue(labelId, out var label)) continue;
                var chip = new Label(label.Name) { style = { backgroundColor = Hex(label.Color), color = Hex("#10151c"), fontSize = 9, unityFontStyleAndWeight = FontStyle.Bold, marginRight = 3, marginBottom = 2, minWidth = 24, height = string.IsNullOrEmpty(label.Name) ? new StyleLength(6) : new StyleLength(StyleKeyword.Auto) } };
                Round(chip, 3);
                Pad(chip, 0, 4);
                row.Add(chip);
            }
            return row.childCount > 0 ? row : null;
        }

        static Label Meta(string text, Color color) => new Label(text) { style = { fontSize = 10, color = color, marginRight = 8 } };

        static string DueText(JObject card, out Color color)
        {
            color = Muted;
            var due = card.Value<string>("due");
            if (due == null || !DateTime.TryParseExact(due, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day)) return null;
            var text = day.ToString("ddd, d. MMM", CultureInfo.GetCultureInfo("de-DE"));
            var time = card.Value<string>("time");
            if (time != null) text += " " + time;
            if (card.Value<bool?>("done") == true)
            {
                color = Ok;
                return "✓ " + text;
            }
            var today = DateTime.Today;
            if (day < today) color = Late;
            else if (day == today) color = Soon;
            return text;
        }

        // ───────────── Dragging ─────────────

        void StartDrag(JObject card)
        {
            dragging = true;
            ghost = new Label(card.Value<string>("title"))
            {
                pickingMode = PickingMode.Ignore,
                style =
                {
                    position = Position.Absolute, width = 240, backgroundColor = CardHover, color = Text, fontSize = 12, whiteSpace = WhiteSpace.Normal, opacity = 0.9f,
                    borderLeftWidth = 2, borderRightWidth = 2, borderTopWidth = 2, borderBottomWidth = 2,
                    borderLeftColor = Accent, borderRightColor = Accent, borderTopColor = Accent, borderBottomColor = Accent,
                },
            };
            Round(ghost, 7);
            Pad(ghost, 6, 8);
            rootVisualElement.Add(ghost);
            dropLine = new VisualElement { pickingMode = PickingMode.Ignore, style = { height = 3, backgroundColor = Accent, marginBottom = 6 } };
            Round(dropLine, 2);
        }

        void DragTo(Vector2 position)
        {
            var local = rootVisualElement.WorldToLocal(position);
            ghost.style.left = local.x - 30;
            ghost.style.top = local.y - 12;
            dropLine.RemoveFromHierarchy();
            dropTarget = null;
            foreach (var box in rootVisualElement.Query<VisualElement>("cards").ToList())
            {
                var column = box.parent;
                if (!column.worldBound.Contains(position)) continue;
                var tiles = box.Children().Where(c => c.name == "card" && (string)c.userData != dragId).ToList();
                var index = tiles.FindIndex(t => position.y < t.worldBound.center.y);
                if (index < 0) index = tiles.Count;
                dropTarget = ((string)box.userData, index);
                var insertAt = index < tiles.Count ? box.IndexOf(tiles[index]) : box.childCount;
                box.Insert(insertAt, dropLine);
                break;
            }
        }

        void EndDrag()
        {
            ghost?.RemoveFromHierarchy();
            dropLine?.RemoveFromHierarchy();
            dragId = null;
            dragging = false;
            dropTarget = null;
        }

        // ───────────── The card panel ─────────────

        VisualElement CardPanel(JObject board, JObject card)
        {
            var data = repository.Data;
            var panel = new ScrollView(ScrollViewMode.Vertical) { style = { width = 330, flexShrink = 0, backgroundColor = Column, borderLeftWidth = 1, borderLeftColor = Hex("#2c3441") } };
            Pad(panel.contentContainer, 10, 12);
            var title = card.Value<string>("title");

            var head = new VisualElement { style = { flexDirection = FlexDirection.Row, alignItems = Align.Center, marginBottom = 6 } };
            head.Add(new Label("Karte") { style = { flexGrow = 1, color = Muted, fontSize = 11 } });
            head.Add(new Button(() =>
            {
                openCardId = null;
                Rebuild();
            }) { text = "×", tooltip = "Schließen" });
            panel.Add(head);

            var titleField = new TextField { value = title, multiline = true, style = { whiteSpace = WhiteSpace.Normal, unityFontStyleAndWeight = FontStyle.Bold, fontSize = 14 } };
            titleField.RegisterCallback<KeyDownEvent>(e =>
            {
                if (e.keyCode != KeyCode.Return && e.keyCode != KeyCode.KeypadEnter && e.character != '\n') return;
                e.StopImmediatePropagation();
                titleField.Blur();
            }, TrickleDown.TrickleDown);
            titleField.RegisterCallback<FocusOutEvent>(_ =>
            {
                var next = titleField.value.Trim();
                if (next != "" && next != title) EditCard(card, c => c["title"] = next, $"Kanban (Unity): Titel „{next}“");
            });
            panel.Add(titleField);

            var lists = data.ListsOf(boardId).ToList();
            var listNames = lists.Select(l => l.Value<string>("name")).ToList();
            var listIndex = lists.FindIndex(l => l.Value<string>("id") == card.Value<string>("listId"));
            var listField = new DropdownField("Liste", listNames, Math.Max(0, listIndex));
            listField.RegisterValueChangedCallback(e =>
            {
                var target = lists[listNames.IndexOf(e.newValue)];
                MoveCard(card, target.Value<string>("id"), int.MaxValue);
            });
            panel.Add(listField);

            var priority = card.Value<int?>("priority") ?? 0;
            var priorityField = new DropdownField("Priorität", PriorityNames.ToList(), priority >= 0 && priority <= 3 ? priority : 0);
            priorityField.RegisterValueChangedCallback(e =>
            {
                var value = Array.IndexOf(PriorityNames, e.newValue);
                EditCard(card, c =>
                {
                    if (value == 0) c.Remove("priority");
                    else c["priority"] = value;
                }, $"Kanban (Unity): Priorität für „{title}“");
            });
            panel.Add(priorityField);

            var dueRow = new VisualElement { style = { flexDirection = FlexDirection.Row, alignItems = Align.Center } };
            var dueField = new TextField("Fällig") { value = card.Value<string>("due") ?? "", tooltip = "JJJJ-MM-TT, leer = keine Deadline", style = { flexGrow = 1 } };
            dueField.RegisterCallback<FocusOutEvent>(_ =>
            {
                var value = dueField.value.Trim();
                if (value == (card.Value<string>("due") ?? "")) return;
                if (value != "" && !Regex.IsMatch(value, @"^\d{4}-\d{2}-\d{2}$"))
                {
                    SetStatus("Datum bitte als JJJJ-MM-TT, z. B. 2026-12-24.", true);
                    return;
                }
                EditCard(card, c =>
                {
                    if (value == "")
                    {
                        c.Remove("due");
                        c.Remove("time");
                        c.Remove("done");
                    }
                    else c["due"] = value;
                }, $"Kanban (Unity): Deadline für „{title}“");
            });
            dueRow.Add(dueField);
            var doneToggle = new Toggle("Erledigt") { value = card.Value<bool?>("done") == true, tooltip = "Deadline eingehalten" };
            doneToggle.SetEnabled(card.Value<string>("due") != null);
            doneToggle.labelElement.style.minWidth = 0;
            doneToggle.style.marginLeft = 8;
            doneToggle.RegisterValueChangedCallback(e => EditCard(card, c =>
            {
                if (e.newValue) c["done"] = true;
                else c.Remove("done");
            }, $"Kanban (Unity): „{title}“ {(e.newValue ? "erledigt" : "offen")}"));
            dueRow.Add(doneToggle);
            panel.Add(dueRow);

            var labels = data.LabelsOf(board);
            if (labels.Count > 0)
            {
                panel.Add(Caption("Labels"));
                var row = new VisualElement { style = { flexDirection = FlexDirection.Row, flexWrap = Wrap.Wrap } };
                var chosen = new HashSet<string>((card["labels"] as JArray)?.Values<string>() ?? Enumerable.Empty<string>());
                foreach (var label in labels)
                {
                    var on = chosen.Contains(label.Id);
                    var chip = new Button(() => EditCard(card, c =>
                    {
                        var ids = ((c["labels"] as JArray)?.Values<string>() ?? Enumerable.Empty<string>()).ToList();
                        if (on) ids.Remove(label.Id);
                        else ids.Add(label.Id);
                        if (ids.Count == 0) c.Remove("labels");
                        else c["labels"] = new JArray(ids);
                    }, $"Kanban (Unity): Labels für „{title}“")) { text = string.IsNullOrEmpty(label.Name) ? "   " : label.Name };
                    chip.style.backgroundColor = on ? Hex(label.Color) : Color.clear;
                    chip.style.color = on ? Hex("#10151c") : Hex(label.Color);
                    chip.style.borderLeftColor = chip.style.borderRightColor = chip.style.borderTopColor = chip.style.borderBottomColor = Hex(label.Color);
                    chip.style.fontSize = 11;
                    Round(chip, 10);
                    row.Add(chip);
                }
                panel.Add(row);
            }

            panel.Add(Caption("Beschreibung"));
            var text = new TextField { value = card.Value<string>("text") ?? "", multiline = true, style = { minHeight = 80, whiteSpace = WhiteSpace.Normal } };
            text.RegisterCallback<FocusOutEvent>(_ =>
            {
                var value = text.value.TrimEnd();
                if (value == (card.Value<string>("text") ?? "")) return;
                EditCard(card, c =>
                {
                    if (value.Trim() == "") c.Remove("text");
                    else c["text"] = value;
                }, $"Kanban (Unity): Beschreibung von „{title}“");
            });
            panel.Add(text);

            panel.Add(Caption("Checkliste"));
            var items = (card["checklist"] as JArray)?.OfType<JObject>().ToList() ?? new List<JObject>();
            foreach (var item in items)
            {
                var itemId = item.Value<string>("id");
                var toggle = new Toggle { text = " " + item.Value<string>("text"), value = item.Value<bool?>("done") == true };
                var toggleLabel = toggle.Q<Label>();
                if (toggleLabel != null) toggleLabel.style.whiteSpace = WhiteSpace.Normal;
                toggle.RegisterValueChangedCallback(e => EditCard(card, c =>
                {
                    var match = (c["checklist"] as JArray)?.OfType<JObject>().FirstOrDefault(i => i.Value<string>("id") == itemId);
                    if (match == null) return;
                    if (e.newValue) match["done"] = true;
                    else match.Remove("done");
                }, $"Kanban (Unity): Checkliste von „{title}“"));
                panel.Add(toggle);
            }
            var newItem = new TextField();
            SetPlaceholder(newItem, "+ Punkt hinzufügen");
            newItem.RegisterCallback<KeyDownEvent>(e =>
            {
                if (e.keyCode != KeyCode.Return && e.keyCode != KeyCode.KeypadEnter) return;
                var value = newItem.value.Trim();
                if (value == "") return;
                EditCard(card, c =>
                {
                    var list = c["checklist"] as JArray ?? new JArray();
                    list.Add(new JObject { ["id"] = KanbanIds.New(), ["text"] = value });
                    c["checklist"] = list;
                }, $"Kanban (Unity): Checkliste von „{title}“");
            }, TrickleDown.TrickleDown);
            panel.Add(newItem);

            var actions = new VisualElement { style = { flexDirection = FlexDirection.Row, marginTop = 12 } };
            actions.Add(new Button(() => Application.OpenURL($"{AppUrl}#/board/{boardId}?karte={card.Value<string>("id")}")) { text = "In der App öffnen", tooltip = "Für Bilder, Kopieren, Löschen und alles Weitere" });
            actions.Add(new Button(() =>
            {
                openCardId = null;
                EditCard(card, c => c["archived"] = true, $"Kanban (Unity): „{title}“ archiviert");
            }) { text = "Archivieren" });
            panel.Add(actions);

            var made = card.Value<string>("createdAt");
            if (card.Value<string>("importKey") != null)
                panel.Add(new Label("Aus einem Projekt-Export. Ein neuer Export überschreibt Titel, Text, Priorität, Deadline und Checkliste.") { style = { color = Muted, fontSize = 10, whiteSpace = WhiteSpace.Normal, marginTop = 10 } });
            if (made != null && DateTime.TryParse(made, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal, out var when))
                panel.Add(new Label("Angelegt am " + when.ToLocalTime().ToString("d. MMMM yyyy", CultureInfo.GetCultureInfo("de-DE"))) { style = { color = Muted, fontSize = 10, marginTop = 6 } });
            return panel;
        }

        static Label Caption(string text) => new Label(text) { style = { color = Muted, fontSize = 11, marginTop = 10, marginBottom = 2, marginLeft = 3 } };

        // ───────────── Settings ─────────────

        VisualElement Settings()
        {
            var box = new ScrollView(ScrollViewMode.Vertical) { style = { flexGrow = 1 } };
            Pad(box.contentContainer, 16, 18);
            box.contentContainer.style.maxWidth = 560;
            box.Add(new Label("Kanban verbinden") { style = { fontSize = 16, unityFontStyleAndWeight = FontStyle.Bold, marginBottom = 8 } });
            box.Add(Paragraph("Das Fenster liest und schreibt dasselbe GitHub-Repository wie die Kanban-App (dort unter Einstellungen → Synchronisation). Änderungen hier erscheinen in der App beim nächsten Abgleich, und umgekehrt nach „Aktualisieren“."));
            var repo = new TextField("Repository") { value = EditorPrefs.GetString(PrefRepository, ""), tooltip = "besitzer/name, wie in der App" };
            box.Add(repo);
            var token = new TextField("Token") { value = EditorPrefs.GetString(PrefToken, ""), isPasswordField = true };
            box.Add(token);
            box.Add(Paragraph("Token: GitHub → Settings → Developer settings → Fine-grained tokens. Nur dieses eine Repository auswählen, Berechtigung „Contents: Read and write“. Du kannst auch den Token aus der App nehmen. Er wird nur auf diesem Rechner gespeichert (EditorPrefs), nicht im Projekt."));
            var buttons = new VisualElement { style = { flexDirection = FlexDirection.Row, marginTop = 8 } };
            buttons.Add(new Button(() =>
            {
                var name = repo.value.Trim().Trim('/');
                var match = Regex.Match(name, @"github\.com/([^/]+/[^/.]+)");
                if (match.Success) name = match.Groups[1].Value;
                EditorPrefs.SetString(PrefRepository, name);
                EditorPrefs.SetString(PrefToken, token.value.Trim());
                if (name == "" || token.value.Trim() == "")
                {
                    SetStatus("Bitte Repository und Token eintragen.", true);
                    return;
                }
                repository = new KanbanRepository(name, token.value);
                showSettings = false;
                Rebuild();
                _ = Reload();
            }) { text = "Speichern und laden" });
            if (repository != null)
                buttons.Add(new Button(() =>
                {
                    showSettings = false;
                    Rebuild();
                }) { text = "Zurück zum Board" });
            box.Add(buttons);
            var key = ProjectKey();
            box.Add(Paragraph(key != null
                ? $"Dieses Unity-Projekt gehört zu {key}. Hast du dafür einen Projekt-Export importiert, öffnet sich automatisch dieses Board. Sonst wählst du oben eines; das Fenster merkt es sich für dieses Projekt."
                : "Wähle oben das Board für dieses Projekt; das Fenster merkt es sich."));
            return box;
        }

        static Label Paragraph(string text) => new Label(text) { style = { whiteSpace = WhiteSpace.Normal, color = Muted, marginTop = 6, marginBottom = 6 } };

        void OpenInBrowser() => Application.OpenURL(boardId != null && !showSettings ? $"{AppUrl}#/board/{boardId}" : AppUrl);

        /// <summary>„github:owner/repo“ from the project's git remote, the key a project export uses.</summary>
        static string ProjectKey()
        {
            try
            {
                var folder = new DirectoryInfo(Path.GetDirectoryName(Application.dataPath) ?? ".");
                for (var depth = 0; folder != null && depth < 4; depth++, folder = folder.Parent)
                {
                    var config = Path.Combine(folder.FullName, ".git", "config");
                    if (!File.Exists(config)) continue;
                    var match = Regex.Match(File.ReadAllText(config), @"url\s*=\s*\S*github\.com[:/]([^/\s]+/[^/\s]+?)(\.git)?\s*$", RegexOptions.Multiline);
                    return match.Success ? "github:" + match.Groups[1].Value : null;
                }
            }
            catch (Exception)
            {
                // Without a repository there is simply no guess.
            }
            return null;
        }
    }
}
