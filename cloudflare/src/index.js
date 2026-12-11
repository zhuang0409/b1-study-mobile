const encoder = new TextEncoder();
const MAX_STATE_BYTES = 20_000_000;
const ALLOWED_DATA = new Set([
  "vocabulary.json", "writing.json", "reading.json", "listening-drills.json",
  "listening-exams.json", "listening-audio.json"
]);

function response(body, status = 200, headers = {}) {
  return new Response(body, { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
}
function json(value, status = 200, headers = {}) { return response(JSON.stringify(value), status, headers); }
function originAllowed(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  const configured = (env.PAGES_ORIGIN || "").split(",").map(x => x.trim()).filter(Boolean);
  return configured.includes(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}
function cors(headers, request, env) {
  const origin = request.headers.get("Origin");
  if (origin && originAllowed(request, env)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Max-Age", "600");
  }
  return headers;
}
function authorized(request, env) {
  const expected = env.SYNC_TOKEN;
  const supplied = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  return Boolean(expected && supplied && supplied === expected);
}
function clone(value) { return JSON.parse(JSON.stringify(value ?? {})); }
function mergeRecords(left = {}, right = {}) {
  const result = { ...left };
  const timestamp = x => Math.max(0, ...["updatedAt", "lastReviewed", "lastAt", "submittedAt", "finished", "createdAt"].map(k => Number(x?.[k]) || 0));
  for (const [id, value] of Object.entries(right || {})) {
    const old = result[id];
    if (!old) { result[id] = value; continue; }
    const next = { ...(timestamp(value) >= timestamp(old) ? value : old) };
    for (const field of ["attempts", "revisions"]) {
      if (Array.isArray(old[field]) || Array.isArray(value[field])) {
        const unique = new Map([...old[field] || [], ...value[field] || []].map(item => [JSON.stringify(item), item]));
        next[field] = [...unique.values()].sort((a, b) => (a.at || 0) - (b.at || 0));
      }
    }
    result[id] = next;
  }
  return result;
}
function mergeStates(left = {}, right = {}) {
  const out = { ...left, ...right };
  for (const field of ["words", "wordAnnotations", "writing", "reading", "speaking", "mistakes"]) out[field] = mergeRecords(left[field], right[field]);
  const events = new Map();
  for (const item of [...left.log || [], ...right.log || []]) if (item && typeof item === "object") events.set(item.eventId || JSON.stringify(item), item);
  out.log = [...events.values()].sort((a, b) => (a.at || 0) - (b.at || 0));
  const custom = new Map();
  for (const item of [...left.customWords || [], ...right.customWords || []]) if (item?.id) custom.set(item.id, item);
  out.customWords = [...custom.values()];
  const oldListening = left.listening || {}, newListening = right.listening || {};
  out.listening = { ...oldListening, ...newListening, words: { ...oldListening.words, ...newListening.words }, drills: mergeRecords(oldListening.drills, newListening.drills), exams: mergeRecords(oldListening.exams, newListening.exams) };
  const oldStudy = left.study || {}, newStudy = right.study || {};
  out.study = { ...oldStudy, ...newStudy, plans: mergeRecords(oldStudy.plans, newStudy.plans), reflections: mergeRecords(oldStudy.reflections, newStudy.reflections) };
  const dates = [oldStudy.startDate, newStudy.startDate].filter(x => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
  if (dates.length) out.study.startDate = dates[0];
  out.version = 1; out.schemaVersion = 2;
  return out;
}
async function readState(env) {
  const row = await env.DB.prepare("SELECT revision, state_key, updated_at FROM learner_state WHERE owner = ?").bind("primary").first();
  if (!row) return { state: null, revision: 0, updatedAt: null };
  if (!row.state_key) return { state: null, revision: row.revision, updatedAt: row.updated_at };
  const object = await env.CONTENT.get(row.state_key);
  if (!object) throw new Error("云端档案快照缺失，请先保留本机备份并联系支持。");
  return { state: await object.json(), revision: row.revision, updatedAt: row.updated_at };
}
async function writeMerged(env, incoming) {
  if (!incoming || incoming.version !== 1 || typeof incoming !== "object") throw new Error("学习档案格式无效。");
  if (encoder.encode(JSON.stringify(incoming)).length > MAX_STATE_BYTES) throw new Error("上传档案超过 20 MB 限制，请先导出本地备份。");
  await env.DB.prepare("INSERT OR IGNORE INTO learner_state (owner, revision, state_key, updated_at) VALUES (?, 0, NULL, datetime('now'))").bind("primary").run();
  for (let attempt = 0; attempt < 8; attempt++) {
    const previous = await readState(env);
    const merged = mergeStates(previous.state || {}, incoming);
    const encoded = JSON.stringify(merged);
    if (encoder.encode(encoded).length > MAX_STATE_BYTES) throw new Error("合并后的档案超过 20 MB 限制。");
    const key = `progress/snapshot-${crypto.randomUUID()}.json`;
    await env.CONTENT.put(key, encoded, { httpMetadata: { contentType: "application/json; charset=utf-8" } });
    const saved = await env.DB.prepare("UPDATE learner_state SET state_key = ?, revision = revision + 1, updated_at = datetime('now') WHERE owner = ? AND revision = ?")
      .bind(key, "primary", previous.revision).run();
    if ((saved.meta?.changes || 0) === 1) {
      // A dated R2 restore point keeps the archive recoverable without putting the growing log in a D1 row.
      try { await env.CONTENT.put(`backups/${new Date().toISOString().slice(0, 10)}.json`, encoded, { httpMetadata: { contentType: "application/json; charset=utf-8" } }); } catch (_) {}
      return { state: merged, revision: previous.revision + 1 };
    }
    try { await env.CONTENT.delete(key); } catch (_) {}
  }
  throw new Error("云端档案正被另一台设备更新，请稍后重试。");
}
function reviewPrompt(payload, languageTool) {
  const oral = payload.kind === "speaking";
  return `你是歌德 B1 德语教师。用中文解释、德语举例。只评价下面学习者提交的内容，不能给未经校准的歌德官方分数。返回严格 JSON，不要 Markdown，结构为：{"summary":"...","priorities":[{"tag":"...","before":"...","after":"...","reason":"中文说明"}],"recognitionUncertainties":[{"heard":"...","possible":"...","question":"中文确认问题"}],"confirmedErrors":[{"tag":"...","feedback":"中文说明；附一条德语纠错练习"}],"revisedText":"...","interpretation":"..."}。最多三条 priorities。所有解释中文、例句德语。${oral ? "这是语音识别转写：忽略标点和大小写，重点检查语序、动词变位、格、词汇和口语自然度。识别稿里疑似听错的片段放 recognitionUncertainties 单独请学习者确认，不得放入 confirmedErrors 或作为错误。改写保持口语风格，不要改成书面语。没有音频时不能判断真实发音或断定原话。" : `这是限时写作练习。先用 LanguageTool 结果帮助核对语法拼写，再点评任务完成、连贯、用词和语法。LanguageTool 结果只作线索，不要照单全收；改写保留原意。\nLanguageTool 命中：${JSON.stringify(languageTool)}`}\n题目与要求：${JSON.stringify(payload.task || {})}\n学习者原文：\n${payload.text}`;
}
async function languageTool(text, env) {
  const endpoint = env.LANGUAGETOOL_URL;
  if (!endpoint) throw new Error("写作点评尚未配置自托管 LanguageTool。请先设置 LANGUAGETOOL_URL；公共接口禁止自动化调用。");
  const url = new URL(endpoint);
  if (url.hostname === "api.languagetool.org" || url.hostname === "languagetool.org") throw new Error("不能自动调用 LanguageTool 公共接口，请设置自己的自托管服务地址。");
  const form = new URLSearchParams({ text, language: "de-DE" });
  const headers = { "content-type": "application/x-www-form-urlencoded" };
  if (env.LANGUAGETOOL_ACCESS_TOKEN) headers.authorization = `Bearer ${env.LANGUAGETOOL_ACCESS_TOKEN}`;
  const res = await fetch(url, { method: "POST", headers, body: form, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`LanguageTool 服务返回 ${res.status}。`);
  return await res.json();
}
async function callModel(prompt, env) {
  const provider = (env.REVIEW_PROVIDER || "groq").toLowerCase();
  const model = env.REVIEW_MODEL || "qwen/qwen3.8-27b";
  let url, headers, body;
  if (provider === "groq" || provider === "openrouter") {
    const key = provider === "groq" ? env.GROQ_API_KEY : env.OPENROUTER_API_KEY;
    if (!key) throw new Error(`未设置 ${provider.toUpperCase()} API Key。`);
    url = provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions";
    headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
    body = { model, messages: [{ role: "user", content: prompt }], temperature: 0.2, response_format: { type: "json_object" } };
  } else if (provider === "gemini") {
    if (!env.GEMINI_API_KEY) throw new Error("未设置 GEMINI_API_KEY。");
    url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
    headers = { "content-type": "application/json" };
    body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, responseMimeType: "application/json" } };
  } else throw new Error("未知 REVIEW_PROVIDER；请选择 groq、openrouter 或 gemini。");
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(45_000) });
  const raw = await res.text();
  if (!res.ok) throw new Error(`点评模型返回 ${res.status}：${raw.slice(0, 500)}`);
  const data = JSON.parse(raw);
  const content = provider === "gemini" ? data.candidates?.[0]?.content?.parts?.map(x => x.text || "").join("") : data.choices?.[0]?.message?.content;
  if (!content) throw new Error("模型没有返回点评正文。");
  const parsed = JSON.parse(content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  if (!parsed || typeof parsed.summary !== "string" || !Array.isArray(parsed.priorities) || typeof parsed.revisedText !== "string") throw new Error("模型点评格式不完整，请重试。");
  return parsed;
}
async function handleReview(request, env) {
  const payload = await request.json();
  const kind = payload.kind;
  if (!["writing", "speaking"].includes(kind) || typeof payload.text !== "string" || !payload.text.trim() || payload.text.length > 12_000) return json({ error: "题型或正文无效。" }, 400);
  const lt = kind === "writing" ? await languageTool(payload.text, env) : null;
  const teacherReview = await callModel(reviewPrompt(payload, lt), env);
  teacherReview.assessedFrom = kind === "speaking" ? "learner-provided-asr-transcript" : "learner-provided-written-text";
  teacherReview.languageTool = kind === "writing" ? (lt.matches || []) : undefined;
  const current = payload.state && payload.state.version === 1 ? payload.state : (await readState(env)).state || {};
  const at = Date.now();
  const id = String(payload.sourceId || (kind === "speaking" ? "speaking-free-response" : "writing-free-response"));
  const event = { eventId: String(payload.requestId || crypto.randomUUID()), type: "feedback-saved", kind, id, day: new Date().toISOString().slice(0, 10), at, reviewedText: payload.text, teacherReview, assessmentSource: "assistant-text-review", feedback: teacherReview.summary, tags: (teacherReview.priorities || []).map(x => x.tag) };
  current.log = [...(current.log || []), event];
  current.mistakes = current.mistakes || {};
  for (const mistake of teacherReview.confirmedErrors || []) {
    if (!mistake?.tag || !mistake?.feedback) continue;
    const mistakeId = `${kind}:${id}:${mistake.tag}`, old = current.mistakes[mistakeId] || {};
    current.mistakes[mistakeId] = { ...old, id: mistakeId, kind, sourceId: id, question: mistake.tag, label: mistake.tag, feedback: mistake.feedback, status: "open", firstAt: old.firstAt || at, lastAt: at, updatedAt: at, assessmentSource: "assistant-text-review", attempts: [...(old.attempts || []), { at, day: event.day, feedback: mistake.feedback }] };
  }
  const saved = await writeMerged(env, current);
  return json({ teacherReview, state: saved.state, savedAt: new Date().toISOString(), languageTool: lt ? { matches: lt.matches || [] } : null });
}
async function readContent(path, env) {
  if (!/^[-A-Za-z0-9_./]+$/.test(path) || path.includes("..")) return null;
  const object = await env.CONTENT.get(`${env.CONTENT_PREFIX || "current/"}${path}`);
  return object || null;
}
async function signMedia(path, exp, env) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.MEDIA_SIGNING_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode(`${path}\n${exp}`));
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function serveMedia(request, env) {
  const url = new URL(request.url), path = url.searchParams.get("path") || "", exp = Number(url.searchParams.get("exp")), sig = url.searchParams.get("sig") || "";
  if (!Number.isFinite(exp) || exp < Date.now() || exp > Date.now() + 12 * 3_600_000 || !sig) return new Response("Expired", { status: 403 });
  if (await signMedia(path, exp, env) !== sig) return new Response("Forbidden", { status: 403 });
  if (!/^[-A-Za-z0-9_./]+$/.test(path) || path.includes("..")) return new Response("Not found", { status: 404 });
  const key = `${env.CONTENT_PREFIX || "current/"}${path}`;
  const range = request.headers.get("Range");
  let object, status = 200, start = 0, end;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return new Response("Invalid range", { status: 416 });
    const head = await env.CONTENT.head(key);
    if (!head) return new Response("Not found", { status: 404 });
    if (match[1]) { start = Number(match[1]); end = match[2] ? Number(match[2]) : head.size - 1; }
    else { const suffix = Number(match[2]); start = Math.max(0, head.size - suffix); end = head.size - 1; }
    if (start >= head.size || end < start) return new Response(null, { status: 416, headers: { "content-range": `bytes */${head.size}` } });
    end = Math.min(end, head.size - 1);
    object = await env.CONTENT.get(key, { range: { offset: start, length: end - start + 1 } });
    status = 206;
  } else object = await env.CONTENT.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  const headers = new Headers({ "cache-control": "private, max-age=300", "content-type": object.httpMetadata?.contentType || "application/octet-stream", "accept-ranges": "bytes" });
  headers.set("content-length", String(object.size));
  if (status === 206) headers.set("content-range", `bytes ${start}-${end}/${(await env.CONTENT.head(key)).size}`);
  return new Response(object.body, { status, headers });
}
async function route(request, env) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (!originAllowed(request, env)) return json({ error: "Origin is not allowed." }, 403);
  if (url.pathname === "/media" && request.method === "GET") return serveMedia(request, env);
  if (!authorized(request, env)) return json({ error: "请先在学习页面设置云端访问密钥。" }, 401);
  if (url.pathname === "/api/progress" && request.method === "GET") return json({ ...(await readState(env)), backupAvailable: true });
  if (url.pathname === "/api/progress" && request.method === "POST") {
    const payload = await request.json();
    if (encoder.encode(JSON.stringify(payload)).length > MAX_STATE_BYTES) return json({ error: "上传内容超过 20 MB。" }, 413);
    const saved = await writeMerged(env, payload.state);
    return json({ ...saved, backupAvailable: true, savedAt: new Date().toISOString() });
  }
  if (url.pathname === "/api/review" && request.method === "POST") return handleReview(request, env);
  if (url.pathname === "/api/data" && request.method === "GET") {
    const name = url.searchParams.get("name") || "";
    if (!ALLOWED_DATA.has(name)) return json({ error: "数据文件名无效。" }, 400);
    const object = await readContent(`data/${name}`, env);
    if (!object) return json({ error: "尚未上传学习内容。" }, 404);
    return new Response(object.body, { headers: cors(new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }), request, env) });
  }
  if (url.pathname === "/api/media-links" && request.method === "GET") {
    const object = await readContent("content-index.json", env);
    if (!object) return json({ error: "内容清单尚未上传。" }, 404);
    const index = await object.json(), exp = Date.now() + 12 * 3_600_000, base = `${url.origin}/media`;
    const links = {};
    for (const path of index) links[path] = `${base}?path=${encodeURIComponent(path)}&exp=${exp}&sig=${encodeURIComponent(await signMedia(path, exp, env))}`;
    return json({ links }, 200, cors(new Headers(), request, env));
  }
  return json({ error: "Not found" }, 404);
}
export default {
  async fetch(request, env) {
    const headers = cors(new Headers(), request, env);
    try {
      const res = await route(request, env);
      for (const [k, v] of headers) res.headers.set(k, v);
      return res;
    } catch (error) {
      return json({ error: error?.message || "云端服务暂时不可用。" }, 500, headers);
    }
  }
};
