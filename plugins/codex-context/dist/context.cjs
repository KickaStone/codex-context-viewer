#!/usr/bin/env node
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target2) => (target2 = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target2, "default", { value: mod, enumerable: true }) : target2,
  mod
));

// src/server/cli.ts
var import_node_child_process = require("node:child_process");
var import_node_os = require("node:os");
var import_node_path4 = require("node:path");
var import_node_fs3 = require("node:fs");
var import_node_util2 = require("node:util");

// src/core/content.ts
var import_node_crypto = require("node:crypto");

// src/core/metrics.ts
var emptyUsage = () => ({ input: 0, cached: 0, write: 0, output: 0, reasoning: 0, total: 0 });
var emptyParts = () => ({
  system: 0,
  tools: 0,
  user: 0,
  inject: 0,
  skill: 0,
  assistant: 0,
  tool: 0
});
var emptyTiming = () => ({ wait: 0, reasoning: 0, answer: 0, tools: 0, other: 0 });
var emptyBill = () => ({
  system: 0,
  tools: 0,
  user: 0,
  inject: 0,
  skill: 0,
  calls: 0,
  reasoning: 0,
  answers: 0,
  other: 0
});
var emptyDay = (date) => ({
  date,
  turns: 0,
  steps: 0,
  usage: emptyUsage(),
  timing: emptyTiming(),
  billed: emptyBill(),
  tools: [],
  programs: [],
  skills: [],
  byModel: []
});
function sum(data) {
  return Object.values(data).reduce((a, b) => a + b, 0);
}
function add(to, values2) {
  for (const key of Object.keys(to)) to[key] = to[key] + values2[key];
  return to;
}
function tally(list2, name, time, count = 1) {
  if (!name) return;
  const row = list2.find((r) => r.name === name);
  if (row) {
    row.time = Math.max(row.time, time);
    row.count += count;
  } else list2.push({ name, count, time });
}
function mergeDays(days) {
  const total = emptyDay("");
  for (const day of days) {
    total.turns += day.turns;
    total.steps += day.steps;
    add(total.usage, day.usage);
    add(total.timing, day.timing);
    add(total.billed, day.billed);
    for (const key of ["skills", "tools", "programs"])
      for (const item of day[key]) tally(total[key], item.name, item.time, item.count);
    for (const { model, long, ...usage } of day.byModel) {
      const existing = total.byModel.find((m) => m.model === model && m.long === long);
      if (existing) Object.assign(existing, add(usage, existing));
      else total.byModel.push({ model, long, ...usage });
    }
  }
  for (const key of ["skills", "tools", "programs"])
    total[key].sort((a, b) => b.count - a.count || b.time - a.time);
  return total;
}
function dayKey(time) {
  const date = new Date(time);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}
function allocate(weights, total) {
  const size = sum(weights);
  const factor = size === 0 ? 0 : total / size;
  const entries = Object.entries(weights).map(([key, value]) => ({ key, scaled: value * factor }));
  const result = Object.fromEntries(entries.map((e) => [e.key, Math.floor(e.scaled)]));
  const rest = total - sum(result);
  entries.sort((a, b) => b.scaled % 1 - a.scaled % 1);
  if (size) for (const { key } of entries.slice(0, rest)) result[key]++;
  return result;
}
function scaleParts(parts, total) {
  return allocate(parts, total);
}
function billedKey(it) {
  if (it.category === "tool" || it.kind === "call") return "calls";
  if (it.category === "assistant") return it.kind === "reasoning" ? "reasoning" : "answers";
  return it.category;
}
function bill(weights, usage, generated) {
  const parts = allocate(weights, usage.input);
  const nonThinking = Math.max(0, usage.output - usage.reasoning);
  const calls = generated.calls + generated.answers === 0 ? 0 : Math.round(nonThinking * generated.calls / (generated.calls + generated.answers));
  parts.calls += calls;
  parts.reasoning += Math.min(usage.reasoning, usage.output);
  if (generated.answers) parts.answers += nonThinking - calls;
  parts.other += Math.max(0, usage.total - sum(parts));
  return parts;
}
function costOf(day, prices) {
  let total = 0, covered = 0;
  for (const m of day.byModel) {
    const rate = Object.hasOwn(prices, m.model) ? prices[m.model] : null;
    if (!rate) continue;
    const long = rate.long && m.long;
    const input = (m.input - m.cached - m.write) * rate.input + m.cached * rate.cached + m.write * (rate.write ?? rate.input);
    total += (input * (long ? 2 : 1) + m.output * rate.output * (long ? 1.5 : 1)) / 1e6;
    covered += m.total;
  }
  return { value: covered ? total : null, covered, missing: day.usage.total - covered };
}
var unique = (list2) => Array.from(new Set(list2));

