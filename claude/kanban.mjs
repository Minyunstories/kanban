#!/usr/bin/env node
// Kanban-API für Claude. Erzeugt aus src/api/ mit `npm run build:api`; nicht von Hand ändern.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
// src/sync/hash.ts
var encoder = new TextEncoder();
function toBytes(data) {
	return typeof data === "string" ? encoder.encode(data) : data;
}
// src/sync/github.ts
var GitHubError = class extends Error {
	kind;
	status;
	detail;
	constructor(kind, message, status, detail) {
		super(message);
		this.kind = kind;
		this.status = status;
		this.detail = detail;
		this.name = "GitHubError";
	}
};
function toBase64(bytes) {
	let binary = "";
	for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
	return btoa(binary);
}
function fromBase64(base64) {
	const binary = atob(base64.replace(/\s/g, ""));
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
	return bytes;
}
var README = `# Kanban

Dieses Repository enthält die Boards, Listen und Karten aus der Kanban-App. Die App schreibt und liest den Ordner \`kanban/\`.
Die Daten sind normales JSON, angehängte Bilder liegen in \`kanban/bilder/\`. Alles bleibt auch ohne die App lesbar.
`;
/**
* token '' sends no Authorization header (a proxy adds it, as in Claude's cloud sessions).
* branch skips asking GitHub for the default branch (that request lies outside /repos/<owner>/<repo>/).
*/
function createGitHubApi(config) {
	const doFetch = config.fetch ?? ((input, init) => fetch(input, init));
	const root = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
	let branch = config.branch;
	async function request(method, path, body, okStatuses = []) {
		let response;
		try {
			response = await doFetch(`${root}${path}`, {
				method,
				headers: {
					...config.token ? { Authorization: `Bearer ${config.token}` } : {},
					Accept: "application/vnd.github+json",
					"X-GitHub-Api-Version": "2022-11-28",
					...body === void 0 ? {} : { "Content-Type": "application/json" }
				},
				body: body === void 0 ? void 0 : JSON.stringify(body),
				cache: "no-store"
			});
		} catch {
			throw new GitHubError("offline", "GitHub ist nicht erreichbar");
		}
		if (response.ok || okStatuses.includes(response.status)) {
			const data = await response.json().catch(() => ({}));
			return {
				status: response.status,
				data
			};
		}
		const { status } = response;
		const detail = await response.json().catch(() => null);
		throw new GitHubError(status === 429 || status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after") || /rate limit|abuse/i.test(detail?.message ?? "")) ? "rate-limit" : status === 401 || status === 403 ? "auth" : status === 404 ? "not-found" : "other", `GitHub antwortet mit ${status}`, status, detail?.message);
	}
	async function defaultBranch() {
		if (!branch) branch = (await request("GET", "")).data.default_branch || "main";
		return branch;
	}
	return {
		id: `${config.owner}/${config.repo}`.toLowerCase(),
		async getHead() {
			const ref = await request("GET", `/git/ref/heads/${await defaultBranch()}`, void 0, [404, 409]);
			if (ref.status !== 200 || !ref.data.object) return null;
			const commit = ref.data.object.sha;
			return {
				commit,
				tree: (await request("GET", `/git/commits/${commit}`)).data.tree.sha
			};
		},
		async getTree(tree) {
			const { data } = await request("GET", `/git/trees/${tree}?recursive=1`);
			if (data.truncated) throw new GitHubError("other", "Das Repository ist zu groß für eine vollständige Abfrage");
			return new Map(data.tree.filter((item) => item.type === "blob").map((item) => [item.path, item.sha]));
		},
		async getBlob(sha) {
			const { data } = await request("GET", `/git/blobs/${sha}`);
			return data.encoding === "base64" ? fromBase64(data.content) : new TextEncoder().encode(data.content);
		},
		async createBlob(data) {
			return (await request("POST", "/git/blobs", {
				content: toBase64(toBytes(data)),
				encoding: "base64"
			})).data.sha;
		},
		async commit({ parent, baseTree, write, inline, remove, message }) {
			const name = await defaultBranch();
			if (parent === null) {
				await request("PUT", "/contents/README.md", {
					message: "Kanban einrichten",
					content: toBase64(toBytes(README)),
					branch: name
				});
				throw new GitHubError("conflict", "Das Repository wurde gerade eingerichtet");
			}
			const tree = await request("POST", "/git/trees", {
				base_tree: baseTree,
				tree: [
					...[...write].map(([path, sha]) => ({
						path,
						mode: "100644",
						type: "blob",
						sha
					})),
					...[...inline].map(([path, content]) => ({
						path,
						mode: "100644",
						type: "blob",
						content
					})),
					...remove.map((path) => ({
						path,
						mode: "100644",
						type: "blob",
						sha: null
					}))
				]
			});
			const commit = await request("POST", "/git/commits", {
				message,
				tree: tree.data.sha,
				parents: [parent]
			});
			try {
				await request("PATCH", `/git/refs/heads/${name}`, {
					sha: commit.data.sha,
					force: false
				});
			} catch (error) {
				if (error instanceof GitHubError && (error.status === 422 || error.status === 409)) throw new GitHubError("conflict", "Das Repository wurde inzwischen geändert", error.status);
				throw error;
			}
			return {
				commit: commit.data.sha,
				tree: tree.data.sha
			};
		}
	};
}
// src/model/types.ts
var LABEL_COLORS = [
	"#3ddc97",
	"#f2c14e",
	"#ff9f43",
	"#ff6b6b",
	"#c48bff",
	"#5aa9ff",
	"#4fd1c5",
	"#ff8fb1",
	"#a3b1c2"
];
/** Board colours: deep, calm tones that white text sits well on. */
var BOARD_COLORS = [
	"#2f6fb3",
	"#1f8a70",
	"#7a4fc9",
	"#c0507a",
	"#d07a2d",
	"#3c8f9e",
	"#5f6b7a",
	"#b0453f",
	"#4c7a3a",
	"#24324a",
	"#8a5a3c",
	"#3a3f8f"
];
// node_modules/idb/build/index.js
var instanceOfAny = (object, constructors) => constructors.some((c) => object instanceof c);
var idbProxyableTypes;
var cursorAdvanceMethods;
function getIdbProxyableTypes() {
	return idbProxyableTypes || (idbProxyableTypes = [
		IDBIndex,
		IDBObjectStore,
		IDBCursor,
		IDBDatabase,
		IDBTransaction
	]);
}
function getCursorAdvanceMethods() {
	return cursorAdvanceMethods || (cursorAdvanceMethods = [
		"advance",
		"continue",
		"continuePrimaryKey"
	].map((method) => IDBCursor.prototype[method]));
}
var transactionDoneMap = /* @__PURE__ */ new WeakMap();
var transformCache = /* @__PURE__ */ new WeakMap();
var reverseTransformCache = /* @__PURE__ */ new WeakMap();
function promisifyRequest(request) {
	const promise = new Promise((resolve, reject) => {
		const unlisten = () => {
			request.removeEventListener("success", success);
			request.removeEventListener("error", error);
		};
		const success = () => {
			resolve(wrap(request.result));
			unlisten();
		};
		const error = () => {
			reject(request.error);
			unlisten();
		};
		request.addEventListener("success", success);
		request.addEventListener("error", error);
	});
	reverseTransformCache.set(promise, request);
	return promise;
}
function cacheDonePromiseForTransaction(tx) {
	if (transactionDoneMap.has(tx)) return;
	const done = new Promise((resolve, reject) => {
		const unlisten = () => {
			tx.removeEventListener("complete", complete);
			tx.removeEventListener("error", error);
			tx.removeEventListener("abort", error);
		};
		const complete = () => {
			resolve();
			unlisten();
		};
		const error = () => {
			reject(tx.error || new DOMException("AbortError", "AbortError"));
			unlisten();
		};
		tx.addEventListener("complete", complete);
		tx.addEventListener("error", error);
		tx.addEventListener("abort", error);
	});
	transactionDoneMap.set(tx, done);
}
var idbProxyTraps = {
	get(target, prop, receiver) {
		if (target instanceof IDBTransaction) {
			if (prop === "done") return transactionDoneMap.get(target);
			if (prop === "store") return receiver.objectStoreNames[1] ? void 0 : receiver.objectStore(receiver.objectStoreNames[0]);
		}
		return wrap(target[prop]);
	},
	set(target, prop, value) {
		target[prop] = value;
		return true;
	},
	has(target, prop) {
		if (target instanceof IDBTransaction && (prop === "done" || prop === "store")) return true;
		return prop in target;
	}
};
function replaceTraps(callback) {
	idbProxyTraps = callback(idbProxyTraps);
}
function wrapFunction(func) {
	if (getCursorAdvanceMethods().includes(func)) return function(...args) {
		func.apply(unwrap(this), args);
		return wrap(this.request);
	};
	return function(...args) {
		return wrap(func.apply(unwrap(this), args));
	};
}
function transformCachableValue(value) {
	if (typeof value === "function") return wrapFunction(value);
	if (value instanceof IDBTransaction) cacheDonePromiseForTransaction(value);
	if (instanceOfAny(value, getIdbProxyableTypes())) return new Proxy(value, idbProxyTraps);
	return value;
}
function wrap(value) {
	if (value instanceof IDBRequest) return promisifyRequest(value);
	if (transformCache.has(value)) return transformCache.get(value);
	const newValue = transformCachableValue(value);
	if (!Object.is(newValue, value)) {
		transformCache.set(value, newValue);
		reverseTransformCache.set(newValue, value);
	}
	return newValue;
}
var unwrap = (value) => reverseTransformCache.get(value);
var readMethods = [
	"get",
	"getKey",
	"getAll",
	"getAllKeys",
	"count"
];
var writeMethods = [
	"put",
	"add",
	"delete",
	"clear"
];
var cachedMethods = {};
function getMethod(target, prop) {
	if (!(target instanceof IDBDatabase && !(prop in target) && typeof prop === "string")) return;
	if (cachedMethods[prop]) return cachedMethods[prop];
	const targetFuncName = prop.replace(/FromIndex$/, "");
	const useIndex = prop !== targetFuncName;
	const isWrite = writeMethods.includes(targetFuncName);
	if (!(targetFuncName in (useIndex ? IDBIndex : IDBObjectStore).prototype) || !(isWrite || readMethods.includes(targetFuncName))) return;
	const method = async function(storeName, ...args) {
		const tx = this.transaction(storeName, isWrite ? "readwrite" : "readonly");
		let target = tx.store;
		if (useIndex) target = target.index(args.shift());
		return (await Promise.all([target[targetFuncName](...args), isWrite && tx.done]))[0];
	};
	return cachedMethods[prop] = method;
}
replaceTraps((oldTraps) => ({
	...oldTraps,
	get: (target, prop, receiver) => getMethod(target, prop) || oldTraps.get(target, prop, receiver),
	has: (target, prop) => !!getMethod(target, prop) || oldTraps.has(target, prop)
}));
var advanceMethodProps = [
	"advance",
	"continue",
	"continuePrimaryKey"
];
var methodMap = {};
var advanceResults = /* @__PURE__ */ new WeakMap();
var ittrProxiedCursorToOriginalProxy = /* @__PURE__ */ new WeakMap();
var cursorIteratorTraps = { get(target, prop) {
	if (!advanceMethodProps.includes(prop)) return target[prop];
	let cachedFunc = methodMap[prop];
	if (!cachedFunc) cachedFunc = methodMap[prop] = function(...args) {
		advanceResults.set(this, ittrProxiedCursorToOriginalProxy.get(this)[prop](...args));
	};
	return cachedFunc;
} };
async function* iterate(...args) {
	let cursor = this;
	if (!(cursor instanceof IDBCursor)) cursor = await cursor.openCursor(...args);
	if (!cursor) return;
	cursor = cursor;
	const proxiedCursor = new Proxy(cursor, cursorIteratorTraps);
	ittrProxiedCursorToOriginalProxy.set(proxiedCursor, cursor);
	reverseTransformCache.set(proxiedCursor, unwrap(cursor));
	while (cursor) {
		yield proxiedCursor;
		cursor = await (advanceResults.get(proxiedCursor) || cursor.continue());
		advanceResults.delete(proxiedCursor);
	}
}
function isIteratorProp(target, prop) {
	return prop === Symbol.asyncIterator && instanceOfAny(target, [
		IDBIndex,
		IDBObjectStore,
		IDBCursor
	]) || prop === "iterate" && instanceOfAny(target, [IDBIndex, IDBObjectStore]);
}
replaceTraps((oldTraps) => ({
	...oldTraps,
	get(target, prop, receiver) {
		if (isIteratorProp(target, prop)) return iterate;
		return oldTraps.get(target, prop, receiver);
	},
	has(target, prop) {
		return isIteratorProp(target, prop) || oldTraps.has(target, prop);
	}
}));
// src/sync/files.ts
var RECORD_STORES = [
	"groups",
	"boards",
	"lists",
	"cards"
];
var MARKER_PATH = "kanban/.minyunkanban.json";
var GROUPS_PATH = "kanban/gruppen.json";
var BOARDS_PATH = "kanban/boards.json";
var LISTS_PATH = "kanban/listen.json";
var CARD_FILE = /^kanban\/karten\/\d{4}-\d{2}\.json$/;
function storeOf(path) {
	if (path === GROUPS_PATH) return "groups";
	if (path === BOARDS_PATH) return "boards";
	if (path === LISTS_PATH) return "lists";
	if (CARD_FILE.test(path)) return "cards";
	return null;
}
/** Record files the app manages. Images and everything else are handled apart or left alone. */
function classifyPath(path) {
	return storeOf(path) !== null;
}
/** JSON with sorted keys: the same record always gives the same text. */
function stableJson(value) {
	if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
	if (value && typeof value === "object") {
		const entries = Object.entries(value).filter(([, v]) => v !== void 0);
		entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
		return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
	}
	return JSON.stringify(value);
}
function byId(a, b) {
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
function listFile(records) {
	if (records.length === 0) return "[]\n";
	return `[\n${records.map((r) => `  ${stableJson(r)}`).join(",\n")}\n]\n`;
}
/** Cards are stored by the month they were made in, so a file never grows without end. */
function monthOf(card) {
	return /^\d{4}-\d{2}/.test(card.createdAt ?? "") ? card.createdAt.slice(0, 7) : "0000-00";
}
function recordsToFiles(all) {
	const files = /* @__PURE__ */ new Map();
	if (all.groups.length > 0) files.set(GROUPS_PATH, listFile([...all.groups].sort(byId)));
	if (all.boards.length > 0) files.set(BOARDS_PATH, listFile([...all.boards].sort(byId)));
	if (all.lists.length > 0) files.set(LISTS_PATH, listFile([...all.lists].sort(byId)));
	const months = /* @__PURE__ */ new Map();
	for (const card of all.cards) {
		const month = monthOf(card);
		const list = months.get(month);
		if (list) list.push(card);
		else months.set(month, [card]);
	}
	for (const [month, records] of months) files.set(`kanban/karten/${month}.json`, listFile(records.sort(byId)));
	return files;
}
function isRecord(value) {
	const r = value;
	return !!r && typeof r === "object" && typeof r.id === "string" && r.id !== "" && typeof r.updatedAt === "string";
}
var DAY$2 = /^\d{4}-\d{2}-\d{2}$/;
function isValid(store, r) {
	const x = r;
	if (r.deleted) return store !== "cards" || typeof x.createdAt === "string";
	if (store === "groups") return typeof x.name === "string";
	if (store === "boards") return typeof x.name === "string" && typeof x.color === "string";
	if (store === "lists") return typeof x.name === "string" && typeof x.boardId === "string";
	if (typeof x.createdAt !== "string" || typeof x.title !== "string") return false;
	if (typeof x.boardId !== "string" || typeof x.listId !== "string") return false;
	if (x.due !== void 0 && !(typeof x.due === "string" && DAY$2.test(x.due))) return false;
	if (x.time !== void 0 && !(typeof x.time === "string" && /^\d{2}:\d{2}$/.test(x.time))) return false;
	if (x.images !== void 0 && !Array.isArray(x.images)) return false;
	return true;
}
function filesToRecords(files) {
	const result = {
		groups: [],
		boards: [],
		lists: [],
		cards: [],
		unreadable: []
	};
	for (const [path, text] of files) {
		const store = storeOf(path);
		if (!store) continue;
		let parsed;
		try {
			parsed = JSON.parse(text);
		} catch {
			result.unreadable.push(path);
			continue;
		}
		if (!Array.isArray(parsed)) {
			result.unreadable.push(path);
			continue;
		}
		for (const item of parsed) {
			if (!isRecord(item) || !isValid(store, item)) continue;
			result[store].push(item);
		}
	}
	return result;
}
// src/storage/records.ts
function newId$1() {
	return crypto.randomUUID();
}
function byOrder$1(a, b) {
	return a.order - b.order || (a.name ?? "").localeCompare(b.name ?? "", "de") || (a.id < b.id ? -1 : 1);
}
// src/lib/importBoard.ts
var ImportError = class extends Error {};
var DAY$1 = /^\d{4}-\d{2}-\d{2}$/;
var COLOR$1 = /^#[0-9a-f]{6}$/i;
var str = (value, max = 2e4) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : void 0;
function priorityOf$1(value) {
	if (value === 1 || value === 2 || value === 3) return value;
	const word = typeof value === "string" ? value.toLowerCase().trim() : "";
	if ([
		"1",
		"hoch",
		"high",
		"p1"
	].includes(word)) return 1;
	if ([
		"2",
		"mittel",
		"medium",
		"p2"
	].includes(word)) return 2;
	if ([
		"3",
		"niedrig",
		"low",
		"p3"
	].includes(word)) return 3;
}
function slug(text) {
	return text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "karte";
}
/** Reads the import text: plain JSON, also inside a ```json block or with text around it. */
function parseImport(input) {
	const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(input);
	let text = (fenced ? fenced[1] : input).trim();
	if (!text.startsWith("{")) {
		const start = text.indexOf("{");
		const end = text.lastIndexOf("}");
		if (start >= 0 && end > start) text = text.slice(start, end + 1);
	}
	let raw;
	try {
		raw = JSON.parse(text);
	} catch {
		throw new ImportError("Das ist kein gültiges JSON. Kopiere den ganzen Block aus der Code-Session.");
	}
	const data = raw;
	if (!data || typeof data !== "object" || !Array.isArray(data.lists)) throw new ImportError("Es fehlen die Listen („lists“). Ist das ein Export für das Kanban-Board?");
	const project = data.project ?? {};
	const name = str(project.name, 120) ?? str(data.name, 120);
	if (!name) throw new ImportError("Es fehlt der Name des Projekts („project.name“).");
	const usedKeys = /* @__PURE__ */ new Set();
	const lists = [];
	for (const rawList of data.lists) {
		const list = rawList;
		const listName = str(list?.name, 120);
		if (!listName) continue;
		const cards = [];
		for (const rawCard of Array.isArray(list.cards) ? list.cards : []) {
			const card = typeof rawCard === "string" ? { title: rawCard } : rawCard;
			const title = str(card?.title, 500);
			if (!title) continue;
			let key = str(card.key, 120) ?? slug(title);
			while (usedKeys.has(key)) key = `${key}-2`;
			usedKeys.add(key);
			const checklist = (Array.isArray(card.checklist) ? card.checklist : []).map((item) => typeof item === "string" ? {
				text: item,
				done: false
			} : {
				text: str(item?.text, 500) ?? "",
				done: item?.done === true
			}).filter((item) => item.text).slice(0, 200);
			cards.push({
				key,
				title,
				text: str(card.text) ?? str(card.description),
				priority: priorityOf$1(card.priority),
				due: typeof card.due === "string" && DAY$1.test(card.due) ? card.due : void 0,
				labels: (Array.isArray(card.labels) ? card.labels : []).map((l) => str(l, 60)).filter((l) => !!l),
				checklist
			});
		}
		const existing = lists.find((l) => l.name.toLowerCase() === listName.toLowerCase());
		if (existing) existing.cards.push(...cards);
		else lists.push({
			name: listName,
			cards
		});
	}
	if (lists.length === 0) throw new ImportError("Der Export enthält keine Liste mit Namen.");
	const labelNames = /* @__PURE__ */ new Map();
	for (const rawLabel of Array.isArray(data.labels) ? data.labels : []) {
		const label = typeof rawLabel === "string" ? { name: rawLabel } : rawLabel;
		const labelName = str(label?.name, 60);
		if (labelName && !labelNames.has(labelName.toLowerCase())) labelNames.set(labelName.toLowerCase(), {
			name: labelName,
			color: typeof label.color === "string" && COLOR$1.test(label.color) ? label.color : void 0
		});
	}
	for (const list of lists) for (const card of list.cards) for (const l of card.labels) if (!labelNames.has(l.toLowerCase())) labelNames.set(l.toLowerCase(), { name: l });
	return {
		key: str(project.key, 200),
		name,
		group: str(project.group, 120),
		color: typeof project.color === "string" && COLOR$1.test(project.color) ? project.color : void 0,
		summary: str(project.summary, 2e3),
		exportedAt: str(data.exportedAt, 40),
		labels: [...labelNames.values()],
		lists
	};
}
var now = () => (/* @__PURE__ */ new Date()).toISOString();
/** The records applyImport writes, without writing them (updatedAt left empty). Also used by the Claude API. */
function planImport(plan, data, target) {
	const before = {
		groups: [],
		boards: [],
		lists: [],
		cards: []
	};
	const changes = {
		groups: [],
		boards: [],
		lists: [],
		cards: []
	};
	const stamp = now();
	let groupId = target?.groupId;
	if (!target && plan.group) {
		const group = data.groups.find((g) => !g.deleted && g.name.toLowerCase() === plan.group.toLowerCase());
		if (group) groupId = group.id;
		else {
			const made = {
				id: newId$1(),
				name: plan.group,
				order: Math.max(0, ...data.groups.map((g) => g.order)) + 1,
				updatedAt: ""
			};
			changes.groups.push(made);
			before.groups.push({
				...made,
				deleted: true
			});
			groupId = made.id;
		}
	}
	const live = data.boards.filter((b) => !b.deleted);
	let board;
	if (target) {
		before.boards.push(target);
		board = {
			...target,
			importKey: plan.key ?? target.importKey
		};
	} else {
		board = {
			id: newId$1(),
			createdAt: stamp,
			name: plan.name,
			groupId,
			order: Math.max(0, ...live.filter((b) => (b.groupId ?? "") === (groupId ?? "")).map((b) => b.order)) + 1,
			color: plan.color ?? BOARD_COLORS[live.length % BOARD_COLORS.length],
			importKey: plan.key,
			updatedAt: ""
		};
		if (!board.groupId) delete board.groupId;
		if (!board.importKey) delete board.importKey;
		before.boards.push({
			...board,
			deleted: true
		});
	}
	const labels = [...board.labels ?? []];
	const labelId = /* @__PURE__ */ new Map();
	for (const wanted of plan.labels) {
		let label = labels.find((l) => l.name.toLowerCase() === wanted.name.toLowerCase());
		if (!label) {
			label = {
				id: newId$1(),
				name: wanted.name,
				color: wanted.color ?? LABEL_COLORS[labels.length % LABEL_COLORS.length]
			};
			labels.push(label);
		}
		labelId.set(wanted.name.toLowerCase(), label.id);
	}
	if (labels.length) board.labels = labels;
	changes.boards.push(board);
	const boardLists = data.lists.filter((l) => l.boardId === board.id && !l.deleted).sort(byOrder$1);
	let nextListOrder = Math.max(0, ...boardLists.map((l) => l.order)) + 1;
	const listFor = /* @__PURE__ */ new Map();
	let newLists = 0;
	for (const wanted of plan.lists) {
		let list = boardLists.find((l) => l.name.toLowerCase() === wanted.name.toLowerCase());
		if (!list) {
			list = {
				id: newId$1(),
				boardId: board.id,
				name: wanted.name,
				order: nextListOrder++,
				updatedAt: ""
			};
			changes.lists.push(list);
			before.lists.push({
				...list,
				deleted: true
			});
			newLists++;
		}
		listFor.set(wanted.name.toLowerCase(), list);
	}
	const boardCards = data.cards.filter((c) => c.boardId === board.id && !c.deleted);
	const byKey = new Map(boardCards.filter((c) => c.importKey).map((c) => [c.importKey, c]));
	const endOrder = /* @__PURE__ */ new Map();
	const endOf = (list) => {
		const current = endOrder.get(list.id) ?? Math.max(0, ...boardCards.filter((c) => c.listId === list.id && !c.archived).map((c) => c.order)) + 1;
		endOrder.set(list.id, current + 1);
		return current;
	};
	const importLabelIds = new Set(labelId.values());
	let created = 0;
	let updated = 0;
	let moved = 0;
	const seen = /* @__PURE__ */ new Set();
	for (const wantedList of plan.lists) {
		const list = listFor.get(wantedList.name.toLowerCase());
		for (const wanted of wantedList.cards) {
			seen.add(wanted.key);
			const old = byKey.get(wanted.key);
			const cardLabels = wanted.labels.map((l) => labelId.get(l.toLowerCase())).filter((id) => !!id);
			const checklist = wanted.checklist.map((item) => {
				return {
					id: (old?.checklist?.find((i) => i.text === item.text))?.id ?? newId$1(),
					text: item.text,
					...item.done ? { done: true } : {}
				};
			});
			if (old) {
				const keptLabels = (old.labels ?? []).filter((id) => !importLabelIds.has(id));
				const next = {
					...old,
					title: wanted.title,
					labels: [.../* @__PURE__ */ new Set([...keptLabels, ...cardLabels])],
					checklist
				};
				for (const [field, value] of [
					["text", wanted.text],
					["priority", wanted.priority],
					["due", wanted.due]
				]) if (value === void 0) delete next[field];
				else next[field] = value;
				if (!next.due) {
					delete next.time;
					delete next.done;
				}
				if (!next.labels?.length) delete next.labels;
				if (!next.checklist?.length) delete next.checklist;
				const wasArchived = !!next.archived;
				delete next.archived;
				if (next.listId !== list.id || wasArchived) {
					next.listId = list.id;
					next.order = endOf(list);
					moved++;
				}
				if (JSON.stringify({
					...next,
					updatedAt: ""
				}) !== JSON.stringify({
					...old,
					updatedAt: ""
				})) {
					changes.cards.push(next);
					before.cards.push(old);
					updated++;
				}
			} else {
				const card = {
					id: newId$1(),
					createdAt: stamp,
					boardId: board.id,
					listId: list.id,
					title: wanted.title,
					order: endOf(list),
					importKey: wanted.key,
					updatedAt: ""
				};
				if (wanted.text) card.text = wanted.text;
				if (wanted.priority) card.priority = wanted.priority;
				if (wanted.due) card.due = wanted.due;
				if (cardLabels.length) card.labels = cardLabels;
				if (checklist.length) card.checklist = checklist;
				changes.cards.push(card);
				before.cards.push({
					id: card.id,
					createdAt: card.createdAt,
					deleted: true,
					updatedAt: ""
				});
				created++;
			}
		}
	}
	let archived = 0;
	for (const card of boardCards) {
		if (!card.importKey || seen.has(card.importKey) || card.archived) continue;
		changes.cards.push({
			...card,
			archived: true
		});
		before.cards.push(card);
		archived++;
	}
	return {
		board,
		created,
		updated,
		moved,
		archived,
		newLists,
		before,
		changes
	};
}
// src/api/ops.ts
/**
* What Claude can do on the boards (see claude/README.md). Every operation reads the records, decides
* the changed ones (updatedAt left empty: remote.ts stamps them) and says what it did. Nothing here
* touches the network, so it is tested like the rest of the app.
*/
var ApiError = class extends Error {};
var STARTER_LISTS = [
	"Zu erledigen",
	"In Arbeit",
	"Erledigt"
];
var DAY = /^\d{4}-\d{2}-\d{2}$/;
var TIME = /^\d{2}:\d{2}$/;
var COLOR = /^#[0-9a-f]{6}$/i;
var newId = () => crypto.randomUUID();
var lower = (text) => text.trim().toLowerCase();
var byOrder = (a, b) => a.order - b.order || (a.id < b.id ? -1 : 1);
var endOf = (siblings) => siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 1;
var topOf = (siblings) => siblings.length ? Math.min(...siblings.map((s) => s.order)) - 1 : 1;
function pick(items, ref, what, tests, describe) {
	for (const test of tests) {
		const found = items.filter((item) => test(item, ref));
		if (found.length === 1) return found[0];
		if (found.length > 1) throw new ApiError(`${what} „${ref}“ ist nicht eindeutig: ${found.map(describe).join(", ")}`);
	}
	throw new ApiError(`${what} „${ref}“ nicht gefunden.${items.length ? ` Vorhanden: ${items.slice(0, 40).map(describe).join(", ")}` : ""}`);
}
function liveBoards(data) {
	return data.boards.filter((b) => !b.deleted);
}
/** A board by id, project key (e.g. „github:Minyunstories/MyGame“) or name. */
function findBoard(data, ref) {
	return pick(liveBoards(data), ref, "Board", [
		(b, r) => b.id === r,
		(b, r) => !!b.importKey && lower(b.importKey) === lower(r),
		(b, r) => lower(b.name) === lower(r)
	], (b) => `${b.name}${b.importKey ? ` (${b.importKey})` : ""}`);
}
function boardLists(data, board) {
	return data.lists.filter((l) => l.boardId === board.id && !l.deleted).sort(byOrder);
}
/** A list of the board by id or name. */
function findList(data, board, ref) {
	return pick(boardLists(data, board), ref, "Liste", [(l, r) => l.id === r, (l, r) => lower(l.name) === lower(r)], (l) => l.name);
}
function boardCards(data, board) {
	return data.cards.filter((c) => c.boardId === board.id && !c.deleted);
}
/** A card of the board by id, key, exact title or a unique part of its title. */
function findCard(data, board, ref) {
	const cards = boardCards(data, board);
	const open = cards.filter((c) => !c.archived);
	const tests = [
		(c, r) => c.id === r,
		(c, r) => !!c.importKey && lower(c.importKey) === lower(r),
		(c, r) => lower(c.title) === lower(r),
		(c, r) => lower(c.title).includes(lower(r))
	];
	try {
		return pick(open, ref, "Karte", tests, (c) => c.title);
	} catch (error) {
		try {
			return pick(cards.filter((c) => c.archived), ref, "Karte", tests, (c) => c.title);
		} catch {
			throw error;
		}
	}
}
var PRIORITY_NAME = {
	1: "hoch",
	2: "mittel",
	3: "niedrig"
};
function describeBoards(data) {
	const groups = new Map(data.groups.filter((g) => !g.deleted).map((g) => [g.id, g.name]));
	return liveBoards(data).filter((b) => !b.template).sort((a, b) => (groups.get(a.groupId ?? "") ?? "").localeCompare(groups.get(b.groupId ?? "") ?? "", "de") || byOrder(a, b)).map((b) => ({
		id: b.id,
		name: b.name,
		...b.groupId && groups.has(b.groupId) ? { group: groups.get(b.groupId) } : {},
		...b.importKey ? { key: b.importKey } : {},
		openCards: data.cards.filter((c) => c.boardId === b.id && !c.deleted && !c.archived).length
	}));
}
function describeCard(card, board, lists) {
	const labelName = new Map((board.labels ?? []).map((l) => [l.id, l.name || l.color]));
	return {
		id: card.id,
		...card.importKey ? { key: card.importKey } : {},
		title: card.title,
		...lists ? { list: lists.get(card.listId) ?? "?" } : {},
		...card.text ? { text: card.text } : {},
		...card.priority ? { priority: PRIORITY_NAME[card.priority] } : {},
		...card.due ? { due: card.due + (card.time ? ` ${card.time}` : "") + (card.done ? " (erledigt)" : "") } : {},
		...card.labels?.length ? { labels: card.labels.map((id) => labelName.get(id)).filter(Boolean) } : {},
		...card.checklist?.length ? { checklist: card.checklist.map((i) => `[${i.done ? "x" : " "}] ${i.text}`) } : {},
		...card.images?.length ? { images: card.images.length } : {},
		...card.archived ? { archived: true } : {},
		updatedAt: card.updatedAt
	};
}
function describeBoard(data, board, options = {}) {
	const cards = boardCards(data, board);
	return {
		id: board.id,
		name: board.name,
		...board.importKey ? { key: board.importKey } : {},
		labels: (board.labels ?? []).map((l) => l.name || l.color),
		lists: boardLists(data, board).map((list) => ({
			name: list.name,
			...list.limit ? { limit: list.limit } : {},
			cards: cards.filter((c) => c.listId === list.id && !c.archived).sort(byOrder).map((c) => describeCard(c, board))
		})),
		...options.archived ? { archived: cards.filter((c) => c.archived).map((c) => describeCard(c, board)) } : {}
	};
}
function describeOneCard(data, board, card) {
	return describeCard(card, board, new Map(boardLists(data, board).map((l) => [l.id, l.name])));
}
function priorityOf(value) {
	const word = lower(value);
	if ([
		"1",
		"hoch",
		"high",
		"p1"
	].includes(word)) return 1;
	if ([
		"2",
		"mittel",
		"medium",
		"p2"
	].includes(word)) return 2;
	if ([
		"3",
		"niedrig",
		"low",
		"p3"
	].includes(word)) return 3;
	if ([
		"",
		"0",
		"none",
		"keine"
	].includes(word)) return void 0;
	throw new ApiError(`Unbekannte Priorität „${value}“ (1/hoch, 2/mittel, 3/niedrig oder none).`);
}
function checkDue(due) {
	if (!DAY.test(due) || Number.isNaN(Date.parse(due))) throw new ApiError(`Deadline „${due}“ ist kein Datum im Format JJJJ-MM-TT.`);
}
/** Label ids for names; missing labels are added to the board (returned board is then changed). */
function labelIds(board, names) {
	const labels = [...board.labels ?? []];
	let changed = false;
	const ids = names.map((name) => {
		let label = labels.find((l) => lower(l.name) === lower(name));
		if (!label) {
			label = {
				id: newId(),
				name: name.trim(),
				color: LABEL_COLORS[labels.length % LABEL_COLORS.length]
			};
			labels.push(label);
			changed = true;
		}
		return label.id;
	});
	return {
		ids: [...new Set(ids)],
		board: changed ? {
			...board,
			labels
		} : board
	};
}
function applyInput(card, input, board, data) {
	const next = { ...card };
	if (input.title !== void 0) {
		if (!input.title.trim()) throw new ApiError("Der Titel darf nicht leer sein.");
		next.title = input.title.trim().slice(0, 500);
	}
	if (input.text !== void 0) next.text = input.text.trim() || void 0;
	if (input.appendText?.trim()) next.text = next.text ? `${next.text.trimEnd()}\n\n${input.appendText.trim()}` : input.appendText.trim();
	if (input.priority !== void 0) next.priority = priorityOf(input.priority);
	if (input.due !== void 0) {
		if (lower(input.due) === "none" || !input.due.trim()) next.due = void 0;
		else {
			checkDue(input.due.trim());
			next.due = input.due.trim();
		}
	}
	if (input.time !== void 0) {
		if (lower(input.time) === "none" || !input.time.trim()) next.time = void 0;
		else if (!TIME.test(input.time.trim())) throw new ApiError(`Uhrzeit „${input.time}“ ist nicht im Format HH:MM.`);
		else next.time = input.time.trim();
	}
	if (input.done !== void 0) next.done = input.done ? true : void 0;
	if (next.time && !next.due) throw new ApiError("Eine Uhrzeit geht nur zusammen mit einer Deadline (--due).");
	if (!next.due) {
		next.time = void 0;
		next.done = void 0;
	}
	let nextBoard = board;
	if (input.labels || input.addLabels || input.removeLabels) {
		let ids = next.labels ?? [];
		if (input.labels) {
			const made = labelIds(nextBoard, input.labels);
			ids = made.ids;
			nextBoard = made.board;
		}
		if (input.addLabels) {
			const made = labelIds(nextBoard, input.addLabels);
			ids = [.../* @__PURE__ */ new Set([...ids, ...made.ids])];
			nextBoard = made.board;
		}
		if (input.removeLabels) {
			const gone = new Set((nextBoard.labels ?? []).filter((l) => input.removeLabels.some((n) => lower(n) === lower(l.name))).map((l) => l.id));
			ids = ids.filter((id) => !gone.has(id));
		}
		next.labels = ids.length ? ids : void 0;
	}
	if (input.check || input.tick || input.untick) {
		const items = [...next.checklist ?? []].map((i) => ({ ...i }));
		const find = (text) => items.find((i) => lower(i.text) === lower(text));
		for (const text of input.check ?? []) if (text.trim() && !find(text)) items.push({
			id: newId(),
			text: text.trim()
		});
		for (const text of input.tick ?? []) {
			const item = find(text);
			if (item) item.done = true;
			else if (text.trim()) items.push({
				id: newId(),
				text: text.trim(),
				done: true
			});
		}
		for (const text of input.untick ?? []) {
			const item = find(text);
			if (!item) throw new ApiError(`Checklisten-Punkt „${text}“ nicht gefunden.`);
			delete item.done;
		}
		next.checklist = items.length ? items : void 0;
	}
	if (input.key !== void 0) next.importKey = input.key.trim() || void 0;
	const wasArchived = !!card.archived;
	if (input.archive) next.archived = true;
	if (input.restore) next.archived = void 0;
	const list = input.list ? findList(data, board, input.list) : void 0;
	if (list && list.id !== card.listId || wasArchived && !next.archived || input.top) {
		const target = list ?? boardLists(data, board).find((l) => l.id === card.listId) ?? boardLists(data, board)[0];
		if (!target) throw new ApiError("Das Board hat keine Liste.");
		const siblings = data.cards.filter((c) => c.listId === target.id && !c.deleted && !c.archived && c.id !== card.id);
		next.listId = target.id;
		next.order = input.top ? topOf(siblings) : endOf(siblings);
	}
	for (const key of Object.keys(next)) if (next[key] === void 0) delete next[key];
	return {
		card: next,
		board: nextBoard
	};
}
function same(a, b) {
	return JSON.stringify({
		...a,
		updatedAt: ""
	}) === JSON.stringify({
		...b,
		updatedAt: ""
	});
}
function addCard(data, boardRef, input) {
	const board = findBoard(data, boardRef);
	const lists = boardLists(data, board);
	const list = input.list ? findList(data, board, input.list) : lists[0];
	if (!list) throw new ApiError("Das Board hat keine Liste.");
	if (!input.title?.trim()) throw new ApiError("Die Karte braucht einen Titel (--title).");
	if (input.key) {
		const taken = boardCards(data, board).find((c) => c.importKey && lower(c.importKey) === lower(input.key));
		if (taken) throw new ApiError(`Es gibt schon eine Karte mit dem Schlüssel „${input.key}“: „${taken.title}“. Ändere sie mit update.`);
	}
	const siblings = data.cards.filter((c) => c.listId === list.id && !c.deleted && !c.archived);
	const { card, board: nextBoard } = applyInput({
		id: newId(),
		createdAt: (/* @__PURE__ */ new Date()).toISOString(),
		boardId: board.id,
		listId: list.id,
		title: input.title.trim(),
		order: input.top ? topOf(siblings) : endOf(siblings),
		updatedAt: ""
	}, {
		...input,
		list: void 0,
		top: void 0,
		archive: void 0,
		restore: void 0
	}, board, data);
	return {
		changes: {
			cards: [card],
			...nextBoard !== board ? { boards: [nextBoard] } : {}
		},
		result: {
			added: describeOneCard({
				...data,
				cards: [...data.cards, card]
			}, nextBoard, card),
			board: board.name
		}
	};
}
function updateCard(data, boardRef, cardRef, input) {
	const board = findBoard(data, boardRef);
	const card = findCard(data, board, cardRef);
	const { card: next, board: nextBoard } = applyInput(card, input, board, data);
	const changed = !same(next, card);
	return {
		changes: {
			...changed ? { cards: [next] } : {},
			...nextBoard !== board ? { boards: [nextBoard] } : {}
		},
		result: {
			[changed ? "updated" : "unchanged"]: describeOneCard({
				...data,
				cards: data.cards.map((c) => c.id === next.id ? next : c)
			}, nextBoard, next),
			board: board.name
		}
	};
}
function addList(data, boardRef, name, options = {}) {
	const board = findBoard(data, boardRef);
	if (!name?.trim()) throw new ApiError("Die Liste braucht einen Namen (--name).");
	const lists = boardLists(data, board);
	const existing = lists.find((l) => lower(l.name) === lower(name));
	if (existing) return {
		changes: {},
		result: {
			exists: existing.name,
			board: board.name
		}
	};
	const list = {
		id: newId(),
		boardId: board.id,
		name: name.trim(),
		order: endOf(lists),
		updatedAt: ""
	};
	if (options.limit && options.limit > 0) list.limit = Math.round(options.limit);
	return {
		changes: { lists: [list] },
		result: {
			addedList: list.name,
			board: board.name
		}
	};
}
function createBoard(data, input) {
	if (!input.name?.trim()) throw new ApiError("Das Board braucht einen Namen (--name).");
	if (input.key) {
		const taken = liveBoards(data).find((b) => b.importKey && lower(b.importKey) === lower(input.key));
		if (taken) throw new ApiError(`Für „${input.key}“ gibt es schon das Board „${taken.name}“.`);
	}
	if (input.color && !COLOR.test(input.color)) throw new ApiError(`Farbe „${input.color}“ ist nicht im Format #rrggbb.`);
	const changes = {
		groups: [],
		boards: [],
		lists: [],
		cards: []
	};
	let groupId;
	if (input.group?.trim()) {
		const group = data.groups.find((g) => !g.deleted && lower(g.name) === lower(input.group));
		if (group) groupId = group.id;
		else {
			const made = {
				id: newId(),
				name: input.group.trim(),
				order: endOf(data.groups.filter((g) => !g.deleted)),
				updatedAt: ""
			};
			changes.groups.push(made);
			groupId = made.id;
		}
	}
	const live = liveBoards(data);
	const board = {
		id: newId(),
		createdAt: (/* @__PURE__ */ new Date()).toISOString(),
		name: input.name.trim(),
		order: endOf(live.filter((b) => (b.groupId ?? "") === (groupId ?? ""))),
		color: input.color ?? BOARD_COLORS[live.length % BOARD_COLORS.length],
		updatedAt: ""
	};
	if (groupId) board.groupId = groupId;
	if (input.key?.trim()) board.importKey = input.key.trim();
	changes.boards.push(board);
	const names = input.lists?.length ? input.lists : STARTER_LISTS;
	names.forEach((name, index) => changes.lists.push({
		id: newId(),
		boardId: board.id,
		name: name.trim(),
		order: index + 1,
		updatedAt: ""
	}));
	return {
		changes,
		result: {
			createdBoard: board.name,
			id: board.id,
			...board.importKey ? { key: board.importKey } : {},
			lists: names
		}
	};
}
/** The import format of the app (src/lib/importBoard.ts): a whole project state at once. */
function importProject(data, text, boardRef) {
	let plan;
	try {
		plan = parseImport(text);
	} catch (error) {
		throw new ApiError(error.message);
	}
	let target;
	if (boardRef) target = findBoard(data, boardRef);
	else if (plan.key) target = liveBoards(data).find((b) => b.importKey && lower(b.importKey) === lower(plan.key));
	const outcome = planImport(plan, data, target);
	const changes = {};
	for (const store of [
		"groups",
		"boards",
		"lists",
		"cards"
	]) {
		const records = outcome.changes[store].filter((r) => {
			const old = data[store].find((o) => o.id === r.id);
			return !old || !same(old, r);
		});
		if (records.length) changes[store] = records;
	}
	return {
		changes,
		result: {
			board: outcome.board.name,
			[target ? "updatedBoard" : "createdBoard"]: true,
			created: outcome.created,
			updated: outcome.updated,
			moved: outcome.moved,
			archived: outcome.archived,
			newLists: outcome.newLists
		}
	};
}
// src/api/remote.ts
async function readSnapshot(api) {
	const head = await api.getHead();
	if (!head) throw new GitHubError("auth", "Das Daten-Repository ist nicht lesbar (kein Zugriff) oder hat den Branch nicht (KANBAN_BRANCH, Standard main)");
	const tree = await api.getTree(head.tree);
	if (!tree.has("kanban/.minyunkanban.json")) throw new GitHubError("not-found", `Im Daten-Repository fehlt ${MARKER_PATH}. Ist es das Repository, das die Kanban-App abgleicht?`);
	const files = /* @__PURE__ */ new Map();
	const decoder = new TextDecoder();
	await Promise.all([...tree].filter(([path]) => classifyPath(path)).map(async ([path, sha]) => files.set(path, decoder.decode(await api.getBlob(sha)))));
	const { unreadable, ...data } = filesToRecords(files);
	for (const path of unreadable) files.delete(path);
	return {
		commit: head.commit,
		tree: head.tree,
		files,
		data
	};
}
/** A time later than the record's last one, and later than any stamp before it in this run. */
function stamper() {
	let last = "";
	return (previous) => {
		const floor = [previous ?? "", last].sort().pop();
		const now = (/* @__PURE__ */ new Date()).toISOString();
		last = now > floor ? now : new Date(Date.parse(floor) + 1).toISOString();
		return last;
	};
}
/** The records with the changes put in, each changed one freshly stamped. */
function withChanges(data, changes) {
	const stamp = stamper();
	const next = { ...data };
	let changed = 0;
	for (const store of RECORD_STORES) {
		const incoming = changes[store] ?? [];
		if (!incoming.length) continue;
		const records = new Map(data[store].map((r) => [r.id, r]));
		for (const record of incoming) {
			const old = records.get(record.id);
			records.set(record.id, {
				...record,
				updatedAt: stamp(old?.updatedAt)
			});
			changed++;
		}
		next[store] = [...records.values()];
	}
	return {
		data: next,
		changed
	};
}
/**
* Runs an operation against the latest state and commits what it changed. When the app (or another
* session) pushed in between, it starts over on the new state, a few times.
*/
async function runOperation(api, operation, options) {
	const attempts = options.attempts ?? 5;
	for (let attempt = 1;; attempt++) {
		const snapshot = await readSnapshot(api);
		const { changes, result } = operation(snapshot.data);
		const { data, changed } = withChanges(snapshot.data, changes);
		if (changed === 0) return {
			result,
			changedRecords: 0
		};
		if (options.dryRun) return {
			result,
			changedRecords: changed,
			dryRun: true
		};
		const inline = /* @__PURE__ */ new Map();
		for (const [path, text] of recordsToFiles(data)) if (snapshot.files.get(path) !== text) inline.set(path, text);
		if (inline.size === 0) return {
			result,
			changedRecords: 0
		};
		try {
			return {
				result,
				commit: (await api.commit({
					parent: snapshot.commit,
					baseTree: snapshot.tree,
					write: /* @__PURE__ */ new Map(),
					inline,
					remove: [],
					message: options.message
				})).commit,
				changedRecords: changed
			};
		} catch (error) {
			if (error instanceof GitHubError && error.kind === "conflict" && attempt < attempts) continue;
			throw error;
		}
	}
}
var HELP = `Kanban-API für Claude (Version 1)

Aufruf: node kanban.mjs <befehl> [optionen]
Token:    KANBAN_TOKEN (Fine-grained Token, Contents: Read and write auf dem Daten-Repo),
          sonst die Datei ~/.config/kanban/token (anderer Ort: KANBAN_TOKEN_FILE),
          sonst ohne eigenen Header (ein Netzwerk-Secret der Cloud-Umgebung setzt ihn)
Daten:    KANBAN_REPO (owner/repo des Daten-Repos), sonst die Datei ~/.config/kanban/repo,
          KANBAN_BRANCH (Standard: main)

Lesen
  boards                                   alle Boards (id, name, group, key, offene Karten)
  board  [--board B] [--archived]          Listen und Karten eines Boards
  card   [--board B] --card C              eine Karte

Schreiben (jede Änderung ist ein Commit; --dry-run zeigt nur, was passieren würde)
  add    [--board B] --title T [--list L] [Kartenfelder]
  update [--board B] --card C [Kartenfelder] [--list L] [--archive | --restore]
  move   [--board B] --card C --list L [--top]
  done   [--board B] --card C              in die letzte Liste (z. B. „Erledigt“) schieben
  add-list [--board B] --name N [--limit 3]
  create-board --name N [--group G] [--key K] [--color #rrggbb] [--list L ...]
  import <datei.json | -> [--board B]      ganzer Projektstand im Import-Format der App

Kartenfelder
  --title T  --text T  --append T (Absatz unten anhängen)  --priority 1|2|3|hoch|mittel|niedrig|none
  --due JJJJ-MM-TT|none  --time HH:MM|none  --deadline-met / --deadline-open
  --labels a,b (ersetzen)  --label x (dazu, mehrfach)  --unlabel x
  --check "Punkt" (neu, mehrfach)  --tick "Punkt" (abhaken)  --untick "Punkt"
  --key K (fester Schlüssel, z. B. bug-123)  --top (oben in die Liste)

B: Board-Id, Schlüssel (z. B. github:Minyunstories/MyGame) oder Name. Ohne --board: das Board,
   dessen Schlüssel github:<owner>/<repo> des Git-Repos im aktuellen Ordner ist.
L: Listenname oder Id.   C: Karten-Id, Schlüssel, Titel oder eindeutiger Teil des Titels.
Ausgabe: JSON auf stdout. Fehler: JSON {"error": …} und Exit-Code 1.
`;
var BOOLEAN = /* @__PURE__ */ new Set([
	"archived",
	"dry-run",
	"top",
	"archive",
	"restore",
	"deadline-met",
	"deadline-open",
	"help"
]);
function parseArgs(argv) {
	const flags = /* @__PURE__ */ new Map();
	const positional = [];
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg.startsWith("--")) {
			const eq = arg.indexOf("=");
			const name = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
			let value;
			if (eq > 0) value = arg.slice(eq + 1);
			else if (BOOLEAN.has(name)) value = "true";
			else {
				if (i + 1 >= argv.length) throw new ApiError(`--${name} braucht einen Wert.`);
				value = argv[++i];
			}
			flags.set(name, [...flags.get(name) ?? [], value]);
		} else positional.push(arg);
	}
	return {
		command: positional.shift() ?? "help",
		positional,
		flags
	};
}
var one = (flags, name) => flags.get(name)?.at(-1);
var many = (flags, name) => flags.get(name);
var commaList = (value) => value?.split(",").map((s) => s.trim()).filter(Boolean);
function cardInput(flags) {
	const input = {
		list: one(flags, "list"),
		title: one(flags, "title"),
		text: one(flags, "text"),
		appendText: many(flags, "append")?.join("\n\n"),
		priority: one(flags, "priority"),
		due: one(flags, "due"),
		time: one(flags, "time"),
		done: flags.has("deadline-met") ? true : flags.has("deadline-open") ? false : void 0,
		labels: flags.has("labels") ? commaList(one(flags, "labels")) ?? [] : void 0,
		addLabels: many(flags, "label"),
		removeLabels: many(flags, "unlabel"),
		check: many(flags, "check"),
		tick: many(flags, "tick"),
		untick: many(flags, "untick"),
		key: one(flags, "key"),
		top: flags.has("top") || void 0,
		archive: flags.has("archive") || void 0,
		restore: flags.has("restore") || void 0
	};
	for (const key of Object.keys(input)) if (input[key] === void 0) delete input[key];
	return input;
}
/** github:<owner>/<repo> of the Git repository around the folder, if it has a GitHub remote. */
function projectKey(folder) {
	let dir = resolve(folder);
	for (;;) {
		const config = join(dir, ".git", "config");
		if (existsSync(config)) {
			const text = readFileSync(config, "utf8");
			const url = /\[remote "origin"\][^[]*?url\s*=\s*(\S+)/.exec(text)?.[1] ?? /url\s*=\s*(\S*github\.com\S+)/.exec(text)?.[1];
			const match = url && /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url);
			return match ? `github:${match[1]}/${match[2]}` : void 0;
		}
		const parent = dirname(dir);
		if (parent === dir) return void 0;
		dir = parent;
	}
}
function boardRef(flags, context) {
	const given = one(flags, "board");
	if (given) return given;
	const key = projectKey(context.cwd);
	if (!key) throw new ApiError("Kein --board angegeben, und der aktuelle Ordner ist kein Git-Repo mit GitHub-Remote.");
	return key;
}
function need(flags, name) {
	const value = one(flags, name);
	if (!value?.trim()) throw new ApiError(`--${name} fehlt.`);
	return value;
}
async function runCli(argv, context) {
	const { command, positional, flags } = parseArgs(argv);
	const dryRun = flags.has("dry-run");
	const write = (message, operation) => runOperation(context.api, operation, {
		message: `Claude: ${message}`,
		dryRun
	});
	switch (command) {
		case "boards": return describeBoards((await readSnapshot(context.api)).data);
		case "board": {
			const { data } = await readSnapshot(context.api);
			return describeBoard(data, findBoard(data, boardRef(flags, context)), { archived: flags.has("archived") });
		}
		case "card": {
			const { data } = await readSnapshot(context.api);
			const board = findBoard(data, boardRef(flags, context));
			return describeOneCard(data, board, findCard(data, board, need(flags, "card")));
		}
		case "add": {
			const ref = boardRef(flags, context);
			const title = need(flags, "title");
			return write(`Karte „${title}“`, (data) => addCard(data, ref, {
				...cardInput(flags),
				title
			}));
		}
		case "update":
		case "move": {
			const ref = boardRef(flags, context);
			const card = need(flags, "card");
			if (command === "move") need(flags, "list");
			return write(`Karte „${card}“ ${command === "move" ? `nach „${one(flags, "list")}“` : "geändert"}`, (data) => updateCard(data, ref, card, cardInput(flags)));
		}
		case "done": {
			const ref = boardRef(flags, context);
			const card = need(flags, "card");
			return write(`Karte „${card}“ erledigt`, (data) => {
				const board = findBoard(data, ref);
				const last = data.lists.filter((l) => l.boardId === board.id && !l.deleted).sort((a, b) => a.order - b.order).at(-1);
				if (!last) throw new ApiError("Das Board hat keine Liste.");
				return updateCard(data, ref, card, {
					...cardInput(flags),
					list: last.id
				});
			});
		}
		case "add-list": {
			const ref = boardRef(flags, context);
			const name = need(flags, "name");
			const limit = one(flags, "limit");
			return write(`Liste „${name}“`, (data) => addList(data, ref, name, { limit: limit ? Number(limit) : void 0 }));
		}
		case "create-board": {
			const name = need(flags, "name");
			return write(`Board „${name}“`, (data) => createBoard(data, {
				name,
				group: one(flags, "group"),
				key: one(flags, "key") ?? projectKey(context.cwd),
				color: one(flags, "color"),
				lists: many(flags, "list")
			}));
		}
		case "import": {
			const source = positional[0];
			if (!source) throw new ApiError("import braucht eine Datei (oder - für stdin).");
			const text = context.readInput(source);
			const ref = one(flags, "board");
			return write("Projektstand importiert", (data) => importProject(data, text, ref));
		}
		case "help":
		case "--help": return HELP;
		default: throw new ApiError(`Unbekannter Befehl „${command}“. Hilfe: node kanban.mjs help`);
	}
}
/** Where the token file is looked for: KANBAN_TOKEN_FILE, else ~/.config/kanban/token. */
function tokenFilePath(env) {
	if (env.KANBAN_TOKEN_FILE?.trim()) return env.KANBAN_TOKEN_FILE.trim();
	const home = env.HOME?.trim() || env.USERPROFILE?.trim();
	return home ? join(home, ".config", "kanban", "token") : void 0;
}
/** The token: KANBAN_TOKEN, else the first line of the token file. */
function findToken(env) {
	const fromEnv = env.KANBAN_TOKEN?.trim();
	if (fromEnv) return fromEnv;
	const path = tokenFilePath(env);
	if (!path || !existsSync(path)) {
		if (env.KANBAN_TOKEN_FILE?.trim()) throw new ApiError(`KANBAN_TOKEN_FILE zeigt auf ${path}, aber die Datei gibt es nicht.`);
		return;
	}
	return firstLine(path);
}
function firstLine(path) {
	return readFileSync(path, "utf8").split(/\r?\n/).map((line) => line.trim()).find(Boolean);
}
/** The data repository: KANBAN_REPO, else the first line of ~/.config/kanban/repo. Never named here: this code is public, the repository is not. */
function findRepository(env) {
	const home = env.HOME?.trim() || env.USERPROFILE?.trim();
	const path = home ? join(home, ".config", "kanban", "repo") : void 0;
	const value = env.KANBAN_REPO?.trim() || (path && existsSync(path) ? firstLine(path) : void 0);
	if (!value) throw new ApiError("Das Daten-Repo ist nicht angegeben. Hinterlege es als KANBAN_REPO=owner/repo oder in der Datei ~/.config/kanban/repo.");
	const [owner, repo, ...rest] = value.split("/");
	if (!owner || !repo || rest.length > 0) throw new ApiError("KANBAN_REPO muss die Form owner/repo haben.");
	return {
		owner,
		repo
	};
}
/** Without a token the requests go out without Authorization: a network secret of the session adds it. */
function apiFromEnv(env) {
	const token = findToken(env) ?? "";
	const { owner, repo } = findRepository(env);
	return createGitHubApi({
		owner,
		repo,
		token,
		branch: env.KANBAN_BRANCH?.trim() || "main"
	});
}
var NO_TOKEN_HINT = "Kein Token gefunden oder ohne Zugriff. Möglich sind: ein Netzwerk-Secret der Cloud-Umgebung (Bearer, Website api.github.com, Pfad /repos/<owner>/<daten-repo>/), die Umgebungsvariable KANBAN_TOKEN oder die Datei ~/.config/kanban/token. Der Token braucht „Contents: Read and write“ auf dem Daten-Repo.";
function errorMessage(error) {
	if (error instanceof GitHubError) {
		if (/not enabled for this session/i.test(error.detail ?? "")) return `${error.message}: Diese Claude-Session darf das Daten-Repo nicht erreichen. Füge das Daten-Repo (KANBAN_REPO) in den Projekteinstellungen als Repository hinzu (dann braucht es keinen Token), oder hinterlege den Token als KANBAN_TOKEN.`;
		if (error.kind === "auth" || error.kind === "not-found" && error.status === 404) return `${error.message.replace(/\.$/, "")}. ${NO_TOKEN_HINT} Stimmt KANBAN_REPO?`;
		if (error.kind === "not-found") return `${error.message}. Stimmen KANBAN_REPO und die Rechte des Tokens?`;
		if (error.kind === "rate-limit") return `${error.message}: zu viele Anfragen, bitte später noch einmal.${error.detail ? ` (${error.detail})` : ""}`;
		if (error.kind === "offline") return `${error.message} (api.github.com muss im Netzwerk erlaubt sein; hinter einem Proxy mit NODE_USE_ENV_PROXY=1 starten).`;
	}
	return error?.message ?? String(error);
}
// src/api/main.ts
/** Entry of claude/kanban.mjs (built with `npm run build:api`). */
async function main() {
	const argv = process.argv.slice(2);
	if (argv.length === 0 || [
		"help",
		"--help",
		"-h"
	].includes(argv[0])) {
		process.stdout.write(HELP);
		return;
	}
	try {
		const output = await runCli(argv, {
			api: apiFromEnv(process.env),
			cwd: process.cwd(),
			readInput: (path) => readFileSync(path === "-" ? 0 : path, "utf8")
		});
		process.stdout.write(typeof output === "string" ? output : `${JSON.stringify(output, null, 2)}\n`);
	} catch (error) {
		process.stdout.write(`${JSON.stringify({ error: errorMessage(error) }, null, 2)}\n`);
		process.exitCode = 1;
	}
}
main();
export {};
