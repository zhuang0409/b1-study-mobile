const encoder = new TextEncoder();
const MAX_STATE_BYTES = 1_000_000;
const DATA_FILES = new Set(["vocabulary.json", "writing.json", "reading.json", "listening-drills.json", "listening-exams.json", "listening-audio.json", "plan-overrides.json"]);
const BUCKET = "b1-private-content";
const PREFIX = "current/";

type Env = { SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY?: string; SUPABASE_SECRET_KEYS?: string; SYNC_TOKEN: string; GROQ_API_KEY: string; REVIEW_MODEL?: string; PAGES_ORIGIN?: string; LANGUAGETOOL_URL?: string; LANGUAGETOOL_ACCESS_TOKEN?: string };
function json(value: unknown, status = 200, headers: HeadersInit = {}) { const merged = new Headers(headers); merged.set("content-type", "application/json; charset=utf-8"); merged.set("cache-control", "no-store"); return new Response(JSON.stringify(value), { status, headers: merged }); }
function cors(request: Request, env: Env) {
  const headers = new Headers(); const origin = request.headers.get("Origin");
  const allowed = (env.PAGES_ORIGIN || "").split(",").map(x => x.trim()).filter(Boolean);
  if (origin && (allowed.includes(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
    headers.set("Access-Control-Allow-Origin", origin); headers.set("Vary", "Origin");
  }
  headers.set("Access-Control-Allow-Headers", "Authorization, Apikey, Content-Type, X-B1-Access-Token");
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS"); headers.set("Access-Control-Max-Age", "600");
  return headers;
}
function authorized(request: Request, env: Env) { return Boolean(env.SYNC_TOKEN && request.headers.get("X-B1-Access-Token") === env.SYNC_TOKEN); }
function serviceKey(env: Env) { return env.SUPABASE_SERVICE_ROLE_KEY || JSON.parse(env.SUPABASE_SECRET_KEYS || "{}").default || ""; }
function supaHeaders(env: Env, extra: Record<string, string> = {}) {
  const key = serviceKey(env); if (!key) throw new Error("Supabase Edge Function 未提供服务端 Secret Key。");
  const headers: Record<string, string> = { apikey: key, ...extra };
  if (!key.startsWith("sb_secret_")) headers.authorization = `Bearer ${key}`;
  return headers;
}
async function dbRequest(env: Env, path: string, init: RequestInit = {}) {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: supaHeaders(env, { "content-type": "application/json", ...(init.headers as Record<string, string> || {}) }) });
  const raw = await response.text(); if (!response.ok) throw new Error(`Supabase 数据库返回 ${response.status}：${raw.slice(0, 400)}`);
  return raw ? JSON.parse(raw) : null;
}
async function storageRequest(env: Env, path: string, init: RequestInit = {}) {
  const response = await fetch(`${env.SUPABASE_URL}/storage/v1/${path}`, { ...init, headers: supaHeaders(env, init.headers as Record<string, string> || {}) });
  if (!response.ok) throw new Error(`Supabase Storage 返回 ${response.status}：${(await response.text()).slice(0, 400)}`);
  return response;
}
function timestamp(value: any) { return Math.max(0, ...["updatedAt", "lastReviewed", "lastAt", "submittedAt", "finished", "createdAt"].map(k => Number(value?.[k]) || 0)); }
function mergeRecords(left: Record<string, any> = {}, right: Record<string, any> = {}) {
  const result = { ...left };
  for (const [id, value] of Object.entries(right || {})) {
    const old = result[id]; if (!old) { result[id] = value; continue; }
    const next = { ...(timestamp(value) >= timestamp(old) ? value : old) };
    for (const field of ["attempts", "revisions"]) if (Array.isArray(old[field]) || Array.isArray(value[field])) {
      next[field] = [...new Map([...(old[field] || []), ...(value[field] || [])].map((item: any) => [JSON.stringify(item), item])).values()].sort((a: any, b: any) => (a.at || 0) - (b.at || 0));
    }
    result[id] = next;
  }
  return result;
}
function mergeStates(left: any = {}, right: any = {}) {
  const out: any = { ...left, ...right };
  for (const field of ["words", "wordAnnotations", "writing", "reading", "speaking", "mistakes"]) out[field] = mergeRecords(left[field], right[field]);
  const events = new Map<string, any>(); for (const item of [...left.log || [], ...right.log || []]) if (item && typeof item === "object") events.set(item.eventId || JSON.stringify(item), item);
  out.log = [...events.values()].sort((a, b) => (a.at || 0) - (b.at || 0));
  const custom = new Map<string, any>(); for (const item of [...left.customWords || [], ...right.customWords || []]) if (item?.id) custom.set(item.id, item); out.customWords = [...custom.values()];
  const oldListening = left.listening || {}, newListening = right.listening || {};
  out.listening = { ...oldListening, ...newListening, words: { ...oldListening.words, ...newListening.words }, drills: mergeRecords(oldListening.drills, newListening.drills), exams: mergeRecords(oldListening.exams, newListening.exams) };
  const oldStudy = left.study || {}, newStudy = right.study || {};
  out.study = { ...oldStudy, ...newStudy, plans: mergeRecords(oldStudy.plans, newStudy.plans), reflections: mergeRecords(oldStudy.reflections, newStudy.reflections) };
  const dates = [oldStudy.startDate, newStudy.startDate].filter(x => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)).sort(); if (dates.length) out.study.startDate = dates[0];
  out.version = 1; out.schemaVersion = 2; return out;
}
async function readState(env: Env) {
  const rows = await dbRequest(env, "learner_state?owner=eq.primary&select=revision,state,updated_at"); const row = rows?.[0];
  return row ? { state: row.state, revision: row.revision, updatedAt: row.updated_at } : { state: null, revision: 0, updatedAt: null };
}
async function writeMerged(env: Env, incoming: any) {
  if (!incoming || incoming.version !== 1 || typeof incoming !== "object") throw new Error("学习档案格式无效。");
  if (encoder.encode(JSON.stringify(incoming)).length > MAX_STATE_BYTES) throw new Error("学习档案超过 Supabase 免费版适用的 1 MB 同步上限，请先导出本地备份。");
  for (let attempt = 0; attempt < 8; attempt++) {
    const previous = await readState(env), merged = mergeStates(previous.state || {}, incoming);
    const encoded = JSON.stringify(merged); if (encoder.encode(encoded).length > MAX_STATE_BYTES) throw new Error("合并后的档案超过 1 MB 上限，请先导出本地备份。");
    const revision = Number(previous.revision || 0) + 1;
    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/learner_state?owner=eq.primary&revision=eq.${Number(previous.revision || 0)}`, {
      method: "PATCH", headers: supaHeaders(env, { "content-type": "application/json", Prefer: "return=representation" }),
      body: JSON.stringify({ state: merged, revision, updated_at: new Date().toISOString() })
    });
    if (!response.ok) throw new Error(`Supabase 保存返回 ${response.status}：${(await response.text()).slice(0, 400)}`);
    const updated = await response.json(); if (updated?.length) return { state: merged, revision, savedAt: new Date().toISOString() };
    if (Number(previous.revision || 0) === 0 && !previous.state) {
      const created = await fetch(`${env.SUPABASE_URL}/rest/v1/learner_state`, { method: "POST", headers: supaHeaders(env, { "content-type": "application/json", Prefer: "return=representation" }), body: JSON.stringify({ owner: "primary", state: merged, revision: 1 }) });
      if (created.ok) return { state: merged, revision: 1, savedAt: new Date().toISOString() };
      if (created.status !== 409) throw new Error(`Supabase 初始化保存失败：${(await created.text()).slice(0, 400)}`);
    }
  }
  throw new Error("两台设备正在同时同步，请稍后重试。");
}
function reviewPrompt(payload: any, lt: any) {
  const oral = payload.kind === "speaking";
  return `你是歌德 B1 德语教师。用中文解释、德语举例。只评价下面学习者提交的内容，不能给未经校准的歌德官方分数。返回严格 JSON，不要 Markdown，结构为：{"summary":"...","priorities":[{"tag":"...","before":"...","after":"...","reason":"中文说明"}],"recognitionUncertainties":[{"heard":"...","possible":"...","question":"中文确认问题"}],"confirmedErrors":[{"tag":"...","feedback":"中文说明；附一条德语纠错练习"}],"revisedText":"...","interpretation":"..."}。最多三条 priorities。所有解释中文、例句德语。${oral ? "这是语音识别转写：忽略标点和大小写，重点检查语序、动词变位、格、词汇和口语自然度。识别稿里疑似听错的片段放 recognitionUncertainties 单独请学习者确认，不得放入 confirmedErrors 或作为错误。改写保持口语风格，不要改成书面语。没有音频时不能判断真实发音或断定原话。" : `这是限时写作练习。先用 LanguageTool 结果帮助核对语法拼写，再点评任务完成、连贯、用词和语法。LanguageTool 结果只作线索，不要照单全收；改写保留原意。\nLanguageTool 命中：${JSON.stringify(lt)}`}\n题目与要求：${JSON.stringify(payload.task || {})}\n学习者原文：\n${payload.text}`;
}
async function languageTool(text: string, env: Env) {
  const endpoint = env.LANGUAGETOOL_URL; if (!endpoint) throw new Error("写作点评尚未配置自托管 LanguageTool；口语点评可以先使用。");
  const url = new URL(endpoint); if (["api.languagetool.org", "languagetool.org"].includes(url.hostname)) throw new Error("不能自动调用 LanguageTool 公共接口，请设置自己的自托管服务地址。");
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" }; if (env.LANGUAGETOOL_ACCESS_TOKEN) headers.authorization = `Bearer ${env.LANGUAGETOOL_ACCESS_TOKEN}`;
  const response = await fetch(url, { method: "POST", headers, body: new URLSearchParams({ text, language: "de-DE" }), signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`LanguageTool 服务返回 ${response.status}。`); return await response.json();
}
async function callModel(prompt: string, env: Env) {
  if (!env.GROQ_API_KEY) throw new Error("服务端还没有配置 Groq API Key。");
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { authorization: `Bearer ${env.GROQ_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ model: env.REVIEW_MODEL || "qwen/qwen3.8-27b", messages: [{ role: "user", content: prompt }], temperature: 0.2, response_format: { type: "json_object" } }), signal: AbortSignal.timeout(45_000) });
  const raw = await response.text(); if (!response.ok) throw new Error(`点评模型返回 ${response.status}：${raw.slice(0, 400)}`);
  const data = JSON.parse(raw), content = data.choices?.[0]?.message?.content; if (!content) throw new Error("模型没有返回点评正文。");
  const parsed = JSON.parse(content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  if (!parsed || typeof parsed.summary !== "string" || !Array.isArray(parsed.priorities) || typeof parsed.revisedText !== "string") throw new Error("模型点评格式不完整，请重试。"); return parsed;
}
async function handleReview(request: Request, env: Env) {
  const payload = await request.json(), kind = payload.kind;
  if (!["writing", "speaking"].includes(kind) || typeof payload.text !== "string" || !payload.text.trim() || payload.text.length > 12_000) return json({ error: "题型或正文无效。" }, 400);
  const lt = kind === "writing" ? await languageTool(payload.text, env) : null, teacherReview = await callModel(reviewPrompt(payload, lt), env);
  teacherReview.assessedFrom = kind === "speaking" ? "learner-provided-asr-transcript" : "learner-provided-written-text"; teacherReview.languageTool = kind === "writing" ? (lt.matches || []) : undefined;
  const current = payload.state?.version === 1 ? payload.state : (await readState(env)).state || {}, at = Date.now();
  const id = String(payload.sourceId || (kind === "speaking" ? "speaking-free-response" : "writing-free-response"));
  current.log = [...(current.log || []), { eventId: String(payload.requestId || crypto.randomUUID()), type: "feedback-saved", kind, id, day: new Date().toISOString().slice(0, 10), at, reviewedText: payload.text, teacherReview, assessmentSource: "assistant-text-review", feedback: teacherReview.summary, tags: (teacherReview.priorities || []).map((x: any) => x.tag) }];
  current.mistakes = current.mistakes || {};
  for (const mistake of teacherReview.confirmedErrors || []) { if (!mistake?.tag || !mistake?.feedback) continue; const mistakeId = `${kind}:${id}:${mistake.tag}`, old = current.mistakes[mistakeId] || {}; current.mistakes[mistakeId] = { ...old, id: mistakeId, kind, sourceId: id, question: mistake.tag, label: mistake.tag, feedback: mistake.feedback, status: "open", firstAt: old.firstAt || at, lastAt: at, updatedAt: at, assessmentSource: "assistant-text-review", attempts: [...(old.attempts || []), { at, day: new Date().toISOString().slice(0, 10), feedback: mistake.feedback }] }; }
  const saved = await writeMerged(env, current); return json({ teacherReview, state: saved.state, savedAt: saved.savedAt, languageTool: lt ? { matches: lt.matches || [] } : null });
}
async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url), headers = cors(request, env);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const origin = request.headers.get("Origin"), allowed = (env.PAGES_ORIGIN || "").split(",").map(x => x.trim()).filter(Boolean);
  if (origin && !allowed.includes(origin) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return json({ error: "Origin is not allowed." }, 403, headers);
  if (!authorized(request, env)) return json({ error: "请先在学习页面设置云端访问密钥。" }, 401, headers);
  if (request.method === "GET" && url.pathname.endsWith("/api/progress")) return json({ ...(await readState(env)), backupAvailable: true }, 200, headers);
  if (request.method === "POST" && url.pathname.endsWith("/api/progress")) { const payload = await request.json(); if (encoder.encode(JSON.stringify(payload)).length > MAX_STATE_BYTES) return json({ error: "上传内容超过 1 MB。" }, 413, headers); return json({ ...(await writeMerged(env, payload.state)), backupAvailable: true }, 200, headers); }
  if (request.method === "POST" && url.pathname.endsWith("/api/review")) {
    const reviewed = await handleReview(request, env); for (const [key, value] of headers) reviewed.headers.set(key, value); return reviewed;
  }
  if (request.method === "GET" && url.pathname.endsWith("/api/data")) {
    const name = url.searchParams.get("name") || ""; if (!DATA_FILES.has(name)) return json({ error: "数据文件名无效。" }, 400, headers);
    const response = await storageRequest(env, `object/${BUCKET}/${PREFIX}data/${name}`); return new Response(response.body, { headers: { ...Object.fromEntries(headers), "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }
  if (request.method === "GET" && url.pathname.endsWith("/api/media-links")) {
    const response = await storageRequest(env, `object/${BUCKET}/${PREFIX}content-index.json`), index = await response.json(), links: Record<string, string> = {};
    for (let offset = 0; offset < index.length; offset += 20) {
      const batch: Array<[string, string] | null> = await Promise.all(index.slice(offset, offset + 20).map(async (path: string): Promise<[string, string] | null> => {
        if (typeof path !== "string" || path.includes("..")) return null;
        const signed = await storageRequest(env, `object/sign/${BUCKET}/${encodeURIComponent(PREFIX + path).replace(/%2F/g, "/")}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 43_200 }) });
        const result = await signed.json(); return [path, result.signedURL?.startsWith("http") ? result.signedURL : `${env.SUPABASE_URL}/storage/v1${result.signedURL}`];
      }));
      for (const entry of batch) if (entry) links[entry[0]] = entry[1];
    }
    return json({ links }, 200, headers);
  }
  return json({ error: "Not found" }, 404, headers);
}
Deno.serve(async (request: Request) => {
  const env = Deno.env.toObject() as unknown as Env;
  try { return await route(request, env); } catch (error) { return json({ error: error instanceof Error ? error.message : "云端服务暂时不可用。" }, 500, cors(request, env)); }
});