// src/core/content.ts
var obj = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
var list = (value) => Array.isArray(value) ? value : [];
var str = (v) => typeof v === "string" ? v : "";
var num = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
function timestamp(v, fallback) {
  const t = typeof v === "number" ? v > 1e12 ? v : v * 1e3 : Date.parse(str(v));
  return Number.isFinite(t) && t > 0 && t < 864e13 ? Math.round(t) : fallback;
}
function parseObject(v) {
  if (typeof v !== "string") return obj(v);
  try {
    return obj(JSON.parse(v));
  } catch {
    return {};
  }
}
var preview = (s, n = 160) => s.slice(0, n * 3).replace(/\s+/g, " ").trim().slice(0, n);
var hidden = /^(?:encrypted_content|encryptedContent|raw_content|internal_chat_message_metadata_passthrough|creator_account_id|creator_user_id)$/;
var pretty = (v) => typeof v === "string" ? v : JSON.stringify(v, (k, x) => hidden.test(k) ? void 0 : x, 2) ?? "";
function shortHash(data) {
  return (0, import_node_crypto.createHash)("sha256").update(data).digest("hex").slice(0, 20);
}
function estimate(text2) {
  if (!text2) return 0;
  let units = 0;
  for (let i = 0; i < text2.length; i++) {
    const c = text2.charCodeAt(i);
    units += c < 128 ? 1 : c < 11904 ? 2 : 4;
  }
  return Math.ceil(units / 4) + 4;
}
function usageOf(value) {
  const raw = obj(value), usage = emptyUsage();
  usage.input = num(raw.input_tokens ?? raw.inputTokens ?? raw.prompt_tokens);
  usage.output = num(raw.output_tokens ?? raw.outputTokens ?? raw.completion_tokens);
  usage.cached = Math.min(
    usage.input,
    num(raw.cached_input_tokens ?? raw.cachedInputTokens ?? raw.input_tokens_details?.cached_tokens)
  );
  usage.write = Math.min(
    usage.input - usage.cached,
    num(raw.cache_write_input_tokens ?? raw.cacheWriteInputTokens)
  );
  usage.reasoning = Math.min(
    usage.output,
    num(raw.reasoning_output_tokens ?? raw.reasoningOutputTokens ?? raw.output_tokens_details?.reasoning_tokens)
  );
  usage.total = num(raw.total_tokens ?? raw.totalTokens) || usage.input + usage.output;
  return usage;
}
function attachment(block, keep) {
  const url = str(block.image_url?.url ?? block.image_url ?? block.url ?? block.file_data);
  const image = /image/i.test(str(block.type));
  const match = /^data:(image\/(?:png|jpeg|jpg|gif|webp|avif));base64,/i.exec(url);
  const name = str(block.filename ?? block.name ?? block.path) || (image ? "image" : "file");
  const bytes = match ? Math.floor((url.length - match[0].length) * 3 / 4) : num(block.size) || void 0;
  const data = keep && match && bytes && bytes <= 16 * 1024 * 1024 && !/[^A-Za-z0-9+/=]/.test(url.slice(match[0].length)) ? url : void 0;
  return { type: image ? "image" : "file", name, bytes, data };
}
function contentOf(value, keep) {
  if (typeof value === "string") return { text: value };
  if (!Array.isArray(value)) return { text: pretty(value) };
  const text2 = [], attachments = [];
  for (const block of value) {
    if (typeof block === "string") text2.push(block);
    else if (/^(input_|output_)?(image|file)$|^local_image$/i.test(str(block?.type)))
      attachments.push(attachment(block, keep));
    else if (typeof block?.text === "string") text2.push(block.text);
    else if (block) text2.push(pretty(block));
  }
  return { text: text2.join("\n"), ...attachments.length ? { attachments } : {} };
}
function toolName(p) {
  const ns = str(p.namespace);
  const name = str(p.name ?? p.tool);
  return ns && !name.startsWith(ns + ".") ? ns + "." + name : name || "tool";
}
function skillName(text2) {
  return /(?:^|[\\/])([^\\/\s'"]{1,100})[\\/]SKILL\.md\b/i.exec(text2)?.[1] || /<name>([^<]{1,100})<\/name>/i.exec(text2)?.[1];
}
function classify(role, kind, text2) {
  if (role === "assistant") return ["assistant", "assistant"];
  if (role === "system" || kind === "model.base_instructions") return ["system", "system"];
  if (/host_skills|skills\.catalog/.test(kind) || /^\s*<skills_instructions>/.test(text2))
    return ["skill", "host_skills.instructions"];
  if (/(?:^|_|\.)skills?\./.test(kind) || /^\s*<(?:skill|skills_instructions)>/.test(text2))
    return ["skill", skillName(text2) || kind || "skill"];
  if (kind === "agents_md.instructions" || /^\s*(?:# AGENTS\.md instructions|<INSTRUCTIONS>)/i.test(text2))
    return ["inject", "AGENTS.md"];
  if (kind === "environments.environment_context" || /^\s*<environment_context>/.test(text2))
    return ["inject", "environment_context"];
  if (kind === "user.text" || kind === "user.image") return ["user", "user"];
  if (role === "developer" && (!kind || kind === "generic.developer_instructions" || kind === "model.instructions"))
    return ["system", "developer"];
  if (role === "user" && (!kind || kind === "unknown") && !/^\s*<(?:turn_aborted|permissions instructions|subagent_notification|developer_instructions|app-context|context-compact|context_summary|local-command)/.test(
    text2
  ))
    return ["user", "user"];
  return ["inject", kind || role || "context"];
}
function messages(p, keep) {
  const role = str(p.role);
  const kinds = list(p.internal_chat_message_metadata_passthrough?.content_item_kinds);
  const blocks = Array.isArray(p.content) ? p.content : [p.content];
  const groups = [];
  for (let i = 0; i < blocks.length; i++) {
    const raw = blocks[i];
    const body = contentOf([raw], keep);
    const source = str(kinds[i]);
    const [category, name] = classify(role, source, body.text);
    const prev = groups.at(-1);
    if (prev && prev.category === category && prev.name === name) {
      if (body.text) prev.text += (prev.text ? "\n" : "") + body.text;
      if (body.attachments) (prev.attachments ??= []).push(...body.attachments);
    } else if (body.text || body.attachments)
      groups.push({
        ...body,
        category,
        kind: category === "assistant" ? "answer" : "message",
        name,
        source: source || role,
        phase: str(p.phase) || void 0
      });
  }
  return groups;
}
function schemas(raw, ns = "") {
  return list(raw).flatMap((value) => {
    const t = obj(value);
    const name = str(t.name ?? t.function?.name) || str(t.type) || "tool";
    if (Array.isArray(t.tools)) return schemas(t.tools, name);
    const source = ns || str(t.namespace) || /^mcp__([^_]+)/.exec(name)?.[1] || "Codex";
    return [
      { name: ns ? ns + "." + name : name, source, category: "tools", kind: "schema", text: pretty(t) }
    ];
  });
}
function modelOf(m) {
  return str(m) || str(obj(m).slug) || str(obj(m).model);
}

// src/core/prices.ts
var standard = {
  "gpt-6.3-astra": { input: 8, cached: 0.4, write: 10, output: 40, long: true },
  "gpt-6.2-astra": { input: 8, cached: 0.4, write: 10, output: 40, long: true },
  "gpt-6.2-sol": { input: 2, cached: 0.1, write: 2.5, output: 10, long: true },
  "gpt-6.1-terra": { input: 1, cached: 0.05, write: 1.25, output: 5, long: true },
  "gpt-6-astra": { input: 10, cached: 1, write: 12.5, output: 50, long: true },
  "gpt-6-luna": { input: 0.1, cached: 0.01, write: 0.125, output: 0.5, long: true },
  "gpt-5.4": { input: 2.5, cached: 0.25, output: 15, long: true },
  "gpt-5.4-mini": { input: 0.75, cached: 0.075, output: 4.5 },
  "gpt-5.3-codex": { input: 1.75, cached: 0.175, output: 14 },
  "gpt-5.2-codex": { input: 1.75, cached: 0.175, output: 14 },
  "gpt-5.1-codex": { input: 1.25, cached: 0.125, output: 10 },
  "gpt-5-codex": { input: 1.25, cached: 0.125, output: 10 }
};

// src/server/http.ts
var import_node_http = __toESM(require("node:http"), 1);
var import_node_worker_threads = require("node:worker_threads");
var import_node_crypto2 = require("node:crypto");
var import_node_fs = require("node:fs");
var import_node_path = require("node:path");
var import_node_zlib = require("node:zlib");
var import_node_util = require("node:util");
var compress = (0, import_node_util.promisify)(import_node_zlib.gzip);
var headers = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff"
};
function createService(root, home2, demo2, idleMinutes) {
  const assets = /* @__PURE__ */ new Map();
  for (const [name, type] of [
    ["index.html", "text/html"],
    ["app.js", "text/javascript"],
    ["app.css", "text/css"],
    ["icon.svg", "image/svg+xml"]
  ]) {
    assets.set(name === "index.html" ? "/" : "/" + name, [type, (0, import_node_fs.readFileSync)((0, import_node_path.join)(root, name))]);
  }
  const key = (0, import_node_crypto2.randomBytes)(32).toString("base64url");
  const worker = new import_node_worker_threads.Worker((0, import_node_path.join)(root, "worker.cjs"), { workerData: { home: home2, demo: demo2 } });
  let id2 = 0, workerFailed = false;
  const pending = /* @__PURE__ */ new Map();
  worker.on("message", (reply) => {
    pending.get(reply.id)?.(reply);
    pending.delete(reply.id);
  });
  worker.on("error", () => {
    workerFailed = true;
  });
  worker.on("exit", () => {
    workerFailed = true;
    for (const done of pending.values()) done({ status: 503, body: '{"error":"unavailable"}' });
    pending.clear();
  });
  let touched = Date.now(), port2 = 0;
  const server = import_node_http.default.createServer(async (req, res) => {
    const send = async (status, data, type = "application/json") => {
      const compressed = data.length > 4096 && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
      const body = compressed ? await compress(data, { level: 3 }) : data;
      if (res.destroyed) return;
      res.writeHead(status, {
        ...headers,
        "Content-Type": type + "; charset=utf-8",
        ...compressed ? { "Content-Encoding": "gzip" } : {}
      });
      res.end(body);
    };
    try {
      const host = "127.0.0.1:" + port2;
      if (req.headers.host !== host || req.headers.origin && req.headers.origin !== "http://" + host)
        return await send(403, '{"error":"forbidden"}');
      const url = new URL(req.url || "/", "http://" + host);
      if (url.host !== host) return await send(403, "{}");
      const asset = assets.get(url.pathname);
      if (asset && req.method === "GET") return await send(200, asset[1], asset[0]);
      const actual = Buffer.from(req.headers.authorization || "");
      const expected = Buffer.from("Bearer " + key);
      if (actual.length !== expected.length || !(0, import_node_crypto2.timingSafeEqual)(actual, expected))
        return await send(401, '{"error":"unauthorized"}');
      touched = Date.now();
      if (url.pathname === "/api/stop" && req.method === "POST") {
        await send(200, "{}");
        close();
        return;
      }
      if (req.method !== "GET") return await send(405, "{}");
      if (url.pathname === "/api/ping") return await send(200, '{"ok":true}');
      if (workerFailed || pending.size >= 128) return await send(503, '{"error":"unavailable"}');
      const reply = await new Promise((done) => {
        pending.set(++id2, done);
        worker.postMessage({ id: id2, path: url.pathname, search: url.search });
      });
      await send(reply.status, reply.body);
    } catch {
      if (!res.headersSent) await send(500, '{"error":"readError"}');
    }
  });
  let timer;
  function close() {
    clearInterval(timer);
    server.close();
    server.closeIdleConnections();
    void worker.terminate();
  }
  async function listen(preferred, fallback) {
    const bind = (port3) => new Promise((ok, fail) => {
      server.once("error", fail);
      server.listen(port3, "127.0.0.1", () => {
        server.off("error", fail);
        ok();
      });
    });
    try {
      try {
        await bind(preferred);
      } catch (e) {
        if (e.code !== "EADDRINUSE" || !fallback) throw e;
        await bind(0);
      }
      const addr = server.address();
      if (!addr || typeof addr === "string") throw Error("No TCP listener");
      port2 = addr.port;
      if (idleMinutes > 0)
        timer = setInterval(() => {
          if (Date.now() - touched > idleMinutes * 6e4) close();
        }, 1e4);
      return { port: port2, key, pid: process.pid };
    } catch (e) {
      close();
      throw e;
    }
  }
  return { listen, close, server };
}

// src/server/files.ts
var import_node_fs2 = require("node:fs");
var import_promises = require("node:fs/promises");
var import_node_path2 = __toESM(require("node:path"), 1);
var import_node_zlib2 = require("node:zlib");
var import_node_readline = require("node:readline");
var import_promises2 = require("node:stream/promises");
var import_node_stream = require("node:stream");
var validId = (id2) => /^[A-Za-z0-9_-]{1,128}$/.test(id2);
var fileFormat = /\.jsonl(?:\.(zst|gz))?$/i;
var uuid = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:_[0-9a-f-]{36})?\.jsonl/i;
var openFlags = import_node_fs2.constants.O_RDONLY | (import_node_fs2.constants.O_NOFOLLOW || 0);
async function readTitles(home2) {
  const out = /* @__PURE__ */ new Map();
  try {
    const file = import_node_path2.default.join(home2, "session_index.jsonl");
    const stat = await (0, import_promises.lstat)(file);
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return out;
    const raw = await (0, import_promises.readFile)(file, { encoding: "utf8", flag: openFlags });
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      try {
        const value = obj(JSON.parse(line));
        if (str(value.thread_name ?? value.title))
          out.set(
            str(value.id ?? value.thread_id),
            str(value.thread_name ?? value.title).trim().slice(0, 500)
          );
      } catch {
      }
    }
  } catch {
  }
  return out;
}
async function discover(home2) {
  const titles = await readTitles(home2);
  const sources = /* @__PURE__ */ new Map();
  let errors = 0;
  async function walk(dir, archived, level) {
    if (level > 8) return;
    try {
      const stat = await (0, import_promises.lstat)(dir);
      if (!stat.isDirectory()) return;
      for await (const ent of await (0, import_promises.opendir)(dir)) {
        const file = import_node_path2.default.join(dir, ent.name);
        if (ent.isDirectory()) {
          await walk(file, archived, level + 1);
          continue;
        }
        if (!ent.isFile() || !fileFormat.test(ent.name)) continue;
        try {
          const st = await (0, import_promises.lstat)(file);
          if (!st.isFile()) continue;
          const id2 = uuid.exec(ent.name)?.[1] || await headerId(file) || "log-" + shortHash(file);
          const title = titles.get(id2) || "";
          const format = ent.name.endsWith(".zst") ? "zstd" : ent.name.endsWith(".gz") ? "gzip" : "jsonl";
          const revision = shortHash([file, st.size, st.ino, st.mtimeMs, title].join("|"));
          const source = { path: file, archived, format, id: id2, title, revision, mtime: st.mtimeMs };
          const old = sources.get(id2);
          if (!old) sources.set(id2, source);
          else {
            const stamp = (s) => import_node_path2.default.basename(s.path).replace(fileFormat, "");
            if (stamp(old) === stamp(source)) {
              if (old.mtime < source.mtime || old.mtime === source.mtime && format === "jsonl")
                sources.set(id2, { ...source, previous: old.previous });
            } else if (stamp(old) < stamp(source)) {
              source.previous = old;
              sources.set(id2, source);
            } else {
              let cur = old;
              while (cur.previous && stamp(cur.previous) > stamp(source)) cur = cur.previous;
              source.previous = cur.previous;
              cur.previous = source;
            }
          }
        } catch {
          errors++;
        }
      }
    } catch (e) {
      if (e.code !== "ENOENT") errors++;
    }
  }
  await Promise.all([
    walk(import_node_path2.default.join(home2, "sessions"), false, 0),
    walk(import_node_path2.default.join(home2, "archived_sessions"), true, 0)
  ]);
  for (const head of sources.values()) {
    for (let page = head.previous; page; page = page.previous)
      head.revision = shortHash(head.revision + "|" + page.revision);
  }
  return { sources, errors };
}
async function headerId(file) {
  for await (const { row } of lines(file)) {
    const id2 = str(row?.payload?.id ?? row?.payload?.session_id);
    return validId(id2) ? id2 : void 0;
  }
}
async function* lines(file, limit) {
  const input = (0, import_node_fs2.createReadStream)(file, { flags: openFlags, highWaterMark: 256 * 1024 });
  const output = new import_node_stream.PassThrough();
  const codec = file.endsWith(".zst") ? (0, import_node_zlib2.createZstdDecompress)() : file.endsWith(".gz") ? (0, import_node_zlib2.createGunzip)() : void 0;
  const streaming = codec ? (0, import_promises2.pipeline)(input, codec, output) : (0, import_promises2.pipeline)(input, output);
  const failure = streaming.catch((err) => err);
  const reader = (0, import_node_readline.createInterface)({ input: output, crlfDelay: Infinity, terminal: false });
  let line = 0;
  try {
    for await (const raw of reader) {
      if (limit !== void 0 && line >= limit) return;
      line++;
      if (!raw.trim()) continue;
      const bytes = Buffer.byteLength(raw) + 1;
      let row;
      try {
        const parsed = obj(JSON.parse(raw));
        if (typeof parsed.type === "string") row = parsed;
      } catch {
      }
      yield { row, line, bytes };
    }
    const err = await failure;
    if (err) throw err;
  } finally {
    reader.close();
    output.destroy();
    codec?.destroy();
    input.destroy();
  }
}

// src/core/activity.ts
var import_node_path3 = __toESM(require("node:path"), 1);

// src/upstream/programs.ts
var BASH_WRAPPERS = /* @__PURE__ */ new Set([
  "env",
  "sudo",
  "doas",
  "command",
  "exec",
  "time",
  "nohup",
  "nice",
  "stdbuf",
  "timeout",
  "caffeinate",
  "noglob",
  "nocorrect"
]);
var WRAPPER_VALUE_FLAGS = {
  env: /* @__PURE__ */ new Set(["-u", "--unset", "-C", "--chdir", "-S", "--split-string"]),
  sudo: /* @__PURE__ */ new Set([
    "-u",
    "--user",
    "-g",
    "--group",
    "-p",
    "--prompt",
    "-C",
    "--close-from",
    "-D",
    "--chdir",
    "-h",
    "--host",
    "-r",
    "--role",
    "-t",
    "--type",
    "-U",
    "--other-user",
    "-R",
    "--chroot"
  ]),
  doas: /* @__PURE__ */ new Set(["-u", "-C"]),
  nice: /* @__PURE__ */ new Set(["-n", "--adjustment"]),
  time: /* @__PURE__ */ new Set(["-f", "--format", "-o", "--output"]),
  timeout: /* @__PURE__ */ new Set(["-s", "--signal", "-k", "--kill-after"]),
  stdbuf: /* @__PURE__ */ new Set(["-i", "--input", "-o", "--output", "-e", "--error"]),
  caffeinate: /* @__PURE__ */ new Set(["-t", "-w"]),
  exec: /* @__PURE__ */ new Set(["-a"])
};
var WRAPPER_VALUE_LETTERS = /* @__PURE__ */ new Map([
  ["sudo", /* @__PURE__ */ new Set(["u", "g", "p", "C", "D", "h", "r", "t", "U", "R"])],
  ["doas", /* @__PURE__ */ new Set(["u", "C"])],
  ["env", /* @__PURE__ */ new Set(["u", "C", "S"])],
  ["nice", /* @__PURE__ */ new Set(["n"])],
  ["timeout", /* @__PURE__ */ new Set(["s", "k"])],
  ["stdbuf", /* @__PURE__ */ new Set(["i", "o", "e"])],
  ["caffeinate", /* @__PURE__ */ new Set(["t", "w"])],
  ["exec", /* @__PURE__ */ new Set(["a"])]
]);
var BASH_HEADS = /* @__PURE__ */ new Set([
  "[",
  "[[",
  "for",
  "if",
  "while",
  "until",
  "case",
  "do",
  "then",
  "else",
  "elif",
  "function",
  "select",
  "coproc",
  "done",
  "fi",
  "esac"
]);
var BASH_DECLARATIONS = /* @__PURE__ */ new Set(["export", "local", "declare", "readonly", "typeset"]);
var PWSH_HEADS = /* @__PURE__ */ new Set([
  "if",
  "elseif",
  "else",
  "for",
  "foreach",
  "while",
  "do",
  "switch",
  "function",
  "filter",
  "param",
  "begin",
  "process",
  "end",
  "try",
  "catch",
  "finally",
  "trap",
  "return",
  "throw",
  "break",
  "continue",
  "using",
  "class",
  "enum"
]);
function readWord(text2) {
  let i = 0;
  let word = "";
  while (i < text2.length) {
    const c = text2[i];
    if (c === '"' || c === "'") {
      const quote = c;
      i++;
      while (i < text2.length && text2[i] !== quote) {
        if (quote === '"' && text2[i] === "\\" && i + 1 < text2.length && /[\\$`"\n]/.test(text2[i + 1])) {
          i++;
          word += text2[i];
          i++;
          continue;
        }
        word += text2[i];
        i++;
      }
      if (i < text2.length) i++;
      continue;
    }
    if (c === "\\" && i + 1 < text2.length && /\s/.test(text2[i + 1])) {
      word += text2[i + 1];
      i += 2;
      continue;
    }
    if (/\s/.test(c) || c === ";" || c === "&" || c === "|" || c === ")" || c === "}") break;
    word += c;
    i++;
  }
  return word === "" ? null : { word, end: i };
}
function scanParens(text2, open) {
  let depth = 0;
  for (let i = open; i < text2.length; i++) {
    const c = text2[i];
    if (c === '"' || c === "'") {
      const close = text2.indexOf(c, i + 1);
      if (close === -1) return text2.length;
      i = close;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i + 1;
  }
  return text2.length;
}
function readAssignment(text2) {
  const head = /^([A-Za-z_][A-Za-z0-9_]*)\+?=/.exec(text2);
  if (head === null) return null;
  const compound = head[0].includes("+");
  let i = head[0].length;
  const first = text2[i];
  let value = null;
  if (first === '"' || first === "'") {
    let j = i + 1;
    let raw = "";
    while (j < text2.length && text2[j] !== first) {
      if (first === '"' && text2[j] === "\\" && j + 1 < text2.length && /[\\$`"\n]/.test(text2[j + 1])) {
        j++;
        raw += text2[j];
        j++;
        continue;
      }
      raw += text2[j];
      j++;
    }
    i = j < text2.length ? j + 1 : text2.length;
    value = first === "'" || !/[$`]/.test(raw) ? raw : null;
  } else if (text2.startsWith("$(", i)) i = scanParens(text2, i + 1);
  else if (first === "`") {
    const end = text2.indexOf("`", i + 1);
    i = end === -1 ? text2.length : end + 1;
  } else if (first === "(") i = scanParens(text2, i);
  else {
    const start = i;
    while (i < text2.length && !/[\s;&|]/.test(text2[i])) i++;
    const raw = text2.slice(start, i);
    value = /[$`]/.test(raw) ? null : raw;
  }
  let tail = i;
  while (tail < text2.length && !/[\s;&|]/.test(text2[tail])) {
    const quote = text2[tail];
    if (quote === '"' || quote === "'") {
      const close = text2.indexOf(quote, tail + 1);
      if (close === -1) {
        tail = text2.length;
        break;
      }
      tail = close + 1;
      continue;
    }
    tail++;
  }
  if (tail > i) {
    i = tail;
    value = null;
  }
  return { name: head[1], value: compound ? null : value, end: i };
}
function readDeclaration(text2, vars) {
  const first = readWord(text2);
  if (first === null || !BASH_DECLARATIONS.has(first.word)) return null;
  let i = first.end;
  for (let guard = 0; guard < 16; guard++) {
    const ws = /^[ \t]+/.exec(text2.slice(i));
    if (ws === null) break;
    i += ws[0].length;
    const tail = text2.slice(i);
    if (tail === "" || /^[;|&#]/.test(tail)) break;
    const assigned = readAssignment(tail);
    if (assigned !== null) {
      vars.set(assigned.name, assigned.value);
      i += assigned.end;
      continue;
    }
    const word = readWord(tail);
    if (word === null) break;
    i += word.end;
  }
  return text2.slice(i);
}
function trimRedirections(text2) {
  let rest = text2;
  for (let guard = 0; guard < 8; guard++) {
    const op = /^\s*(?:&>|[0-9]*[<>]+&?)\s*/.exec(rest);
    if (op === null) break;
    rest = rest.slice(op[0].length);
    const target2 = readWord(rest);
    if (target2 === null) break;
    rest = rest.slice(target2.end);
  }
  return rest;
}
function readCdPrefix(text2) {
  const head = /^cd[ \t]+/.exec(text2);
  if (head === null) return null;
  const rest = text2.slice(head[0].length);
  let at = 0;
  for (let guard = 0; guard < 4; guard++) {
    const flag = /^(?:-[PL@e]+|--)[ \t]+/.exec(rest.slice(at));
    if (flag === null) break;
    at += flag[0].length;
  }
  const dir = readWord(rest.slice(at));
  if (dir === null) return null;
  const tail = trimRedirections(rest.slice(at + dir.end));
  const sep = /^[ \t]*(?:&&|;|\r?\n)[ \t]*/.exec(tail);
  if (sep === null) return null;
  const next = tail.slice(sep[0].length);
  return next.trim() === "" ? null : next;
}
function readPwshCdPrefix(text2) {
  const head = /^(?:cd|Set-Location|sl)\b[ \t]*/i.exec(text2);
  if (head === null) return null;
  const rest = text2.slice(head[0].length);
  let at = 0;
  for (let guard = 0; guard < 8; guard++) {
    const flag = /^-(?:Path|LiteralPath)[ \t]+|^-[A-Z]+[ \t]*/i.exec(rest.slice(at));
    if (flag === null) break;
    at += flag[0].length;
  }
  const dir = readWord(rest.slice(at));
  if (dir === null) return null;
  const tail = trimRedirections(rest.slice(at + dir.end));
  const sep = /^[ \t]*(?:;|&&|\r?\n)[ \t]*/.exec(tail);
  if (sep === null) return null;
  const next = tail.slice(sep[0].length);
  return next.trim() === "" ? null : next;
}
function readWrapper(text2) {
  const first = readWord(text2);
  if (first === null) return null;
  const name = normalizeProgram(first.word);
  if (!BASH_WRAPPERS.has(name)) return null;
  if (name === "command" && /^\s+-[A-Za-z]*[vV][A-Za-z]*\b/.test(text2.slice(first.end))) return null;
  const valueLetters = WRAPPER_VALUE_LETTERS.get(name);
  let i = first.end;
  let duration = false;
  for (let guard = 0; guard < 24; guard++) {
    const ws = /^\s+/.exec(text2.slice(i));
    if (ws === null) break;
    i += ws[0].length;
    const tail = text2.slice(i);
    if (tail === "" || /^[;|&#]/.test(tail)) return null;
    if (/^--(?:\s|$)/.test(tail)) {
      i += 2;
      continue;
    }
    if (name === "env" || name === "sudo" || name === "doas") {
      const assigned = readAssignment(tail);
      if (assigned !== null) {
        i += assigned.end;
        continue;
      }
    }
    const flag = /^(-{1,2}[A-Za-z0-9][A-Za-z0-9_-]*)(?:=[^\s]+)?/.exec(tail);
    if (flag !== null) {
      i += flag[0].length;
      const long = flag[1].startsWith("--");
      const single = flag[1].length === 2;
      let takesValue = !flag[0].includes("=") && WRAPPER_VALUE_FLAGS[name]?.has(flag[1]);
      if (!long && !single && !flag[0].includes("=") && valueLetters !== void 0) {
        const letters = flag[1].slice(1);
        for (let k = 0; k < letters.length; k++) {
          if (valueLetters.has(letters[k])) {
            takesValue = k === letters.length - 1;
            break;
          }
        }
      }
      if (takesValue) {
        let space = 0;
        while (i + space < text2.length && (text2[i + space] === " " || text2[i + space] === "	")) space++;
        const valueWord = readWord(text2.slice(i + space));
        if (valueWord !== null) i += space + valueWord.end;
      }
      continue;
    }
    if (name === "timeout" && !duration) {
      const durationWord = readWord(tail);
      if (durationWord !== null) {
        i += durationWord.end;
        duration = true;
        continue;
      }
    }
    break;
  }
  const next = trimRedirections(text2.slice(i)).trimStart();
  return next === "" || /^[;|&#]/.test(next) ? null : next;
}
function resolveBashWord(word, vars) {
  if (word === "" || word.startsWith("$(") || word.startsWith("`") || word.includes("`")) return null;
  const simple = /^\$([A-Za-z_][A-Za-z0-9_]*)$/.exec(word) ?? /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(word);
  if (simple !== null) return vars.get(simple[1]) ?? null;
  const prefixed = /^\$([A-Za-z_][A-Za-z0-9_]*)/.exec(word) ?? /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}/.exec(word);
  if (prefixed !== null) {
    const value = vars.get(prefixed[1]);
    const suffix = word.slice(prefixed[0].length);
    if (suffix.includes("$") || suffix.includes("`")) return null;
    if (value === void 0 || value === null) {
      const cut = Math.max(suffix.lastIndexOf("/"), suffix.lastIndexOf("\\"));
      const tail = cut >= 0 ? suffix.slice(cut + 1) : "";
      return tail === "" ? null : tail;
    }
    return value + suffix;
  }
  return word.includes("$") ? null : word;
}
function skipPwshStatement(text2, from) {
  let depth = 0;
  for (let i = from; i < text2.length; i++) {
    const c = text2[i];
    if (c === '"' || c === "'") {
      const close = text2.indexOf(c, i + 1);
      if (close === -1) return text2.length;
      i = close;
      continue;
    }
    if (c === "#") {
      const newline = text2.indexOf("\n", i);
      if (newline === -1) return text2.length;
      i = newline - 1;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (depth > 0) depth--;
    } else if (depth === 0 && (c === ";" || c === "\n")) return i;
  }
  return text2.length;
}
var PWSH_ASSIGNMENT = new RegExp(
  "^\\s*(?:\\[[^\\]]+\\]\\s*)?\\$([A-Za-z_][A-Za-z0-9_]*(?:(?::[A-Za-z_][A-Za-z0-9_-]*)|(?:\\[[^\\]]*\\])|(?:\\.[A-Za-z_][A-Za-z0-9_]*))*)\\s*(?:\\+|-|\\*|\\/|%|\\?\\?)?=\\s*"
);
function readPwshAssignment(text2) {
  const head = PWSH_ASSIGNMENT.exec(text2);
  if (head === null) return null;
  const compound = /[-+*/%]=|\?\?=/.test(head[0]);
  const i = head[0].length;
  const first = text2[i];
  let value = null;
  let end;
  if (first === '"' || first === "'") {
    let j = i + 1;
    let raw = "";
    while (j < text2.length && text2[j] !== first) {
      if (first === '"' && text2[j] === "`" && j + 1 < text2.length) {
        j++;
        raw += text2[j];
        j++;
        continue;
      }
      raw += text2[j];
      j++;
    }
    end = j < text2.length ? j + 1 : text2.length;
    value = first === "'" || !/[$`]/.test(raw) ? raw : null;
    const tail = text2.slice(end);
    if (!/^[ \t]*(?:;|#|$)/.test(tail) && !/^[ \t]*\r?\n/.test(tail)) {
      end = skipPwshStatement(text2, end);
      value = null;
    }
  } else end = skipPwshStatement(text2, i);
  return { name: head[1], value: compound ? null : value, end };
}
function resolvePwshWord(word, vars) {
  if (word === "" || word.startsWith("$(")) return null;
  const scoped = /^\$([A-Za-z_][A-Za-z0-9_]*(?::[A-Za-z_][A-Za-z0-9_-]*)*)$/.exec(word) ?? /^\$\{([^}]+)\}$/.exec(word);
  if (scoped !== null) return vars.get(scoped[1].replace(/^\$/, "")) ?? null;
  const prefixed = /^\$([A-Za-z_][A-Za-z0-9_]*(?::[A-Za-z_][A-Za-z0-9_-]*)?)/.exec(word) ?? /^\$\{([^}]+)\}/.exec(word);
  if (prefixed !== null) {
    const name = prefixed[1].replace(/^\$/, "");
    const suffix = word.slice(prefixed[0].length);
    if (suffix.includes("$") || suffix.includes("`")) return null;
    const value = vars.get(name);
    if (value !== void 0 && value !== null) return value + suffix;
    const cut = Math.max(suffix.lastIndexOf("/"), suffix.lastIndexOf("\\"));
    const tail = cut >= 0 ? suffix.slice(cut + 1) : "";
    return tail === "" ? null : tail;
  }
  return word.includes("$") || word.includes("`") ? null : word;
}
function normalizeProgram(word) {
  let name = word.trim();
  const cut = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
  if (cut >= 0) name = name.slice(cut + 1);
  const dot = name.lastIndexOf(".");
  if (dot > 0 && /\.(?:exe|cmd|bat)$/i.test(name)) name = name.slice(0, dot);
  return name.trim();
}
function skipHeredocs(text2, from, pending) {
  let at = from;
  for (const heredoc of pending) {
    let closed = false;
    while (at < text2.length) {
      const newline = text2.indexOf("\n", at);
      const end = newline === -1 ? text2.length : newline;
      let line = text2.slice(at, end);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (heredoc.stripTabs) line = line.replace(/^\t+/, "");
      at = newline === -1 ? text2.length : newline + 1;
      if (line === heredoc.delimiter) {
        closed = true;
        break;
      }
    }
    if (!closed) return text2.length;
  }
  return at;
}
function commandSegments(cmd, dialect) {
  const out = [];
  const heredocs = [];
  let start = 0;
  let i = 0;
  let round = 0;
  let curly = 0;
  const push = (end, separator, next) => {
    const text2 = cmd.slice(start, end);
    if (text2.trim() !== "") out.push({ text: text2, separator });
    start = next;
  };
  while (i < cmd.length) {
    const c = cmd[i];
    if (dialect === "bash" && c === "\\") {
      i += 2;
      continue;
    }
    if (dialect === "pwsh" && c === "`") {
      i += 2;
      continue;
    }
    if (dialect === "pwsh" && c === "<" && cmd[i + 1] === "#") {
      const end = cmd.indexOf("#>", i + 2);
      i = end === -1 ? cmd.length : end + 2;
      continue;
    }
    if (dialect === "pwsh" && c === "@" && (cmd[i + 1] === '"' || cmd[i + 1] === "'")) {
      const quote = cmd[i + 1];
      if (/^\r?\n/.test(cmd.slice(i + 2))) {
        const close = `
${quote}@`;
        const end = cmd.indexOf(close, i + 2);
        i = end === -1 ? cmd.length : end + close.length;
        continue;
      }
    }
    if (c === '"' || c === "'") {
      const quote = c;
      let j = i + 1;
      while (j < cmd.length) {
        const current2 = cmd[j];
        if (quote === '"' && j + 1 < cmd.length && (dialect === "bash" && current2 === "\\" && /[\\$`"\n]/.test(cmd[j + 1]) || dialect === "pwsh" && current2 === "`")) {
          j += 2;
          continue;
        }
        if (current2 === quote) {
          if (dialect === "pwsh" && cmd[j + 1] === quote) {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      i = j + 1;
      continue;
    }
    if (c === "#" && (i === 0 || /[\s;&|]/.test(cmd[i - 1]))) {
      const newline = cmd.indexOf("\n", i);
      i = newline === -1 ? cmd.length : newline;
      continue;
    }
    if (dialect === "bash" && c === "<" && cmd[i + 1] === "<" && cmd[i + 2] !== "<") {
      let at = i + 2;
      const stripTabs = cmd[at] === "-";
      if (stripTabs) at++;
      while (cmd[at] === " " || cmd[at] === "	") at++;
      const delimiter = readWord(cmd.slice(at));
      if (delimiter !== null) {
        heredocs.push({ delimiter: delimiter.word, stripTabs });
        i = at + delimiter.end;
        continue;
      }
    }
    if (c === "(") round++;
    else if (c === ")" && round > 0) round--;
    else if (c === "{") curly++;
    else if (c === "}" && curly > 0) curly--;
    if (c === "\n") {
      if (heredocs.length > 0) {
        const next = skipHeredocs(cmd, i + 1, heredocs);
        if (round === 0 && curly === 0) push(i, "\n", next);
        heredocs.length = 0;
        i = next;
        continue;
      }
      if (round === 0 && curly === 0) {
        push(i, "\n", i + 1);
        i += 1;
        continue;
      }
    } else if (round === 0 && curly === 0) {
      let separator = "";
      let width = 1;
      if (c === ";") separator = ";";
      else if (c === "|") {
        separator = cmd[i + 1] === "|" ? "||" : "|";
        width = cmd[i + 1] === "|" || cmd[i + 1] === "&" ? 2 : 1;
      } else if (c === "&" && cmd[i + 1] === "&") {
        separator = "&&";
        width = 2;
      } else if (dialect === "bash" && c === "&" && cmd[i - 1] !== ">" && cmd[i + 1] !== ">") separator = "&";
      if (separator !== "") {
        push(i, separator, i + width);
        i += width;
        continue;
      }
    }
    i++;
  }
  push(cmd.length, "", cmd.length);
  return out;
}
function bashProgram(cmd, vars = /* @__PURE__ */ new Map()) {
  if (cmd.trim() === "") return "";
  let rest = cmd.trimStart();
  for (let guard = 0; guard < 32 && rest !== ""; guard++) {
    rest = rest.replace(/^[\s;&|]+/, "");
    if (rest === "") break;
    if (rest.startsWith("#")) {
      const newline = rest.indexOf("\n");
      if (newline === -1) break;
      rest = rest.slice(newline + 1);
      continue;
    }
    if (/^\\\r?\n/.test(rest)) {
      rest = rest.replace(/^\\\r?\n[ \t]*/, "");
      continue;
    }
    if (/^!\s/.test(rest)) {
      rest = rest.slice(1).trimStart();
      continue;
    }
    const unredirected = trimRedirections(rest);
    if (unredirected !== rest) {
      rest = unredirected.trimStart();
      if (rest === "") break;
      continue;
    }
    const cd = readCdPrefix(rest);
    if (cd !== null) {
      rest = cd;
      continue;
    }
    const declared = readDeclaration(rest, vars);
    if (declared !== null) {
      rest = declared;
      continue;
    }
    const assigned = readAssignment(rest);
    if (assigned !== null) {
      vars.set(assigned.name, assigned.value);
      rest = rest.slice(assigned.end).trimStart();
      continue;
    }
    const wrapped = readWrapper(rest);
    if (wrapped !== null) {
      rest = wrapped;
      continue;
    }
    break;
  }
  if (rest === "" || rest.startsWith("#")) return "shell";
  if (rest.startsWith("(") || rest.startsWith("{")) return "shell";
  const head = readWord(rest);
  if (head === null) return "shell";
  if (/^[A-Za-z_][A-Za-z0-9_-]*\($/.test(head.word) && rest.slice(head.end).startsWith(")")) return "shell";
  if (/^\s*\(\s*\)/.test(rest.slice(head.end))) return "shell";
  const word = resolveBashWord(head.word, vars);
  if (word === null || word === "") return "shell";
  const base = word.split("(")[0];
  if (BASH_HEADS.has(word) || BASH_HEADS.has(base)) return "shell";
  return normalizeProgram(word);
}
function pwshProgram(cmd, vars = /* @__PURE__ */ new Map()) {
  if (cmd.trim() === "") return "";
  let rest = cmd.trimStart();
  for (let guard = 0; guard < 32 && rest !== ""; guard++) {
    rest = rest.replace(/^[\s;]+/, "");
    if (rest === "") break;
    if (rest.startsWith("#")) {
      const newline = rest.indexOf("\n");
      if (newline === -1) break;
      rest = rest.slice(newline + 1);
      continue;
    }
    if (rest.startsWith("<#")) {
      const end = rest.indexOf("#>", 2);
      rest = end === -1 ? "" : rest.slice(end + 2).trimStart();
      continue;
    }
    const unredirected = trimRedirections(rest);
    if (unredirected !== rest) {
      rest = unredirected.trimStart();
      if (rest === "") break;
      continue;
    }
    const cd = readPwshCdPrefix(rest);
    if (cd !== null) {
      rest = cd;
      continue;
    }
    if (/^\s*\[[^\]]+\]::[A-Za-z_][A-Za-z0-9_.]*\s*(?:\+|-|\*|\/|%|\?\?)?=/.test(rest)) {
      rest = rest.slice(skipPwshStatement(rest, 0)).trimStart();
      continue;
    }
    const assigned = readPwshAssignment(rest);
    if (assigned !== null) {
      vars.set(assigned.name, assigned.value);
      rest = rest.slice(assigned.end).trimStart();
      continue;
    }
    break;
  }
  if (rest === "" || rest.startsWith("#")) return "pwsh";
  let invoked = false;
  const call = /^&\s*/.exec(rest);
  if (call !== null) {
    invoked = true;
    rest = rest.slice(call[0].length);
  } else {
    const dot = /^\.\s+/.exec(rest);
    if (dot !== null) {
      invoked = true;
      rest = rest.slice(dot[0].length);
    }
  }
  if (rest === "") return "pwsh";
  const quoted = rest.startsWith('"') || rest.startsWith("'");
  const head = readWord(rest);
  if (head === null) return "pwsh";
  if (head.word.startsWith("(") || head.word.startsWith("[") || head.word.startsWith("{") || head.word.startsWith("@"))
    return "pwsh";
  const bareNumber = /^\d+(?:\.\d+)?(?:\.\.\d+(?:\.\d+)?)?$/.test(head.word);
  if (!invoked && (quoted || head.word.startsWith("$") || head.word.startsWith("!") || bareNumber || /^-(?:not|join|split)\b/i.test(head.word)))
    return "pwsh";
  const word = resolvePwshWord(head.word, vars);
  if (word === null || word === "") return "pwsh";
  const base = word.split("(")[0].toLowerCase();
  if (PWSH_HEADS.has(word.toLowerCase()) || PWSH_HEADS.has(base)) return "pwsh";
  return normalizeProgram(word);
}
function headProgramOf(cmd, dialect = "bash") {
  return programOfText(cmd, dialect);
}
function programOfText(text2, dialect, vars = /* @__PURE__ */ new Map()) {
  return dialect === "pwsh" ? pwshProgram(text2, vars) : bashProgram(text2, vars);
}
function programsOfCommand(cmd, dialect = "bash") {
  if (cmd.trim() === "") return [];
  const fallback = dialect === "pwsh" ? "pwsh" : "shell";
  const head = headProgramOf(cmd, dialect);
  const vars = /* @__PURE__ */ new Map();
  const parsed = [];
  for (const segment of commandSegments(cmd, dialect)) {
    const program = programOfText(segment.text, dialect, vars);
    const navigation = dialect === "bash" ? program === "cd" : /^(?:cd|Set-Location|sl)$/i.test(program);
    if (navigation && (segment.separator === "&&" || segment.separator === ";" || segment.separator === "\n"))
      continue;
    if (program !== fallback) parsed.push(program);
  }
  const out = [head];
  if (head !== fallback) {
    const first = parsed.indexOf(head);
    if (first >= 0) parsed.splice(first, 1);
  }
  return out.concat(parsed);
}

// src/core/activity.ts
var winPath = /^(?:[a-z]:[\\/]|\\\\)/i;
function resolveFile(cwd, name) {
  if (!name || name[0] === "~" || name[0] === "$") return name;
  const lib = winPath.test(cwd) || winPath.test(name) ? import_node_path3.default.win32 : import_node_path3.default.posix;
  return lib.isAbsolute(name) ? lib.normalize(name) : lib.join(cwd, name);
}
function commandLine(command2) {
  if (!Array.isArray(command2)) return str(command2);
  const args = command2.filter((x) => typeof x === "string");
  const i = args.findIndex((x) => /^-(?:[il]*c|command)$/i.test(x));
  return i !== -1 ? args.slice(i + 1).join(" ") : args.join(" ");
}
function durationMs(v) {
  if (typeof v === "number") return num(v);
  if (v && typeof v === "object") return num(obj(v).secs) * 1e3 + num(obj(v).nanos) / 1e6;
}
function statusOf(item, output = "") {
  const status = str(item.status).toLowerCase();
  const match = /(?:process exited with code|exit code:|exit_code[":\s]+)\s*(-?\d+)/i.exec(output.slice(0, 800));
  const exit = typeof item.exit_code === "number" ? item.exit_code : match ? Number(match[1]) : void 0;
  const elapsed = /Wall (?:time|clock):\s*([\d.]+)\s*seconds/i.exec(output.slice(0, 800));
  const duration = durationMs(item.duration ?? item.duration_ms) ?? (elapsed ? Math.round(Number(elapsed[1]) * 1e3) : void 0);
  let state = "unknown";
  if (status.includes("cancel") || status.includes("abort") || /aborted by user/i.test(output.slice(0, 200)))
    state = "aborted";
  else if (/failed|declined|error|denied/.test(status) || item.success === false || exit != null && exit !== 0 || item.result?.isError || item.error || /^(\s*error:|failed to execute|execution error:)/i.test(output))
    state = "failed";
  else if (/in_progress|running|inprogress/.test(status) || /Process running with session ID/i.test(output.slice(0, 500)))
    state = "running";
  else if (/complete|success|done/.test(status) || exit === 0) state = "done";
  return { status: state, exit, duration };
}
function makeCommand(loc, data, output, save, defaultCwd, source = "shell") {
  const cmd = commandLine(data.command ?? data.cmd ?? data.code);
  const text2 = cmd.slice(0, 2048);
  const ps = /powershell|pwsh/i.test(str(data.command?.[0]) + " " + source);
  const programs = unique(
    programsOfCommand(cmd.slice(0, 32768), ps ? "pwsh" : "bash").filter((x) => x.length <= 110)
  );
  const body = save(output);
  const fullCommand = cmd.length > text2.length ? save(cmd) : void 0;
  return {
    ...loc,
    source,
    text: text2,
    fullCommand,
    cwd: str(data.cwd ?? data.workdir) || defaultCwd,
    programs,
    ...statusOf(data, output),
    body
  };
}
function patchOps(loc, text2, cwd, save, error = false) {
  const result = [];
  for (const block of text2.split(/(?=^\*\*\* (?:Add|Update|Delete) File: )/m)) {
    const match = /^\*\*\* (Add|Update|Delete) File: (.+)/.exec(block);
    if (!match) continue;
    const name = /^\*\*\* Move to: (.+)$/m.exec(block)?.[1] || match[2];
    result.push({
      ...loc,
      path: resolveFile(cwd, name.trim()),
      kind: "write",
      tool: "apply_patch",
      added: countLines(block, "+"),
      removed: match[1] === "Delete" ? void 0 : countLines(block, "-"),
      error,
      body: save(block)
    });
  }
  return result;
}
var countLines = (s, prefix) => s.split("\n").reduce((n, t) => n + (t.startsWith(prefix) && !t.startsWith(prefix.repeat(3) + " ") ? 1 : 0), 0);
var lineCount = (s) => s ? s.split("\n").length - Number(s.endsWith("\n")) : 0;
function changesOf(loc, raw, cwd, save, error = false) {
  return Object.entries(obj(raw)).map(([file, value]) => {
    const change = obj(value);
    const delta = str(change.unified_diff ?? change.diff), body = str(change.content ?? change.contents);
    return {
      ...loc,
      kind: "write",
      tool: "apply_patch",
      error,
      path: resolveFile(cwd, str(change.move_path) || file),
      added: delta ? countLines(delta, "+") : change.type === "add" ? lineCount(body) : void 0,
      removed: delta ? countLines(delta, "-") : change.type === "delete" && body ? lineCount(body) : void 0,
      body: save(delta || body || pretty(change))
    };
  });
}
function wordsOf(cmd) {
  return (cmd.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? []).map((w) => w.replace(/^(['"])(.*)\1$/, "$2"));
}
function literal(s) {
  return s && s.length <= 768 && !/^(-|\/dev\/|https?:|[(){}])/.test(s) && !/[\x00-\x1f$`*?|<>&=]/.test(s);
}
function commandFiles(command2, index, parsed, output) {
  const { cwd, time, turn, step, item, status } = command2;
  const found = /* @__PURE__ */ new Map();
  function put(name, kind, tool, inferred = false, hits, base2 = cwd) {
    if (!name || name.length > 4096 || name.includes("\0") || inferred && !literal(name)) return;
    const file = resolveFile(base2, name);
    const key = kind + " " + file;
    const old = found.get(key);
    if (old) {
      if (hits) old.hits = (old.hits || 0) + hits;
      return;
    }
    found.set(key, {
      time,
      turn,
      step,
      item,
      command: index,
      kind,
      tool,
      path: file,
      inferred,
      hits,
      error: status === "failed" || status === "aborted"
    });
  }
  for (const p of list(parsed)) {
    if (!p) continue;
    const file = str(p.path ?? p.name);
    if (p.type === "read") put(file, "read", "read");
    else if (p.type === "search" || p.type === "list_files") put(file || ".", "search", p.type);
  }
  let base = cwd, search = false;
  for (const segment of command2.text.split(/<</, 1)[0].split(/\s*(?:&&|\|\||[|;\n])\s*/).slice(0, 70)) {
    const [raw, ...args] = wordsOf(segment.trim());
    if (!raw) continue;
    const program = import_node_path3.default.basename(raw).toLowerCase();
    const operands = args.filter((w, i) => literal(w) && !/^\d+$/.test(w) && !/^\d*>>?$/.test(args[i - 1] || ""));
    if (program === "cd" && operands[0]) {
      base = resolveFile(base, operands[0]);
      continue;
    }
    if (/^(cat|less|more|bat|head|tail|wc|nl|sed|awk|get-content|type)$/.test(program)) {
      if (program === "sed" || program === "awk") operands.shift();
      for (const file of operands) put(file, "read", program, true, void 0, base);
    } else if (/^(rg|grep|egrep|ag|find|ls|fd|select-string)$/.test(program)) {
      search = true;
      const target2 = operands.length > 1 || /^(ls|find)$/.test(program) ? operands.at(-1) : void 0;
      if (target2 || found.size === 0) put(target2 || ".", "search", program, true, void 0, base);
    } else if (/^(touch|tee|cp|mv|set-content|out-file)$/.test(program) && operands.length) {
      put(operands.at(-1), "write", program, true, void 0, base);
    }
    if (/^(echo|printf|cat|tee|sed|python3?|node)$/.test(program)) {
      const target2 = /(?:^|\s)>>?\s*(['"]?)([^'"\s]+)\1(?:\s|$)/.exec(segment);
      if (target2) put(target2[2], "write", program, true, void 0, base);
    }
  }
  if (search && /(?:^|\s)(?:rg|grep)\s/.test(command2.text)) {
    for (const ln of output.slice(0, 15e4).split("\n").slice(0, 2e3)) {
      const file = /^([^:\n]{1,350}\.[a-z0-9_-]{1,20}):\d+:/i.exec(ln)?.[1];
      if (file && found.size < 300) put(file, "search", "search", true, 1, base);
    }
  }
  return [...found.values()];
}
function simpleToolFiles(loc, name, input, cwd, save, error = false) {
  const args = parseObject(input);
  if (/(?:^|\.)apply_patch$/.test(name))
    return patchOps(loc, str(args.patch ?? args.input) || input, cwd, save, error);
  const file = str(args.path ?? args.file_path ?? args.filePath ?? args.filename);
  if (!file) return [];
  let kind;
  if (/(?:view_image|read_image)$/.test(name)) kind = "image";
  else if (/(?:read_file|read|open_file|view_file)$/.test(name)) kind = "read";
  else if (/(?:write_file|edit_file|write|edit)$/.test(name)) kind = "write";
  else if (/(?:glob|grep|search)$/.test(name)) kind = "search";
  else return [];
  return [
    {
      ...loc,
      kind,
      tool: name,
      path: resolveFile(cwd, file),
      error,
      ...kind === "write" ? { added: lineCount(str(args.content ?? args.new_string)), removed: lineCount(str(args.old_string)) } : {}
    }
  ];
}

// src/core/timing.ts
var TurnClock = class {
  spans = [];
  start = 0;
  cursor = 0;
  constructor(start) {
    this.start = this.cursor = start;
  }
  span(kind, start, end) {
    if (!start || end <= start) return;
    this.spans.push({ kind, start, end });
  }
  finish(end) {
    const timing = emptyTiming();
    const events = [];
    for (const span of this.spans) {
      const a = Math.max(span.start, this.start), b = Math.min(end, span.end);
      if (a >= b) continue;
      events.push({ t: a, kind: span.kind, delta: 1 }, { t: b, kind: span.kind, delta: -1 });
    }
    events.sort((a, b) => a.t - b.t);
    const active = emptyTiming();
    let prev = this.start;
    for (const ev of events) {
      const phase = active.tools ? "tools" : active.reasoning ? "reasoning" : active.answer ? "answer" : active.wait ? "wait" : "other";
      timing[phase] += ev.t - prev;
      active[ev.kind] += ev.delta;
      prev = ev.t;
    }
    timing.other += Math.max(0, end - prev);
    return timing;
  }
};

// src/core/rollout.ts
var dispatch = /^(?:functions\.)?(?:shell|shell_command|exec_command|bash|pwsh|terminal|run_command)$/;
var agentTool = /(?:^|\.)(spawn_agent|send_input|send_message|followup_task|resume_agent|wait_agent|close_agent|interrupt_agent|wait_agents)$/;
var userKinds = /* @__PURE__ */ new Set(["UserMessage", "user_message"]);
var placeholder = "—";
function newSummary(src) {
  return {
    id: src.id,
    title: src.title,
    project: "",
    cwd: "",
    archived: src.archived,
    format: src.format,
    revision: src.revision,
    model: placeholder,
    started: 0,
    updated: 0,
    state: "unknown",
    turns: 0,
    steps: 0,
    userCount: 0,
    answers: 0,
    compactions: 0,
    errors: 0,
    lastUser: "",
    current: 0,
    parts: emptyParts(),
    usage: emptyUsage(),
    timing: emptyTiming(),
    billed: emptyBill(),
    days: [],
    warnings: []
  };
}
var Rollout = class {
  session;
  bodies = /* @__PURE__ */ new Map();
  meta;
  source;
  detail;
  days = /* @__PURE__ */ new Map();
  calls = /* @__PURE__ */ new Map();
  seen = /* @__PURE__ */ new Set();
  pairedItems = /* @__PURE__ */ new Set();
  counts = /* @__PURE__ */ new Map();
  turnBoundaries = [];
  nextBody = -1;
  line = 0;
  time = 0;
  turnId = "";
  clock;
  lastCall;
  lastUser;
  frame;
  active = [];
  parts = emptyParts();
  weights = emptyBill();
  restoring = false;
  inherited = false;
  hasMeta = false;
  base = "";
  basePending = false;
  firstUser = "";
  lastCount = -1;
  lastRecord = -1;
  lastMeasuredAt = -1;
  pendingCompaction;
  pendingUser;
  pendingAnswer;
  recordInStep = false;
  lastStep;
  lastWindowBeforeCompact = 0;
  constructor(source, detail = true) {
    this.source = source;
    this.detail = detail;
    this.meta = newSummary(source);
    this.session = {
      meta: this.meta,
      items: [],
      commands: [],
      files: [],
      steps: [],
      events: [],
      agents: [],
      limits: []
    };
  }
  warning(code) {
    if (!this.meta.warnings.includes(code)) this.meta.warnings.push(code);
  }
  day(time = this.time) {
    const date = dayKey(time || this.source.mtime);
    let day = this.days.get(date);
    if (!day) {
      day = emptyDay(date);
      this.days.set(date, day);
    }
    return day;
  }
  save = (text2) => {
    const id2 = this.nextBody--;
    if (this.detail) this.bodies.set(id2, { text: text2 });
    return id2;
  };
  get upcoming() {
    return this.session.steps.length + 1;
  }
  get passive() {
    return this.restoring || this.inherited;
  }
  location(call) {
    return {
      turn: call?.it.turn ?? this.meta.turns,
      step: call?.it.step ?? this.upcoming,
      time: this.time,
      item: call?.it.id
    };
  }
  event(kind, title, item, extra = {}) {
    const e = {
      kind,
      title: preview(title, 300),
      turn: this.meta.turns,
      step: item?.step ?? this.upcoming,
      time: this.time,
      line: this.line,
      item: item?.id,
      ...extra
    };
    if (!this.passive) this.session.events.push(e);
    return e;
  }
  agent(kind, from, to, text2, item) {
    if (this.passive) return;
    const step = item?.step ?? (kind === "complete" ? this.lastStep?.n : void 0) ?? this.upcoming;
    this.session.agents.push({
      kind,
      time: this.time,
      step,
      turn: this.meta.turns,
      from,
      to,
      text: text2.slice(0, 2e3),
      item: item?.id,
      fingerprint: item?.fingerprint,
      line: this.line
    });
    this.event("agent", kind + " · " + (to === this.meta.id ? from : to), item, { step });
  }
  add(piece) {
    const { category, kind, name, text: text2, source, phase, attachments } = piece;
    const images = attachments?.filter((a) => a.type === "image").length || 0;
    const tokens = piece.tokens ?? estimate(text2) + images * 768;
    const it = {
      id: this.session.items.length + 1,
      line: this.line,
      time: this.time,
      turn: this.meta.turns,
      step: this.upcoming,
      category,
      kind,
      name,
      preview: preview(text2),
      tokens,
      images: images || void 0,
      bytes: Buffer.byteLength(text2),
      source,
      phase,
      restored: this.restoring || void 0,
      inherited: this.inherited || void 0,
      fingerprint: shortHash(
        [category, kind, name, text2, ...(attachments || []).map((a) => a.name + " " + a.bytes)].join("\0")
      )
    };
    if (this.detail) this.bodies.set(it.id, { text: text2, attachments });
    this.session.items.push(it);
    this.active.push(it);
    this.parts[category] += tokens;
    this.weights[billedKey(it)] += tokens;
    if (this.frame && category === "assistant") this.frame.generated[billedKey(it)] += tokens;
    return it;
  }
  remove(items) {
    if (!items.length) return;
    const gone = new Set(items);
    for (const it of gone) {
      it.removedAt = this.session.items.length + 1;
      this.parts[it.category] -= it.tokens;
      this.weights[billedKey(it)] -= it.tokens;
    }
    this.active = this.active.filter((it) => !gone.has(it));
  }
  flushBase() {
    if (!this.basePending) return;
    this.basePending = false;
    if (this.base && !this.active.some((it) => it.name === "system" && it.category === "system"))
      this.add({
        category: "system",
        kind: "message",
        name: "system",
        text: this.base,
        source: "base_instructions"
      });
  }
  metadata(p) {
    if (this.hasMeta) return;
    this.hasMeta = true;
    const meta = this.meta;
    const spawn2 = obj(p.source?.subagent?.thread_spawn);
    meta.version = str(p.cli_version) || void 0;
    meta.cwd = str(p.cwd);
    meta.model = modelOf(p.model) || modelOf(p.base_instructions?.provenance?.model) || meta.model;
    meta.provider = str(p.model_provider);
    meta.branch = str(p.git?.branch) || void 0;
    meta.origin = str(p.originator) || str(p.source);
    meta.parent = str(p.parent_thread_id ?? spawn2.parent_thread_id ?? p.attached_thread?.parent_thread_id) || void 0;
    meta.fork = str(p.forked_from_id ?? p.history_base?.thread_id) || void 0;
    if (meta.fork === meta.id) meta.fork = void 0;
    meta.agent = str(p.agent_nickname ?? spawn2.agent_nickname) || void 0;
    meta.agentPath = str(p.agent_path ?? spawn2.agent_path) || void 0;
    meta.role = str(p.agent_role ?? spawn2.agent_role) || void 0;
    meta.started = timestamp(p.timestamp, this.time);
    this.base = str(p.base_instructions?.text ?? p.base_instructions);
    this.basePending = !!this.base;
    for (const s of schemas(p.dynamic_tools)) this.add({ ...s, source: "dynamic" });
  }
  settings(p) {
    const meta = this.meta, model = modelOf(p.model);
    const mode = str(p.collaboration_mode?.mode ?? p.collaboration_mode_kind);
    if (model && model !== meta.model && meta.model !== placeholder && (this.session.steps.length || meta.turns > 1))
      this.event("model", meta.model + " → " + model);
    if (mode && meta.mode && mode !== meta.mode) this.event("mode", meta.mode + " → " + mode);
    if (mode) meta.mode = mode;
    if (model) meta.model = model;
    meta.window = num(p.model_context_window ?? p.context_window) || meta.window;
    meta.effort = str(p.effort ?? p.reasoning_effort) || meta.effort;
    meta.cwd = str(p.cwd) || meta.cwd;
    meta.permissions = str(p.sandbox_policy?.type ?? p.permission_profile?.type ?? p.approval_policy) || meta.permissions;
  }
  turn(id2, start = this.time, force = false) {
    if (this.inherited) return;
    if (this.clock && (!force && (!id2 || !this.turnId || this.turnId === id2) || id2 && id2 === this.turnId)) {
      if (id2) this.turnId = id2;
      return;
    }
    if (this.clock) this.finishTurn(this.clock.cursor);
    this.turnBoundaries.push(this.session.items.length);
    this.turnId = id2;
    this.meta.turns++;
    this.day(start).turns++;
    this.meta.state = "running";
    this.clock = new TurnClock(start);
    this.lastUser = void 0;
    this.lastCall = void 0;
    this.pendingAnswer = this.pendingUser = void 0;
  }
  finishTurn(end) {
    if (!this.clock) return;
    this.flushUser();
    this.flushAnswer();
    if (this.frame) this.step(emptyUsage(), "estimate");
    add(this.day(this.clock.start).timing, this.clock.finish(end));
    this.clock = void 0;
    this.lastCall = void 0;
    this.turnId = "";
  }
  rememberAnswer(text2) {
    if (!text2 || this.frame?.answer) return;
    const last = this.lastStep?.answer;
    if (!this.frame && last && this.lastStep?.turn === this.meta.turns && this.session.items[last - 1].preview === preview(text2))
      return;
    this.pendingAnswer = { text: text2, time: this.time };
  }
  flushAnswer() {
    const pending = this.pendingAnswer;
    if (!pending) return;
    this.pendingAnswer = void 0;
    this.message({ role: "assistant", content: pending.text });
  }
  flushUser() {
    if (!this.pendingUser) return;
    const user = this.pendingUser;
    this.pendingUser = void 0;
    this.message({ role: "user", content: user.text });
  }
  begin() {
    if (this.frame || this.passive) return;
    this.flushBase();
    this.turn("");
    this.flushUser();
    this.frame = {
      boundary: this.session.items.length,
      parts: { ...this.parts },
      weights: { ...this.weights },
      calls: [],
      thoughts: [],
      generated: emptyBill()
    };
    this.recordInStep = false;
  }
  message(p) {
    const pieces = messages(p, this.detail);
    for (const piece of pieces) {
      if (piece.category === "system" && (piece.source === "model.base_instructions" || piece.text === this.base)) {
        this.basePending = false;
        if (this.base && this.base === piece.text && this.active.some((i) => i.source === "base_instructions" || i.source === "model.base_instructions"))
          continue;
        this.base = piece.text;
      } else if (piece.category !== "tools") this.flushBase();
      if (piece.category === "assistant") {
        this.pendingAnswer = void 0;
        this.begin();
      }
      if (piece.category === "user" && piece.source === "unknown" && this.meta.fork && !this.clock) {
        piece.category = "inject";
        piece.name = "fork";
      }
      if (piece.category === "user" && !this.passive) {
        if (!this.clock) this.turn("");
        this.pendingUser = void 0;
      }
      const measurement = pieces.length === 1 && piece.category === "assistant" ? this.counts.get(str(p.id)) : void 0;
      if (measurement != null) piece.tokens = measurement;
      const item = this.add(piece);
      if (measurement != null) item.metered = true;
      if (piece.category === "user") {
        this.lastUser = item.id;
        if (!this.passive) {
          this.meta.userCount++;
          this.meta.lastUser = preview(piece.text, 240);
          this.firstUser ||= this.meta.lastUser;
        }
      }
      if (this.passive) continue;
      if (piece.category === "assistant") {
        this.meta.answers++;
        if (this.frame) this.frame.answer = item.id;
      } else if (piece.category === "inject" || piece.category === "skill") {
        const selected = piece.category === "skill" && piece.name !== "host_skills.instructions" && !/host_skills|catalog/.test(piece.source || "");
        if (selected) tally(this.day().skills, item.name, this.time);
        this.event(selected ? "skill" : "inject", item.name, item, { delta: item.tokens, estimated: true });
      }
    }
  }
  step(usage, source, model) {
    if (this.passive) return;
    this.flushAnswer();
    this.begin();
    const f = this.frame, clock = this.clock;
    const n = this.upcoming;
    if (this.lastStep) this.lastStep.until = f.boundary;
    const input = usage.input || sum(f.parts);
    const delta = input - (this.lastStep ? this.lastStep.usage.input || sum(this.lastStep.parts) : 0);
    if (f.thoughts.length > 0 && usage.reasoning > 0) {
      let left = usage.reasoning;
      for (const [index, it] of f.thoughts.entries()) {
        const value = Math.round(left / (f.thoughts.length - index));
        this.parts.assistant += value - it.tokens;
        this.weights.reasoning += value - it.tokens;
        it.tokens = value;
        it.metered = f.thoughts.length === 1 || void 0;
        left -= value;
      }
    }
    const start = Math.min(clock.cursor, this.time);
    const step = {
      n,
      turn: this.meta.turns,
      time: this.time,
      start,
      end: this.time,
      boundary: f.boundary,
      until: this.session.items.length,
      parts: f.parts,
      usage,
      model: model || this.meta.model,
      window: this.meta.window,
      source,
      user: this.lastUser,
      answer: f.answer,
      calls: f.calls,
      delta
    };
    if (this.pendingCompaction) {
      this.pendingCompaction.delta = input - this.lastWindowBeforeCompact;
      this.pendingCompaction.estimated = source === "estimate" || void 0;
      this.pendingCompaction.step = n;
      this.pendingCompaction = void 0;
    }
    this.session.steps.push(step);
    this.lastStep = step;
    this.meta.steps++;
    const day = this.day(step.start);
    day.steps++;
    add(day.usage, usage);
    add(day.billed, bill(f.weights, usage, f.generated));
    const long = usage.input > 272e3;
    const bucket = day.byModel.find((m) => m.model === step.model && m.long === long);
    if (bucket) Object.assign(bucket, add({ ...usage }, bucket));
    else day.byModel.push({ model: step.model, long, ...usage });
    clock.span("wait", start, this.time);
    clock.cursor = this.time;
    if (source !== "estimate") {
      this.meta.measured = usage.total;
      this.lastMeasuredAt = Math.max(f.boundary, f.answer || 0, f.calls.at(-1) || 0, f.thoughts.at(-1)?.id || 0);
    } else this.warning("unmetered");
    this.recordInStep = source === "record";
    this.frame = void 0;
  }
  tokenRecord(p) {
    if (this.inherited) return;
    if (p.thread_id && p.thread_id !== this.meta.id) {
      this.warning("inherited");
      return;
    }
    const id2 = str(p.response_id);
    if (id2 && this.seen.has(id2)) return;
    if (id2) this.seen.add(id2);
    const usage = usageOf(p.usage);
    if (!usage.total) return;
    this.lastRecord = usageOf(p.thread_token_usage).total;
    if (!this.frame && this.lastRecord > 0 && this.lastRecord === this.lastCount && this.lastStep?.source === "count" && this.lastStep.usage.total === usage.total && this.lastStep.usage.input === usage.input) {
      this.lastStep.source = "record";
      this.recordInStep = true;
      return;
    }
    this.step(usage, "record", modelOf(p.model));
  }
  tokenCount(p) {
    if (this.inherited) return;
    const info = obj(p.info);
    if (p.rate_limits) {
      const r = p.rate_limits;
      const slots = ["primary", "secondary"].flatMap((key) => {
        const v = r[key];
        return typeof v?.used_percent === "number" ? [
          {
            name: str(r.limit_id) || key,
            used: num(v.used_percent),
            minutes: num(v.window_minutes) || void 0,
            resets: num(v.resets_at) * 1e3 || void 0
          }
        ] : [];
      });
      if (slots.length) this.session.limits = slots;
    }
    const last = usageOf(info.last_token_usage);
    const total = usageOf(info.total_token_usage);
    this.meta.window = num(info.model_context_window) || this.meta.window;
    if (!last.total && !total.total) return;
    const repeat = total.total > 0 ? total.total === this.lastCount : !this.frame && !this.pendingAnswer && !this.pendingUser && last.total === this.lastStep?.usage.total && last.input === this.lastStep?.usage.input;
    const shadow = this.recordInStep && !this.frame || total.total > 0 && total.total === this.lastRecord;
    if (!shadow && !repeat && (!this.pendingCompaction || this.frame) && last.total) this.step(last, "count");
    if (!last.total && total.total && this.lastRecord === -1 && total.total > this.lastCount) {
      const base = mergeDays([...this.days.values()]).usage;
      const diff = emptyUsage();
      for (const k of Object.keys(diff)) diff[k] = Math.max(0, total[k] - base[k]);
      if (diff.total) this.step(diff, "count");
    }
    if (this.lastStep) {
      this.lastStep.window = this.meta.window;
      if (!this.frame) this.lastStep.until = this.session.items.length;
    }
    if (last.total) {
      this.meta.measured = last.total;
      if (this.pendingCompaction) this.lastMeasuredAt = this.session.items.length;
    }
    if (total.total) this.lastCount = total.total;
  }
  call(p) {
    const name = toolName(p);
    const args = str(p.input ?? p.arguments) || pretty(p.arguments ?? p.action ?? p.input ?? p);
    this.begin();
    const item = this.add({
      category: "assistant",
      kind: "call",
      name,
      text: args,
      source: str(p.namespace) || void 0
    });
    const call = { it: item, args, time: this.time, activity: false, skills: /* @__PURE__ */ new Set() };
    if (p.call_id || p.id) this.calls.set(str(p.call_id ?? p.id), call);
    this.lastCall = call;
    if (this.passive) return;
    this.frame?.calls.push(item.id);
    tally(this.day().tools, name, this.time);
    const parsed = parseObject(args);
    const actor = agentTool.exec(name)?.[1];
    if (actor) {
      const target2 = str(parsed.target ?? parsed.id ?? parsed.agent_id ?? parsed.task_name) || list(parsed.ids).join(", ");
      const kind = actor === "spawn_agent" ? "delegate" : actor.startsWith("wait") ? "wait" : /interrupt|close/.test(actor) ? "stop" : "message";
      call.target = target2;
      this.agent(kind, this.meta.id, target2, str(parsed.message ?? parsed.prompt) || args, item);
    }
    if (/request_user_input|ask_user/.test(name)) this.event("question", name, item);
    if (/update_plan|todo_write/.test(name)) this.event("plan", name, item);
    if (/web_search|web\.run/.test(name)) this.event("web", str(parsed.query) || name, item);
  }
  command(data, output, call, source) {
    const loc = this.location(call);
    const command2 = makeCommand(loc, data, output, this.save, this.meta.cwd, source);
    if (!command2.text) return;
    const index = this.session.commands.push(command2) - 1;
    for (const program of command2.programs) tally(this.day().programs, program, this.time);
    this.session.files.push(...commandFiles(command2, index, data.parsed_cmd, output));
    if (call) {
      call.activity = true;
      call.command = index;
    }
    if (command2.status === "failed" || command2.status === "aborted") {
      this.event("error", command2.programs[0] || command2.source, call?.it);
      if (call) call.it.error = true;
    }
    const pattern = /(?:^|[\\/])([^"'\s\\/]{1,100})[\\/]SKILL\.md\b/gi;
    if (/(?:^|[\s;&|])(?:cat|sed|head|read|less|bat|Get-Content|tail)\s/i.test(command2.text) && command2.status !== "failed") {
      for (const match of command2.text.matchAll(pattern)) {
        const skill = match[1];
        if (call?.skills.has(skill)) continue;
        call?.skills.add(skill);
        tally(this.day().skills, skill, this.time);
        this.event("skill", skill, call?.it);
      }
    }
  }
  output(p) {
    const id2 = str(p.call_id);
    const call = id2 ? this.calls.get(id2) : void 0;
    const body = contentOf(p.output ?? p.result ?? p.content, this.detail);
    const name = call?.it.name ?? (p.name ? toolName(p) : "tool");
    const output = body.text;
    const detail = parseObject(output);
    const status = statusOf(detail.metadata ?? detail, output);
    const error = status.status === "failed" || status.status === "aborted" || !!p.is_error;
    const injected = !call && !!p.name && !id2;
    if (!this.passive && call && !call.activity && dispatch.test(name)) {
      const args = parseObject(call.args);
      const seconds = detail.metadata?.duration_seconds;
      const data = {
        ...args,
        ...detail.metadata,
        exit_code: status.exit ?? detail.metadata?.exit_code,
        duration: status.duration ?? (typeof seconds === "number" ? seconds * 1e3 : void 0),
        status: error ? "failed" : status.status
      };
      this.command(data, str(detail.output) || output, call, name);
    }
    const skills = Array.from(call?.skills || []);
    const item = this.add({
      ...body,
      category: injected ? "inject" : skills.length ? "skill" : "tool",
      kind: "result",
      name: skills.length ? skills.join(", ") : name,
      source: name
    });
    const reported = !!call?.it.error;
    item.error = reported || error || void 0;
    if (call) {
      item.pair = call.it.id;
      item.turn = call.it.turn;
      item.step = call.it.step;
      call.it.pair = item.id;
      call.it.error = item.error;
      this.calls.delete(id2);
      if (this.lastCall === call) this.lastCall = void 0;
    }
    if (this.passive) return;
    if (injected) this.event("inject", name, item, { delta: item.tokens, estimated: true });
    if (call) {
      const loc = this.location(call);
      if (!call.activity)
        this.session.files.push(...simpleToolFiles(loc, name, call.args, this.meta.cwd, this.save, error));
      if (agentTool.test(name)) {
        const target2 = str(detail.agent_id ?? detail.agentId ?? detail.thread_id);
        const event = this.session.agents.find((e) => e.item === call.it.id);
        if (event && target2) event.to = target2;
      }
      if (call.it.error) item.error = true;
      const clock = this.clock;
      if (clock) {
        clock.span("tools", call.time, this.time);
        if (!this.frame) clock.cursor = Math.max(clock.cursor, this.time);
      }
    }
    if (error && !reported && call?.command == null) this.event("error", name, item);
    if (this.lastStep && this.lastStep.n === item.step) {
      this.lastStep.end = Math.max(this.time, this.lastStep.end);
      this.lastStep.until = this.session.items.length;
    }
  }
  response(p) {
    switch (p.type) {
      case "message":
        this.message(p);
        break;
      case "additional_tools":
      case "tool_search_output": {
        const tools = schemas(p.tools);
        for (const tool of tools) {
          const prior = this.active.filter((it) => it.kind === "schema" && it.name === tool.name);
          if (prior.length) this.remove(prior);
          this.add(tool);
        }
        break;
      }
      case "function_call":
      case "custom_tool_call":
      case "local_shell_call":
      case "web_search_call":
      case "tool_search_call":
      case "image_generation_call":
        this.call(
          p.type.endsWith("_call") && !p.name ? { ...p, name: p.type === "local_shell_call" ? "shell" : p.type } : p
        );
        break;
      case "function_call_output":
      case "custom_tool_call_output":
      case "tool_result":
        this.output(p);
        break;
      case "reasoning": {
        this.begin();
        const summary2 = contentOf(p.summary, this.detail);
        const it = this.add({
          ...summary2,
          category: "assistant",
          kind: "reasoning",
          name: "reasoning",
          tokens: this.counts.get(str(p.id)) ?? estimate(summary2.text)
        });
        this.frame?.thoughts.push(it);
        break;
      }
      case "agent_message": {
        const body = contentOf(p.content, this.detail);
        const item = this.add({
          ...body,
          kind: "agent",
          name: str(p.author) || "agent",
          category: "inject",
          source: str(p.recipient)
        });
        const from = str(p.author), to = str(p.recipient);
        if (this.meta.parent && !this.firstUser) this.firstUser = preview(body.text);
        this.agent(
          /FINAL_ANSWER|task_complete|<subagent_notification>/.test(body.text) ? "report" : "message",
          from,
          to,
          body.text,
          item
        );
        break;
      }
      case "compaction":
      case "compaction_summary": {
        const text2 = str(p.text ?? p.summary ?? p.message);
        this.add({ category: "inject", kind: "summary", name: "compaction", text: text2, source: "Codex" });
        if (!text2) this.warning("opaqueSummary");
        break;
      }
      case "configuration_update":
        if (str(p.reasoning?.effort)) this.meta.effort = p.reasoning.effort;
        break;
      case "ghost_snapshot":
        break;
      default:
        if (p.type) this.warning("unknownItems");
    }
  }
  compact(p) {
    if (this.frame && !this.inherited) this.step(emptyUsage(), "estimate");
    const last = this.lastStep;
    if (last && (p.compaction_response_id && this.seen.has(p.compaction_response_id) || !last.answer && !last.calls.length && last.source === "record"))
      last.compact = true;
    this.lastWindowBeforeCompact = this.meta.measured || sum(this.parts);
    const before = sum(this.parts);
    const replacement = list(p.replacement_history);
    this.remove([...this.active]);
    this.calls.clear();
    this.lastCall = void 0;
    this.restoring = true;
    this.basePending = !!this.base;
    if (replacement.length) {
      for (const raw of replacement) this.response(obj(raw));
    } else {
      this.flushBase();
      this.add({
        category: "inject",
        name: "compaction",
        kind: "summary",
        text: str(p.message ?? p.summary),
        source: "Codex"
      });
      this.warning("incompleteCompaction");
    }
    this.flushBase();
    this.restoring = false;
    if (!this.inherited) {
      this.meta.compactions++;
      this.pendingCompaction = this.event(
        "compact",
        "compaction",
        this.active.find((it) => it.kind === "summary"),
        { delta: sum(this.parts) - before, estimated: true }
      );
    }
    this.meta.measured = void 0;
    this.lastMeasuredAt = -1;
  }
  completed(p) {
    const item = obj(p.item);
    const type = str(item.type);
    const id2 = str(item.id);
    const key = type + "|" + id2;
    if (id2 && this.pairedItems.has(key)) return;
    if (id2) this.pairedItems.add(key);
    const start = num(p.started_at_ms), end = num(p.completed_at_ms);
    if (p.content_token_count != null && id2) this.counts.set(id2, num(p.content_token_count));
    const clock = this.clock;
    if (userKinds.has(type)) {
      const content = contentOf(item.content, false).text;
      if (content && !this.lastUser) this.pendingUser = { text: content, time: this.time };
      return;
    }
    if (type === "AgentMessage" || type === "Reasoning") {
      clock?.span(type === "Reasoning" ? "reasoning" : "answer", start, end);
      if (type === "AgentMessage") this.rememberAnswer(contentOf(item.content, false).text);
      return;
    }
    if (type === "ContextCompaction" || type === "Plan" || type === "FunctionCallOutput") return;
    const call = this.calls.get(str(item.call_id ?? id2)) ?? this.lastCall;
    const loc = this.location(call);
    const duration = durationMs(item.duration ?? item.durationMs);
    if (clock) clock.span("tools", start || (duration ? this.time - duration : this.time), end || this.time);
    if (type === "CommandExecution") {
      this.command(
        item,
        str(item.aggregated_output ?? item.formatted_output ?? item.stdout) || str(item.stderr),
        call,
        "shell"
      );
    } else if (type === "FileChange") {
      const failed = statusOf(item).status === "failed";
      this.session.files.push(...changesOf(loc, item.changes, this.meta.cwd, this.save, failed));
      if (failed) {
        this.event("error", "apply_patch", call?.it);
        if (call) call.it.error = true;
      }
      if (call) call.activity = true;
    } else if (type === "ImageView") {
      if (str(item.path))
        this.session.files.push({
          ...loc,
          kind: "image",
          tool: "view_image",
          path: resolveFile(this.meta.cwd, item.path)
        });
      if (call) call.activity = true;
    } else if (type === "SubAgentActivity" || type === "CollabAgentToolCall") {
      const target2 = str(item.agent_thread_id) || list(item.receiver_thread_ids).join(", ") || str(item.agent_path);
      const existing = call && this.session.agents.find((e) => e.item === call.it.id && e.kind !== "report");
      if (item.kind === "completed") {
        this.agent("complete", target2, this.meta.id, "");
      } else if (existing) {
        if (target2) existing.to = target2;
      } else
        this.agent(
          item.kind === "started" || item.tool === "spawnAgent" ? "delegate" : "message",
          this.meta.id,
          target2,
          str(item.agent_path),
          call?.it
        );
    } else if (type === "McpToolCall" || type === "DynamicToolCall") {
      const name = [item.server ?? item.namespace, item.tool].filter(Boolean).join(".");
      if (name && call?.it.name !== name) tally(this.day().tools, name, this.time);
      if (item.success === false || item.result?.isError) {
        this.event("error", name, call?.it);
        if (call) call.it.error = true;
      }
    } else if (type === "WebSearch" || type === "Extension" && /web|search/i.test(str(item.kind))) {
      this.event("web", str(item.query) || str(item.action?.url) || "web", call?.it);
      if (!call?.it.name.includes("web_search")) tally(this.day().tools, "web_search", this.time);
    }
  }
  eventMsg(p) {
    if (this.inherited) return;
    switch (p.type) {
      case "task_started":
      case "turn_started": {
        const time = timestamp(p.started_at, this.time);
        this.turn(str(p.turn_id), time, true);
        this.settings(p);
        break;
      }
      case "thread_settings_applied":
        this.settings(obj(p.thread_settings));
        break;
      case "token_count":
        this.tokenCount(p);
        break;
      case "item_completed":
        this.completed(p);
        break;
      case "user_message": {
        if (!this.clock) this.turn(str(p.turn_id));
        const msg = str(p.message);
        if (!this.lastUser || this.session.items[this.lastUser - 1]?.preview !== preview(msg))
          this.pendingUser = { text: msg, time: this.time };
        break;
      }
      case "agent_message":
        this.rememberAnswer(str(p.message));
        break;
      case "task_complete":
      case "turn_complete":
      case "turn_aborted": {
        if (this.clock && num(p.duration_ms) && this.time - num(p.duration_ms) > 0)
          this.clock.start = this.time - num(p.duration_ms);
        this.finishTurn(this.time);
        this.meta.state = p.type === "turn_aborted" ? "aborted" : p.error ? "failed" : "done";
        if (this.meta.state !== "done")
          this.event("error", str(p.reason ?? p.error?.message) || p.type, void 0, {
            step: this.lastStep?.n ?? this.upcoming
          });
        break;
      }
      case "error":
        this.event("error", str(p.message) || "error");
        break;
      case "thread_rolled_back":
      case "turns_rolled_back": {
        const count = num(p.num_turns ?? p.turns);
        if (!count) break;
        const cutoff = this.turnBoundaries.at(-count) ?? 0;
        const old = sum(this.parts);
        this.remove(
          this.active.filter((it) => it.id > cutoff && it.category !== "system" && it.category !== "tools")
        );
        this.event("prune", "rollback × " + count, void 0, { delta: sum(this.parts) - old, estimated: true });
        this.turnBoundaries.splice(-count);
        this.meta.measured = void 0;
        break;
      }
      case "exec_command_end":
        this.completed({ item: { ...p, type: "CommandExecution", id: p.call_id } });
        break;
      case "patch_apply_end":
        this.completed({ item: { ...p, type: "FileChange", id: p.call_id } });
        break;
      case "view_image_tool_call":
        this.completed({ item: { ...p, type: "ImageView", id: p.call_id } });
        break;
      case "mcp_tool_call_end":
        this.completed({ item: { ...p, ...p.invocation, type: "McpToolCall", id: p.call_id } });
        break;
      case "collab_agent_spawn_end":
      case "collab_agent_interaction_end": {
        const call = this.calls.get(str(p.call_id));
        const target2 = str(p.new_thread_id ?? p.receiver_thread_id ?? p.agent_id);
        const existing = call && this.session.agents.find((e) => e.item === call.it.id);
        if (existing && target2) existing.to = target2;
        else if (!existing)
          this.agent(
            p.type === "collab_agent_spawn_end" ? "delegate" : "message",
            this.meta.id,
            target2,
            str(p.prompt),
            call?.it
          );
        break;
      }
    }
  }
  ingest(row, line, inherited = false) {
    this.line = line;
    this.inherited = inherited;
    this.time = timestamp(row.timestamp, this.time || this.source.mtime);
    const p = obj(row.payload);
    if (!inherited) {
      this.meta.updated = Math.max(this.time, this.meta.updated);
      if (!this.meta.started) this.meta.started = this.time;
    }
    switch (row.type) {
      case "session_meta":
        if (!inherited) this.metadata(p);
        break;
      case "response_item":
        this.response(p);
        break;
      case "turn_context":
        if (!inherited) {
          if (this.clock) this.turn(str(p.turn_id));
          this.settings(p);
        }
        break;
      case "token_usage_record":
        this.tokenRecord(p);
        break;
      case "event_msg":
        this.eventMsg(p);
        break;
      case "compacted":
        this.compact(p);
        break;
    }
  }
  finish() {
    this.inherited = false;
    this.finishTurn(this.time);
    this.flushBase();
    const { meta } = this;
    if (this.lastStep) this.lastStep.until = this.session.items.length;
    meta.started ||= this.source.mtime;
    meta.updated ||= meta.started;
    meta.project = meta.cwd.split(/[\\/]/).filter(Boolean).at(-1) || meta.cwd || placeholder;
    meta.title ||= this.firstUser || meta.agent || meta.agentPath || meta.id;
    meta.days = Array.from(this.days.values()).sort((a, b) => a.date.localeCompare(b.date));
    if (!meta.days.length) meta.days.push(emptyDay(dayKey(meta.updated)));
    const total = mergeDays(meta.days);
    meta.usage = total.usage;
    meta.billed = total.billed;
    meta.timing = total.timing;
    meta.parts = this.parts;
    meta.current = sum(this.parts);
    if (meta.measured && this.lastMeasuredAt >= 0) {
      const after = this.active.filter((it) => it.id > this.lastMeasuredAt && it.category !== "assistant");
      meta.current = meta.measured + after.reduce((n, i) => n + i.tokens, 0);
    }
    if (!meta.window) this.warning("noWindow");
    if (!this.hasMeta) this.warning("noMeta");
    meta.errors = this.session.events.filter((e) => e.kind === "error").length;
    if (meta.state === "running" && Date.now() - meta.updated > 15 * 60 * 1e3) meta.state = "unknown";
    return { session: this.session, bodies: this.bodies };
  }
};

// src/server/read.ts
async function referencedPage(head, ordinal, offset) {
  if (!head.previous) return head;
  let candidate = head;
  while (candidate) {
    let bytes = 0;
    for await (const entry of lines(candidate.path, ordinal)) {
      if (!offset && entry.line === 1) {
        const base = entry.row?.payload?.history_base;
        if (base?.thread_id === candidate.id && ordinal <= num(base.end_ordinal_exclusive)) break;
        return candidate;
      }
      bytes += entry.bytes;
      if (bytes > offset) break;
      if (entry.line === ordinal && bytes === offset) return candidate;
    }
    candidate = candidate.previous;
  }
}
async function readSession(src, sources, detail = true) {
  const parser = new Rollout(src, detail);
  const seen = /* @__PURE__ */ new Set();
  async function read(file, depth = 0, until) {
    if (seen.has(file.path) || depth > 8) {
      parser.warning("missingParent");
      return;
    }
    seen.add(file.path);
    let inheritedUntil = 0, valid = 0;
    for await (const { row, line } of lines(file.path, until)) {
      if (!row) {
        parser.warning("malformed");
        continue;
      }
      valid++;
      const payload = obj(row.payload);
      if (row.type === "session_meta") {
        if (valid === 1) inheritedUntil = num(payload.subagent_history_start_ordinal);
        if (depth === 0 && valid === 1) parser.ingest(row, line);
        const base = obj(payload.history_base);
        const parentId = str(base.thread_id);
        if (parentId && num(base.end_ordinal_exclusive)) {
          const same = parentId === file.id;
          const head = same ? file.previous : sources.get(parentId);
          const ordinal = num(base.end_ordinal_exclusive);
          try {
            const parent = head && await referencedPage(head, ordinal, num(base.end_byte_offset));
            if (!parent) parser.warning("missingParent");
            else {
              if (!same) parser.warning("inherited");
              await read(parent, depth + Number(!same), ordinal);
            }
          } catch {
            parser.warning("missingParent");
          }
        }
        continue;
      }
      if (inheritedUntil && valid === 2) {
        inheritedUntil = 0;
        let start = 0;
        for await (const r of lines(file.path, until)) {
          const p = obj(r.row?.payload);
          if (p.type === "task_started") start = r.line;
          if (p.type === "thread_settings_applied" && p.thread_id === file.id) {
            inheritedUntil = r.line - 1;
            break;
          }
          if (r.row?.type === "token_usage_record" && p.thread_id === file.id) {
            inheritedUntil = Math.max(0, start - 1);
            break;
          }
        }
      }
      const inherited = depth > 0 || line <= inheritedUntil;
      if (inherited) parser.warning("inherited");
      parser.ingest(row, line, inherited);
    }
    if (!valid) throw Error("Empty or unrecognized session");
  }
  await read(src);
  return parser.finish();
}

// src/server/demo.ts
var examples = [
  ["优化搜索页的首屏加载速度", "atlas-web"],
  ["排查缓存未命中的原因", "atlas-web"],
  ["补齐移动端导航测试", "atlas-web"],
  ["迁移任务队列到新版本", "worker-kit"],
  ["检查 API 的分页边界", "atlas-api"],
  ["梳理组件库中的色彩变量", "prism-ui"],
  ["评估索引对查询耗时的影响", "atlas-api"],
  ["完善本地开发文档", "worker-kit"],
  ["整理无障碍验收清单", "prism-ui"],
  ["提取共享的时间格式化工具", "atlas-web"],
  ["校对发布说明", "prism-ui"],
  ["生成接口测试数据", "atlas-api"],
  ["比较图片压缩方案", "atlas-web"],
  ["为离线模式补充测试", "atlas-web"],
  ["梳理路由组件依赖", "atlas-web"],
  ["比较静态资源体积", "atlas-web"],
  ["验证键盘导航", "atlas-web"],
  ["复核端到端指标", "atlas-web"]
];
var projects = [
  "src/pages/Search.tsx",
  "src/api/client.ts",
  "src/components/FilterBar.tsx",
  "src/styles/base.css",
  "tests/search.spec.ts",
  "src/hooks/useQuery.ts",
  "src/cache.ts",
  "src/main.ts"
];
var commands = [
  'rg -n "search" src',
  "cat src/pages/Search.tsx",
  "git diff --stat",
  "pnpm test --filter search",
  'sed -n "1,90p" src/api/client.ts',
  "cat .agents/skills/performance/SKILL.md",
  "pnpm build",
  "git status --short"
];
var agentNames = ["routes", "bundle", "accessibility", "benchmark"];
var text = "建议先拆出首屏不需要的模块，再测量关键路径。保留搜索框、筛选条件和首屏结果，延迟加载高级面板与历史记录。";
var models = ["gpt-5.4", "gpt-5.2-codex", "gpt-5.4-mini"];
var id = (i) => "example-" + i;
function demoData(now = Date.now()) {
  return examples.map(([title, project], i) => {
    const agent = i >= 14, root = i === 0;
    const rounds = root ? 7 : agent ? 2 : 2 + i % 4;
    const count = root ? 56 : agent ? 16 : rounds * (2 + i % 6);
    const start = now - (agent ? 24e5 - i * 2e4 : root ? 27e5 : i * i % 39 * 864e5 + i * 35e5);
    let time = start, line = 0, total = 0, win = 192e3;
    const parser = new Rollout({
      id: id(i),
      archived: i === 7 || i === 11,
      format: "demo",
      mtime: time,
      title,
      revision: "demo"
    });
    function add2(type, payload) {
      parser.ingest({ type, timestamp: new Date(time).toISOString(), payload }, ++line);
    }
    const ev = (type, p = {}) => add2("event_msg", { type, ...p });
    const item = (type, p = {}) => add2("response_item", { type, ...p });
    const completed = (type, p, ms) => ev("item_completed", {
      item: { type, id: "c" + line, ...p },
      started_at_ms: time - ms,
      completed_at_ms: time
    });
    const message = (role, body, kind) => ({
      type: "message",
      role,
      content: [{ type: role === "assistant" ? "output_text" : "input_text", text: body }],
      internal_chat_message_metadata_passthrough: {
        content_item_kinds: [kind ?? (role === "user" ? "user.text" : "unknown")]
      }
    });
    const base = "# 代码协作说明\n\n你是一个工程助手。请先确认当前项目的约束，保留已有改动。\n\n## 验证\n\n- 运行变更涉及的测试\n- 报告实测结果和剩余不确定性\n";
    const tools = {
      type: "additional_tools",
      tools: [
        "exec_command",
        "apply_patch",
        "view_image",
        "update_plan",
        "spawn_agent",
        "send_message",
        "wait_agent"
      ].map((name) => ({
        name,
        type: "function",
        description: "Workspace tool · " + name,
        parameters: { type: "object", properties: { path: { type: "string" }, query: { type: "string" } } }
      }))
    };
    const system = message("developer", base, "model.base_instructions");
    const input = message("user", title + "。先定位瓶颈，记录基线，然后实现修改并跑测试。");
    add2("session_meta", {
      id: id(i),
      cwd: "/workspace/" + project,
      model_provider: "openai",
      cli_version: "0.180.0",
      originator: "Codex",
      git: { branch: "feat/search-performance" },
      base_instructions: { text: base },
      ...agent ? {
        parent_thread_id: id(i === 17 ? 14 : 0),
        agent_nickname: agentNames[i - 14],
        agent_path: "/root/" + agentNames[i - 14],
        agent_role: i === 17 ? "reviewer" : "worker"
      } : {}
    });
    let j = 0;
    for (let r = 0; r < rounds; r++) {
      const turn_id = "turn-" + r;
      ev("task_started", { turn_id, model_context_window: win });
      const model = models[(i + (root && r >= 5 ? 1 : 0)) % models.length];
      if (!r) {
        add2("response_item", tools);
        add2("response_item", system);
        add2(
          "response_item",
          message(
            "developer",
            "## 项目技能\n- performance · 分析加载耗时\n- testing · 浏览器回归测试",
            "host_skills.instructions"
          )
        );
        add2(
          "response_item",
          message(
            "user",
            "# AGENTS.md instructions\n\n使用 pnpm 执行测试。保持 TypeScript 严格模式，提交前做键盘巡检。",
            "agents_md.instructions"
          )
        );
      }
      add2("turn_context", {
        turn_id,
        model,
        effort: "high",
        collaboration_mode: { mode: r === 0 ? "plan" : "default" }
      });
      add2(
        "response_item",
        r ? message(
          "user",
          [
            "继续，试一下拆分模块。",
            "缓存命中的情况怎么样？",
            "请补充慢网测试。",
            "看一下移动端。",
            "验证回归并比较数据。",
            "整理成一份变更摘要。"
          ][r - 1]
        ) : input
      );
      for (let k = 0; k < count / rounds; k++, j++) {
        const last = k === count / rounds - 1;
        const duration = 4600 + i * 91 + (j + i) * 5683 % 17300;
        time += duration;
        if (root && j === 34) {
          add2("compacted", {
            replacement_history: [
              tools,
              { ...system, content: [{ type: "input_text", text: base + "\n记录包体积与慢网模式数据。" }] },
              input,
              { type: "compaction", text: "已完成资源分析和路由拆分。下一步进行移动端与慢网回归测试。" }
            ]
          });
        }
        const agentIndex = root && [1, 3, 6].includes(j) ? 14 + [1, 3, 6].indexOf(j) : i === 14 && j === 2 ? 17 : -1;
        const ask = agentIndex !== -1;
        const cmd = commands[(i + j) % commands.length];
        const patch = !ask && j % 9 === 4;
        const failed = !ask && j % 16 === 3;
        const code = failed ? 1 : 0;
        const call_id = "call-" + j;
        const diff = "*** Begin Patch\n*** Update File: " + projects[j % projects.length] + '\n@@\n-import { History } from "./History"\n+const History = lazy(() => import("./History"))\n+// Load the panel only on demand.\n*** End Patch';
        const reasoning = 230 + (j + i) * 97 % 1120;
        completed("Reasoning", {}, Math.round(duration * 0.46));
        item("reasoning", {
          summary: [{ type: "summary_text", text: "检查依赖图和首屏资源，核对测试覆盖范围。" }]
        });
        if (last || k % 4 === 1) {
          const reply = last ? "### 验证结果\n\n" + text + "\n\n| 指标 | 修改前 | 修改后 |\n| --- | ---: | ---: |\n| 初始包 | 312 KB | 218 KB |\n| LCP | 2.9 s | 2.1 s |\n\n- 单元测试已通过\n- 键盘导航可用" : "我会逐个检查路由入口和依赖，确认哪些资源可以延迟加载。";
          time += Math.round(duration * 0.18);
          completed("AgentMessage", { content: [{ text: reply }] }, Math.round(duration * 0.18));
          add2("response_item", { ...message("assistant", reply), phase: last ? "final_answer" : "commentary" });
        }
        if (!last) {
          if (ask)
            item("function_call", {
              name: "spawn_agent",
              call_id,
              arguments: JSON.stringify({
                task_name: agentNames[agentIndex - 14],
                message: examples[agentIndex][0] + "，独立验证并汇报。"
              })
            });
          else if (patch) item("custom_tool_call", { name: "apply_patch", call_id, input: diff });
          else
            item("function_call", {
              name: "exec_command",
              call_id,
              arguments: JSON.stringify({ cmd, workdir: "/workspace/" + project })
            });
        }
        const input_tokens = 7800 + (root && j >= 34 ? j - 32 : j) * 4430 + j * 191 % 880;
        const output_tokens = reasoning + 310 + (j + i) * 311 % 1650;
        const usage = {
          input_tokens,
          cached_input_tokens: Math.max(0, input_tokens - 4120 - j % 5 * 910),
          output_tokens,
          reasoning_output_tokens: reasoning,
          total_tokens: input_tokens + output_tokens
        };
        total += usage.total_tokens;
        add2("token_usage_record", {
          thread_id: id(i),
          response_id: "resp-" + j,
          model,
          usage,
          thread_token_usage: { total_tokens: total }
        });
        if (!last) {
          const ms = 1200 + j * 1921 % 8200;
          time += ms;
          let output = "";
          if (ask) {
            completed("SubAgentActivity", { kind: "started", agent_thread_id: id(agentIndex) }, ms);
            output = JSON.stringify({ agent_id: id(agentIndex), status: "started" });
          } else if (patch) output = "Success. Updated " + projects[j % projects.length];
          else {
            output = failed ? "Error: expected first result to receive focus\n1 failed · 42 passed" : cmd.startsWith("rg") ? "src/pages/Search.tsx:30:  return <Search />\nsrc/api/client.ts:22:  return search(query)" : cmd.includes("SKILL") ? "# Performance\n\n将脚本加载时间、网络耗时、绘制耗时分别对比。" : [
              "// Search route\nconst results = await client.search(query)\nreturn results.map(toViewModel)\n",
              "Build complete · 218 KB\n42 passed, 0 failed\n"
            ][j % 2].repeat(95 + j * 7 % 130);
            completed(
              "CommandExecution",
              {
                command: ["/bin/bash", "-lc", cmd],
                duration_ms: ms,
                aggregated_output: output,
                exit_code: code,
                status: failed ? "failed" : "completed"
              },
              ms
            );
          }
          item(patch ? "custom_tool_call_output" : "function_call_output", {
            call_id,
            output: ask || patch ? output : "Process exited with code " + code + "\nOutput:\n" + output
          });
        }
        ev("token_count", {
          info: { last_token_usage: usage, total_token_usage: { total_tokens: total }, model_context_window: win },
          rate_limits: {
            limit_id: "codex",
            primary: { used_percent: 32, window_minutes: 300, resets_at: Math.floor(now / 1e3) + 7200 }
          }
        });
        if (root && [13, 22, 31, 42].includes(j))
          item("agent_message", {
            author: id(14 + [13, 22, 31, 42].indexOf(j)),
            recipient: id(i),
            content: [{ text: "FINAL_ANSWER\n" + text }]
          });
        if (root && [7, 16, 26].includes(j))
          item("agent_message", {
            author: id(14 + [7, 16, 26].indexOf(j)),
            recipient: id(i),
            content: [{ text: "已定位相关模块，正在运行回归测试。" }]
          });
      }
      ev("task_complete", { turn_id });
      time += 24e3;
    }
    return parser.finish();
  });
}

// src/server/store.ts
var DataError = class extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
  status;
};
function memberOf(session) {
  const own = session.items.filter((it) => !it.inherited && !it.restored);
  const last = own.findLast((it) => it.kind === "answer");
  const first = own.find((it) => it.kind === "agent" || it.category === "user");
  return {
    id: session.meta.id,
    events: session.agents,
    steps: session.steps.map(({ n, start, end, delta }) => ({ n, start, end, delta })),
    last: last?.preview,
    lastId: last?.id,
    lastFp: last?.fingerprint,
    first: first?.preview
  };
}
var Store = class {
  constructor(home2, demo2 = false) {
    this.home = home2;
    this.demo = demo2;
    if (demo2) {
      const dataset = demoData();
      this.demoSet = new Map(dataset.map((p) => [p.session.meta.id, p]));
      this.summaries = new Map(dataset.map((p) => [p.session.meta.id, p.session.meta]));
      this.members = new Map(dataset.map((p) => [p.session.meta.id, memberOf(p.session)]));
      this.revision++;
    }
  }
  home;
  demo;
  sources = /* @__PURE__ */ new Map();
  summaries = /* @__PURE__ */ new Map();
  members = /* @__PURE__ */ new Map();
  failures = /* @__PURE__ */ new Map();
  errors = 0;
  pending = /* @__PURE__ */ new Map();
  revision = 0;
  busy = false;
  scanning;
  loaded = /* @__PURE__ */ new Map();
  loading = /* @__PURE__ */ new Map();
  lastScan = 0;
  demoSet;
  async refresh(force = false) {
    if (this.demoSet) return;
    if (this.scanning) return this.scanning;
    if (!force && Date.now() - this.lastScan < 1800) return;
    this.scanning = this.scan().finally(() => {
      this.scanning = void 0;
    });
    return this.scanning;
  }
  async scan() {
    const { sources, errors } = await discover(this.home);
    let dirty = this.errors !== errors || this.sources.size !== sources.size;
    this.errors = errors;
    for (const [id2, old] of this.sources) {
      if (sources.get(id2)?.revision !== old.revision) {
        dirty = true;
        this.loaded.delete(id2);
        this.failures.delete(id2);
        this.pending.delete(id2);
        if (!sources.has(id2)) {
          this.summaries.delete(id2);
          this.members.delete(id2);
        }
      }
    }
    this.sources = sources;
    for (const src of [...sources.values()].sort((a, b) => b.mtime - a.mtime)) {
      if (this.summaries.get(src.id)?.revision !== src.revision && this.failures.get(src.id) !== src.revision)
        this.pending.set(src.id, src);
    }
    if (dirty) this.revision++;
    this.lastScan = Date.now();
    if (!this.busy) void this.process();
  }
  keep(src, session) {
    if (this.sources.get(src.id)?.revision !== src.revision) return false;
    this.summaries.set(src.id, session.meta);
    this.members.set(src.id, memberOf(session));
    this.failures.delete(src.id);
    this.pending.delete(src.id);
    this.revision++;
    return true;
  }
  async process() {
    this.busy = true;
    try {
      while (this.pending.size) {
        const src = this.pending.values().next().value;
        try {
          const { session } = await readSession(src, this.sources, false);
          this.keep(src, session);
        } catch {
          if (this.sources.get(src.id)?.revision === src.revision) {
            this.pending.delete(src.id);
            this.failures.set(src.id, src.revision);
            this.revision++;
          }
        }
        await new Promise((done) => setImmediate(done));
      }
    } finally {
      this.busy = false;
    }
  }
  async catalog(force = false) {
    await this.refresh(force);
    const sessions = [...this.summaries.values()].sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id));
    return {
      revision: this.revision,
      sessions,
      total: this.demoSet?.size ?? this.sources.size,
      pending: this.pending.size,
      errors: this.errors + this.failures.size,
      demo: this.demo,
      current: this.demoSet ? "example-0" : process.env.CODEX_THREAD_ID
    };
  }
  async complete() {
    await this.refresh();
    while (this.busy) await new Promise((r) => setTimeout(r, 30));
    return this.catalog();
  }
  async read(id2) {
    if (this.demoSet) {
      const parsed = this.demoSet.get(id2);
      if (!parsed) throw new DataError(404, "missing");
      return parsed;
    }
    await this.refresh();
    const cached = this.loaded.get(id2);
    if (cached) {
      this.loaded.delete(id2);
      this.loaded.set(id2, cached);
      return cached.parsed;
    }
    const src = this.sources.get(id2);
    if (!src) throw new DataError(404, "missing");
    const inflight = this.loading.get(src.revision);
    if (inflight) return inflight;
    const task = readSession(src, this.sources).then((parsed) => {
      if (this.keep(src, parsed.session)) {
        let size = 0;
        for (const body of parsed.bodies.values())
          size += body.text.length * 2 + (body.attachments || []).reduce((n, a) => n + (a.data?.length || 0), 0);
        this.loaded.set(id2, { parsed, size });
        let used = 0;
        for (const [key, entry] of [...this.loaded].reverse()) {
          used += entry.size;
          if ((used > 96 * 1024 * 1024 || this.loaded.size > 6 && key === this.loaded.keys().next().value) && key !== id2)
            this.loaded.delete(key);
        }
      }
      return parsed;
    }).catch(() => {
      throw new DataError(422, "unreadable");
    }).finally(() => this.loading.delete(src.revision));
    this.loading.set(src.revision, task);
    return task;
  }
  async fleet(id2) {
    if (!this.members.has(id2)) await this.read(id2);
    const all = this.summaries;
    const ids = /* @__PURE__ */ new Set([id2]);
    for (const key of ids) {
      const parent = all.get(key)?.parent;
      if (parent && all.has(parent)) ids.add(parent);
      for (const child of all.values()) if (child.parent === key) ids.add(child.id);
    }
    const members = [];
    for (const key of ids) {
      const member = this.members.get(key);
      if (member) members.push(member);
    }
    return { members };
  }
  async request(pathname, query) {
    if (pathname === "/api/catalog") {
      const catalog = await this.catalog(query.get("revision") === "-1");
      if (query.get("revision") === String(catalog.revision))
        return { revision: catalog.revision, pending: catalog.pending };
      return catalog;
    }
    const match = /^\/api\/sessions\/([a-zA-Z0-9_-]{1,128})(?:\/(fleet|body|search))?$/.exec(pathname);
    if (!match) throw new DataError(404, "missing");
    const [, id2, part] = match;
    if (part === "fleet") return this.fleet(id2);
    const { session, bodies } = await this.read(id2);
    if (!part) return session;
    if (part === "search") {
      const q = query.get("q")?.trim().toLowerCase().slice(0, 500);
      if (!q) return [];
      return session.items.filter(
        (it) => it.name.toLowerCase().includes(q) || it.source?.toLowerCase().includes(q) || bodies.get(it.id)?.text.toLowerCase().includes(q)
      ).map((it) => it.id);
    }
    const n = Number(query.get("id"));
    const body = bodies.get(n);
    if (!body || !Number.isInteger(n)) throw new DataError(404, "missing");
    if (query.get("fp") && session.items[n - 1]?.fingerprint !== query.get("fp"))
      throw new DataError(409, "changed");
    return body;
  }
};

// src/server/cli.ts
var { values, positionals } = (0, import_node_util2.parseArgs)({
  allowPositionals: true,
  options: {
    home: { type: "string" },
    session: { type: "string", short: "s" },
    port: { type: "string" },
    idle: { type: "string" },
    demo: { type: "boolean" },
    overview: { type: "boolean" },
    fleet: { type: "boolean" },
    panel: { type: "boolean" },
    "no-open": { type: "boolean" },
    json: { type: "boolean" },
    help: { type: "boolean", short: "h" },
    version: { type: "boolean", short: "v" },
    limit: { type: "string" }
  }
});
var command = positionals[0] || "open";
var demo = !!values.demo;
var home = (0, import_node_path4.resolve)(values.home || process.env.CODEX_HOME || (0, import_node_path4.join)((0, import_node_os.homedir)(), ".codex"));
var runtime = (0, import_node_path4.resolve)(process.env.CODEX_CONTEXT_RUNTIME || (0, import_node_path4.join)((0, import_node_os.homedir)(), ".cache", "codex-context-viewer"));
var descriptor = (0, import_node_path4.join)(runtime, shortHash(home + "|" + demo + "|v1") + ".json");
var port = Number(values.port ?? (demo ? 43128 : 43127));
var idle = Number(values.idle ?? (demo && command !== "serve" ? 30 : 0));
var current = demo ? "example-0" : !values.home && process.env.CODEX_THREAD_ID || "";
var target = values.session === "current" ? current : values.session || current;
var local = (s) => "http://127.0.0.1:" + s.port;
function location(s) {
  const query = new URLSearchParams({ key: s.key });
  if (!values.overview && target) query.set("session", target);
  if (!demo) query.set("from", current);
  if (!values.overview && target) {
    if (values.fleet) query.set("tab", "fleet");
    else if (values.panel) query.set("tab", "panel");
  }
  return local(s) + "/#" + query;
}
function launch(url) {
  const [cmd, ...args] = process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["rundll32.exe", "url.dll,FileProtocolHandler", url] : ["xdg-open", url];
  const child = (0, import_node_child_process.spawn)(cmd, args, { stdio: "ignore", detached: true });
  child.once("error", () => console.error("请手动打开本地链接 / Open the local link manually."));
  child.unref();
}
function report(connection, open) {
  const url = location(connection);
  if (values.json) console.log(JSON.stringify({ url, pid: connection.pid }));
  else console.log("Codex Context  ·  " + url);
  if (open && !values["no-open"]) launch(url);
}
async function check() {
  try {
    const data = JSON.parse((0, import_node_fs3.readFileSync)(descriptor, "utf8"));
    if (!Number.isInteger(data.port) || data.port < 1 || data.port > 65535 || !/^[\w-]{43}$/.test(data.key)) return;
    const res = await fetch(local(data) + "/api/ping", {
      headers: { authorization: "Bearer " + data.key },
      signal: AbortSignal.timeout(1200),
      redirect: "error"
    });
    if (res.ok && (await res.json()).ok) return data;
  } catch {
  }
}
function persist(connection) {
  (0, import_node_fs3.mkdirSync)(runtime, { recursive: true, mode: 448 });
  const info = (0, import_node_fs3.lstatSync)(runtime);
  if (!info.isDirectory() || process.getuid && (info.uid !== process.getuid() || info.mode & 18))
    throw Error("Unsafe viewer runtime directory");
  const tmp = descriptor + "." + process.pid;
  (0, import_node_fs3.writeFileSync)(tmp, JSON.stringify(connection), { mode: 384, flag: "wx" });
  (0, import_node_fs3.renameSync)(tmp, descriptor);
}
async function serve() {
  const viewer = createService(__dirname, home, demo, idle);
  const c = await viewer.listen(port, values.port === void 0);
  process.once("SIGINT", viewer.close);
  process.once("SIGTERM", viewer.close);
  try {
    persist(c);
    viewer.server.once("close", () => {
      try {
        if (JSON.parse((0, import_node_fs3.readFileSync)(descriptor, "utf8")).key === c.key) (0, import_node_fs3.unlinkSync)(descriptor);
      } catch {
      }
    });
  } catch (err) {
    if (command === "background") {
      viewer.close();
      throw err;
    }
    console.error("无法保存启动信息，使用 Ctrl+C 停止。");
  }
  if (process.send) {
    process.send(c);
    process.disconnect();
  } else report(c, true);
}
function detached() {
  const args = [__filename, "background", "--home", home, "--idle", String(idle)];
  if (values.port !== void 0) args.push("--port", String(port));
  if (demo) args.push("--demo");
  return new Promise((ok, fail) => {
    const child = (0, import_node_child_process.spawn)(process.execPath, args, { detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"] });
    child.once("error", fail);
    child.once("exit", () => fail(Error("无法启动查看器。请用 serve --no-open 查看诊断。")));
    child.once("message", (msg) => {
      child.unref();
      ok(msg);
    });
  });
}
async function summary() {
  const store = new Store(home, demo);
  let session;
  if (!target) throw Error("无法识别当前会话。请传入 --session ID 或 --session latest。");
  if (target !== "latest") {
    if (demo) session = (await store.read(target)).session;
    else {
      const { sources } = await discover(home);
      const src = sources.get(target);
      if (src) session = (await readSession(src, sources, false)).session;
    }
  } else {
    const { sessions } = await store.complete();
    const id2 = sessions.find((m) => !m.archived && !m.parent)?.id;
    if (id2) session = (await store.read(id2)).session;
  }
  if (!session) throw Error("未找到当前会话。可用 list 查看会话或传入 --session ID。");
  const { meta, steps, commands: commands2, files } = session;
  const stats = mergeDays(meta.days);
  const data = {
    id: meta.id,
    model: meta.model,
    turns: meta.turns,
    steps: meta.steps,
    usage: meta.usage,
    window: meta.window,
    estimatedContext: meta.current,
    lastMeasured: meta.measured,
    estimatedParts: scaleParts(meta.parts, meta.current),
    visibleParts: meta.parts,
    estimatedUsd: costOf(stats, standard),
    compactions: meta.compactions,
    tools: stats.tools.reduce((a, t) => a + t.count, 0),
    commands: commands2.length,
    files: new Set(files.map((f) => f.path)).size,
    activeMs: sum(meta.timing),
    warnings: meta.warnings,
    recent: steps.slice(-6).map((s) => ({
      step: s.n,
      input: s.usage.input,
      output: s.usage.output,
      cached: s.usage.cached,
      delta: s.delta
    }))
  };
  if (values.json) console.log(JSON.stringify(data));
  else
    console.log(
      [
        "Codex Context · " + meta.model + " · " + meta.id,
        "当前窗口 ≈ " + meta.current.toLocaleString() + " / " + (meta.window?.toLocaleString() ?? "—") + "   累计 Token " + (meta.usage.total || "—"),
        meta.turns + " 轮 · " + meta.steps + " 步 · " + data.tools + " 次工具调用 · " + meta.compactions + " 次压缩",
        "当前占用分摊  " + Object.entries(data.estimatedParts).map(([k, v]) => k + " " + v).join("  "),
        "近期步骤  " + data.recent.map((s) => "#" + s.step + " " + (s.delta > 0 ? "+" : "") + s.delta).join("  ")
      ].join("\n")
    );
}
async function main() {
  if (values.help || command === "help") {
    console.log(`Codex Context Viewer
  context.cjs open     打开或复用本机查看器，默认空闲 30 分钟退出
  context.cjs serve    前台运行，Ctrl+C 退出
  context.cjs summary  在终端查看当前会话摘要
  context.cjs list     列出最近会话
  context.cjs status   显示本机链接
  context.cjs stop     关闭本实例
  --home DIR   --session ID|current|latest  --overview  --fleet  --panel  --demo
  --no-open    --port N (0 = random)  --idle MINUTES (0 = off)  --json  --limit N`);
    return;
  }
  if (values.version) {
    console.log("1.0.1");
    return;
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535 || !Number.isFinite(idle) || idle < 0)
    throw Error("Invalid port or idle timeout");
  if (target && !validId(target)) throw Error("Invalid session ID");
  if (command === "summary") return summary();
  if (command === "list") {
    const store = new Store(home, demo);
    const { sessions } = await store.complete();
    const items = sessions.slice(0, Math.max(1, Number(values.limit) || 20)).map((m) => ({
      id: m.id,
      title: m.title,
      updated: new Date(m.updated).toISOString(),
      model: m.model,
      tokens: m.usage.total,
      archived: m.archived
    }));
    console.log(
      values.json ? JSON.stringify(items) : items.map((it) => [it.id, it.updated, it.tokens, it.title].join("	")).join("\n")
    );
    return;
  }
  if (command === "background") return serve();
  const running = await check();
  if (command === "serve") {
    if (!running) return serve();
    if (!values.json) console.log("正在复用已运行的查看器，可用 stop 关闭。");
    return report(running, true);
  }
  if (command === "open") {
    const connection = running ?? await detached();
    report(connection, true);
  } else if (command === "status" || command === "stop") {
    if (!running) {
      console.log(values.json ? "null" : "没有运行中的查看器。");
      return;
    }
    if (command === "status") report(running, false);
    else {
      const res = await fetch(local(running) + "/api/stop", {
        method: "POST",
        headers: { authorization: "Bearer " + running.key },
        redirect: "error"
      });
      if (!res.ok) throw Error("Failed to stop service");
      console.log("已关闭 Codex Context。");
    }
  } else throw Error("Unknown command. Try --help");
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
