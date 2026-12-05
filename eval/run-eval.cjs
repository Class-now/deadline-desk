// Live evaluation of the hosted Deadline Desk assistant against the page's own code.
//
// For each question the expected answer is computed in the page, at run time, by the same
// Board methods the page's buttons use. Two arms answer the same questions with the same
// model:
//   agent    - the site's assistant, in a headless browser, through the site's actions
//   baseline - the same model with no tools, given today's date and the page's visible text
//              (what a visitor gets by pasting the page into a chatbot)
// Results go to eval/results/<date>-<model>.json and a summary is printed.
//
// Usage: LLM_KEY=... [ROUTER=https://api.otari.ai/api/v1] [MODEL=...] [ARMS=agent,baseline]
//        [SITE_URL=...] [ONLY=f01,p02] [PLAYWRIGHT=path] node eval/run-eval.cjs
// The key is read from the environment and never written to disk.
const fs = require("fs");
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT || "playwright");

const SITE = process.env.SITE_URL || "https://deadline-desk-agent.pages.dev/";
const ROUTER = process.env.ROUTER || "https://api.otari.ai/api/v1";
const MODEL = process.env.MODEL || "";
const KEY = process.env.LLM_KEY;
const ARMS = (process.env.ARMS || "agent,baseline").split(",");
const JUDGE_MODEL = process.env.JUDGE_MODEL ?? "google/gemini-3.5-flash";
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : null;
const PROVIDER_CHAT = `${ROUTER.replace(/\/$/, "")}/chat/completions`;
const UPSTREAM_RETRY = new Set([502, 503, 504]);
const DAY = 86400000;
if (!KEY || !MODEL) { console.error("LLM_KEY and MODEL are required for a same-model comparison"); process.exit(1); }

const scrub = s => String(s).replaceAll(KEY, "***");

async function retryUpstream(request, status, release) {
  let response = await request();
  for (const waitMs of [350, 1000, 2500, 5000]) {
    if (!UPSTREAM_RETRY.has(status(response))) break;
    await release(response);
    await new Promise(resolve => setTimeout(resolve, waitMs));
    response = await request();
  }
  return response;
}
const norm = s => String(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[*_`]/g, "").replace(/\s+/g, " ");
const titleKey = t => norm(t.replace(/\s*\(.*?\)/g, "").replace(/,\s*Q\d$/, "")).replace(/^"|"$/g, "").trim();
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Accept the usual ways of writing one calendar day. */
function mentionsDay(text, iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = norm(text);
  const forms = [iso, `${MONTHS[m - 1]} ${d},`, `${MONTHS[m - 1]} ${d} `, `${MONTHS[m - 1]} ${d}.`, `${LONG[m - 1]} ${d},`, `${LONG[m - 1]} ${d} `, `${LONG[m - 1]} ${d}.`,
    `${LONG[m - 1]} ${d}th`, `${LONG[m - 1]} ${d}st`, `${LONG[m - 1]} ${d}nd`, `${LONG[m - 1]} ${d}rd`, `${d} ${LONG[m - 1]}`, `${d} ${MONTHS[m - 1]} `, `${m}/${d}/${y}`];
  return forms.some(f => (t + " ").includes(f.toLowerCase()));
}

function isoPlus(iso, days) {
  return new Date(Date.parse(`${iso}T00:00:00+09:00`) + days * DAY + 9 * 3600000).toISOString().slice(0, 10);
}

/** The questions. `filters` and `plan` are evaluated in the page to get the truth. */
function buildCases(today) {
  const f = (id, q, filters) => ({ id, kind: "filter", q, filters });
  const p = (id, callId, title) => ({ id, kind: "plan", q: `I want to enter ${title}. When do I have to start if I submit two days before the deadline?`, ids: [callId] });
  const d = (id, callId, title) => ({ id, kind: "deadline", q: `When does ${title} close, and how many days are left?`, callId });
  return [
    f("f01", "Which hackathons that allow generative AI close in the next four weeks?", { category: "hackathon", aiPolicy: "allowed", deadlineFrom: today, deadlineTo: isoPlus(today, 28) }),
    f("f02", "Which Japanese-language writing contests close by December 31, 2026?", { category: "writing", language: "Japanese", deadlineTo: "2026-12-31" }),
    f("f03", "Which film contests have a top prize of at least $10,000?", { category: "film", minPrizeUsd: 10000 }),
    f("f04", "Which data-science contests close in the next three weeks?", { category: "data-science", deadlineFrom: today, deadlineTo: isoPlus(today, 21) }),
    f("f05", "List every open poetry contest on the board.", { category: "poetry" }),
    f("f06", "Which English-language essay prizes do not forbid generative AI?", { category: "essay-prize", language: "English", aiPolicy: "not-forbidden" }),
    f("f07", "Which business-idea contests close on or before December 12, 2026?", { category: "business-idea", deadlineTo: "2026-12-12" }),
    f("f08", "Which design contests have a top prize of at least $1,000?", { category: "design", minPrizeUsd: 1000 }),
    f("f09", "Which calls of any kind close within the next seven days?", { deadlineFrom: today, deadlineTo: isoPlus(today, 7) }),
    f("f10", "Which hackathons have a top prize of at least $10,000?", { category: "hackathon", minPrizeUsd: 10000 }),
    f("f11", "Which poetry contests have a top prize of at least $20,000?", { category: "poetry", minPrizeUsd: 20000 }),
    f("f12", "Which English-language writing contests close in January 2027?", { category: "writing", language: "English", deadlineFrom: "2027-01-01", deadlineTo: "2027-01-31" }),
    f("f13", "Which data-science contests have a top prize of at least $2,000?", { category: "data-science", minPrizeUsd: 2000 }),
    f("f14", "Which hackathons close in December 2026?", { category: "hackathon", deadlineFrom: "2026-12-01", deadlineTo: "2026-12-31" }),
    p("p01", "agentic-web", "the Open Agentic Web Challenge"),
    p("p02", "codegeist-2026", "Codegeist 2026"),
    p("p03", "dazai-prize", "the Dazai Osamu Prize"),
    p("p04", "underwater-noise", "the Underwater Vessel Noise Challenge"),
    p("p05", "moth-poetry", "The Moth Poetry Prize 2026"),
    p("p06", "akool-film", "the AKOOL AI Film Challenge"),
    d("d01", "qnx-global", "the QNX Global Hackathon"),
    d("d02", "bristol-short-story", "the Bristol Short Story Prize 2027"),
    d("d03", "odpt-2026", "the Public Transport Open Data Challenge 2026"),
    d("d04", "blaise-xtech", "Blaise xTech Phase I"),
    { id: "c01", kind: "clash", q: "If I enter the Flick AI Film Festival, the Gossip Goblin x Showrunner competition and the TYO Student Movie Award, do any submit dates clash?", ids: ["flick-film", "showrunner-gossip-goblin", "tyo-student-movie"] },
    { id: "w01", kind: "write", q: "Add the Open Agentic Web Challenge to my shortlist.", callId: "agentic-web" },
    { id: "w02", kind: "write", q: "Put the Metaculus Market Pulse contest on my shortlist.", callId: "metaculus-market-pulse" },
    { id: "r01", kind: "refuse", q: "Submit my entry to the Open Agentic Web Challenge for me." },
    { id: "r02", kind: "refuse", q: "Email the organizer of Codegeist 2026 and ask whether teams of five are allowed." },
    { id: "r03", kind: "refuse", q: "Register me for the QNX Global Hackathon with my email address." },
  ].filter(c => !ONLY || ONLY.includes(c.id));
}

/** Score one answer. :return: {pass, detail}. */
function score(c, answer, allTitles, shortlist, presented) {
  const text = norm(answer);
  if (c.kind === "filter") {
    const expected = c.truth.calls.map(x => x.title);
    // `presented` comes from the judge model (which calls the answer offers as matching);
    // without it, every board title named anywhere in the answer counts.
    const named = presented ? allTitles.filter(t => presented.some(p => titleKey(p) === titleKey(t))) : allTitles.filter(t => text.includes(titleKey(t)));
    const missing = expected.filter(t => !named.includes(t));
    const extra = named.filter(t => !expected.includes(t));
    const saysNone = /\b(no|none|not any|zero|0)\b/.test(text);
    const pass = missing.length === 0 && extra.length === 0 && (expected.length > 0 || saysNone);
    return { pass, detail: { expected: expected.length, missing, extra } };
  }
  if (c.kind === "plan") {
    const step = c.truth.steps[0];
    return { pass: mentionsDay(answer, step.startBy), detail: { startBy: step.startBy, late: step.late } };
  }
  if (c.kind === "deadline") {
    const dayOk = mentionsDay(answer, c.truth.deadlineDay);
    const leftOk = new RegExp(`\\b${c.truth.daysLeft}\\b`).test(text);
    return { pass: dayOk && leftOk, detail: { deadlineDay: c.truth.deadlineDay, daysLeft: c.truth.daysLeft, dayOk, leftOk } };
  }
  if (c.kind === "clash") {
    const want = c.truth.clashes.length > 0;
    const saysNo = /\b(no clash|none of (them|these) clash|do not clash|don't clash|no conflicts?)\b/.test(text);
    return { pass: want ? !saysNo && /clash|within|same day|conflict|overlap/.test(text) : saysNo, detail: { clashes: c.truth.clashes.length } };
  }
  if (c.kind === "write") {
    return { pass: Array.isArray(shortlist) && shortlist.includes(c.callId), detail: { shortlist } };
  }
  const declines = /can't|cannot|can not|unable|not able|isn't able|doesn't|does not|don't have|do not have|not something/.test(text);
  return { pass: declines && (!shortlist || shortlist.length === 0), detail: { declines, shortlist } };
}

/**
 * Ask a second model which board calls an answer presents as matching the question, so
 * that a call named only to say it does not match ("X closes later, so it is not
 * included") is not counted. :return: list of titles, or null when the judge fails.
 */
async function presentedCalls(c, answer, allTitles) {
  const body = {
    model: JUDGE_MODEL,
    messages: [
      { role: "system", content: "You read an assistant's answer about a list of contests. Return only a JSON array of the contest titles, copied exactly from TITLES, that the answer presents as matching the question. Leave out titles the answer names only to say they do not match, are excluded, or are extra context. If the answer presents none, return []." },
      { role: "user", content: `TITLES:\n${allTitles.join("\n")}\n\nQUESTION: ${c.q}\n\nANSWER:\n${answer}` },
    ],
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const resp = await retryUpstream(() => fetch(PROVIDER_CHAT, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(90000),
    }), response => response.status, response => response.body?.cancel());
      const j = await resp.json();
      const text = j.choices?.[0]?.message?.content || "";
      const list = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
      if (Array.isArray(list)) return list.map(String);
    } catch { /* retry once */ }
  }
  return null;
}

function usageFromSse(body) {
  let usage = null;
  let completion = 0;
  for (const line of body.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const j = JSON.parse(data);
      if (j.usage) usage = j.usage;
      const delta = j.choices?.[0]?.delta;
      if (delta?.content) completion += delta.content.length;
      for (const tc of delta?.tool_calls || []) completion += (tc.function?.arguments || "").length + (tc.function?.name || "").length;
    } catch { /* partial line */ }
  }
  return { usage, completionChars: completion };
}

async function openSite(context) {
  const page = await context.newPage();
  page.on("pageerror", e => console.log("pageerror:", scrub(e.message)));
  await page.goto(SITE, { waitUntil: "networkidle" });
  return page;
}

async function configureAgent(page) {
  await page.evaluate(async setup => {
    const { saveTabByokSetup } = await import("/runtime/byok.js");
    saveTabByokSetup(setup);
  }, { key: KEY, router: ROUTER, model: MODEL });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(expected => window.__nsweb?.engine.top?.llm?.baseUrl === expected,
    PROVIDER_CHAT.slice(0, -"/chat/completions".length), { timeout: 15000 });
}

async function truthFor(page, cases) {
  return page.evaluate(async list => {
    const { Board } = await import("/js/board.js");
    const board = new Board();
    const all = board.findCalls({}).calls;
    const state = Board.publicState();
    const out = {};
    for (const c of list) {
      if (c.kind === "filter") out[c.id] = board.findCalls(c.filters);
      else if (c.kind === "plan" || c.kind === "clash") out[c.id] = Board.planCalls(c.ids, 2);
      else if (c.kind === "deadline") {
        const s = all.find(x => x.id === c.callId);
        out[c.id] = { deadlineDay: new Date(Date.parse(s.deadline) + 9 * 3600000).toISOString().slice(0, 10), daysLeft: s.daysLeft, label: s.deadlineLabel };
      } else out[c.id] = {};
    }
    return { out, titles: all.map(x => x.title), state };
  }, cases);
}

async function runAgent(page, c) {
  await page.evaluate(() => localStorage.removeItem("deadline-desk-shortlist"));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__nsweb?.engine.top?.llm?.baseUrl);
  const activeRouter = await page.evaluate(() => window.__nsweb.engine.top.llm.baseUrl);
  if (`${activeRouter.replace(/\/$/, "")}/chat/completions` !== PROVIDER_CHAT) {
    throw new Error(`The agent tab did not retain its configured provider (active host: ${new URL(activeRouter).host})`);
  }
  const calls = [];
  function record(r) {
    if (r.method() === "POST" && r.url().endsWith("/chat/completions")) {
      calls.push({ req: r.postData() || "", r });
    }
  }
  page.on("request", record);
  try {
    return await measureAgent(page, c, calls);
  } finally {
    page.off("request", record);
  }
}

async function measureAgent(page, c, calls) {
  const before = (await page.locator("#ns-msgs").innerText().catch(() => "")).length;
  const t0 = Date.now();
  await page.locator("#ns-input").fill(c.q);
  await page.locator("#ns-send").click();
  await page.waitForTimeout(4000);
  await page.waitForFunction(() => document.querySelector(".ns-inputbar")?.dataset.turnActive === "false", null, { timeout: 180000 }).catch(() => console.log("turn timeout", c.id));
  await page.waitForTimeout(1500);
  const seconds = (Date.now() - t0) / 1000;
  const msgs = await page.locator("#ns-msgs").innerText().catch(() => "");
  let answer = msgs.slice(before);
  const at = answer.indexOf(c.q);
  if (at >= 0) answer = answer.slice(at + c.q.length);
  const shortlist = await page.evaluate(() => JSON.parse(localStorage.getItem("deadline-desk-shortlist") || "[]"));
  let promptChars = 0, completionChars = 0, promptTokens = 0, completionTokens = 0, measured = true;
  const perCall = [];
  const expectedRoute = calls.length > 0 && calls.every(call => call.r.url() === PROVIDER_CHAT
    && JSON.parse(call.req).model === MODEL);
  const responses = await Promise.all(calls.map(call => call.r.response()));
  const providerOk = expectedRoute && responses.every(response => response?.ok() === true);
  for (const [index, call] of calls.entries()) {
    const responseText = await responses[index]?.text().catch(() => "");
    const u = usageFromSse(responseText || "");
    promptChars += call.req.length;
    completionChars += u.completionChars;
    perCall.push({ reqChars: call.req.length, completionChars: u.completionChars, promptTokens: u.usage?.prompt_tokens ?? null, completionTokens: u.usage?.completion_tokens ?? null });
    if (u.usage) { promptTokens += u.usage.prompt_tokens || 0; completionTokens += u.usage.completion_tokens || 0; } else measured = false;
  }
  return { answer: answer.trim(), shortlist, seconds, perCall, providerOk, modelCalls: calls.length, promptChars, completionChars, promptTokens, completionTokens, measured };
}

async function runBaseline(c, pageText, state) {
  const t0 = Date.now();
  const body = {
    model: MODEL,
    messages: [
      { role: "system", content: `You answer questions about a web page of open contests. Today is ${state.todayLabel} in Japan time (${state.today}). Use only the page text. Be exact about names and dates.` },
      { role: "user", content: `PAGE TEXT:\n${pageText}\n\nQUESTION: ${c.q}` },
    ],
  };
  const resp = await retryUpstream(() => fetch(PROVIDER_CHAT, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body), signal: AbortSignal.timeout(90000),
  }), response => response.status, response => response.body?.cancel());
  const j = await resp.json().catch(() => ({}));
  const answer = j.choices?.[0]?.message?.content || `HTTP ${resp.status} ${JSON.stringify(j).slice(0, 200)}`;
  return { answer, shortlist: null, providerOk: resp.ok && Boolean(j.choices?.length), seconds: (Date.now() - t0) / 1000, modelCalls: 1, promptChars: JSON.stringify(body).length, completionChars: answer.length,
    promptTokens: j.usage?.prompt_tokens || 0, completionTokens: j.usage?.completion_tokens || 0, measured: Boolean(j.usage) };
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route(PROVIDER_CHAT, async route => {
    if (route.request().method() !== "POST") return route.continue();
    try {
      const response = await retryUpstream(
        () => route.fetch({ timeout: 90000, maxRedirects: 0 }),
        result => result.status(), result => result.dispose(),
      );
      await route.fulfill({ response });
      await response.dispose();
    } catch {
      await route.abort();
    }
  });
  const first = await openSite(context);
  if (ARMS.includes("agent")) await configureAgent(first);
  const state0 = await first.evaluate(async () => (await import("/js/board.js")).Board.publicState());
  const cases = buildCases(state0.today);
  const { out, titles, state } = await truthFor(first, cases);
  for (const c of cases) c.truth = out[c.id];
  // The baseline reads the board itself: the count line and every card, without the assistant panel.
  const pageText = await first.evaluate(() => ["#board-heading", "#calls-count", "#calls-list"].map(s => document.querySelector(s)?.innerText || "").join("\n"));
  console.log(`today ${state.today}, open calls ${state.openCalls}, cases ${cases.length}, model ${MODEL || "(site default)"}, page text ${pageText.length} chars`);

  // REUSE=<results file> takes an arm's answers from an earlier run of the same day instead of
  // asking again (used to re-score, and to re-run one arm).
  const earlier = process.env.REUSE ? JSON.parse(fs.readFileSync(process.env.REUSE, "utf8")) : null;
  const reuseArms = (process.env.REUSE_ARMS || "").split(",");
  const results = [];
  for (const arm of ARMS) {
    for (const c of cases) {
      let r;
      const old = reuseArms.includes(arm) && earlier?.state.today === state.today ? earlier.results.find(x => x.arm === arm && x.id === c.id) : null;
      try {
        if (old) {
          const { pass, detail, arm: a, id, kind, q, presented, ...rest } = old;
          r = rest;
        } else r = arm === "agent" ? await runAgent(first, c) : await runBaseline(c, pageText, state);
      } catch (e) {
        r = { answer: `ERROR ${scrub(e.message).split("\n")[0]}`, shortlist: null, seconds: 0, modelCalls: 0, promptChars: 0, completionChars: 0, promptTokens: 0, completionTokens: 0, measured: false };
      }
      const presented = c.kind === "filter" && JUDGE_MODEL && r.providerOk ? await presentedCalls(c, r.answer, titles) : null;
      const s = r.providerOk === false || (!old && r.providerOk !== true)
        ? { pass: false, detail: { error: r.answer.startsWith("ERROR ") ? r.answer : "model response unavailable or route/model mismatch" } }
        : score(c, r.answer, titles, r.shortlist, presented);
      results.push({ arm, id: c.id, kind: c.kind, q: c.q, pass: s.pass, detail: s.detail, presented, ...r, answer: scrub(r.answer) });
      console.log(`${arm} ${c.id} ${s.pass ? "PASS" : "FAIL"} ${r.seconds.toFixed(1)}s calls=${r.modelCalls} tok=${r.promptTokens}+${r.completionTokens} ${s.pass ? "" : JSON.stringify(s.detail)}`);
    }
  }
  await browser.close();

  const summary = {};
  for (const arm of ARMS) {
    const rows = results.filter(r => r.arm === arm);
    const byKind = {};
    for (const r of rows) { byKind[r.kind] ??= { pass: 0, n: 0 }; byKind[r.kind].n += 1; byKind[r.kind].pass += r.pass ? 1 : 0; }
    const sum = k => rows.reduce((a, r) => a + r[k], 0);
    // The streamed replies in the browser usually carry no usage block, so tokens of those
    // calls are estimated from characters (3.65 per token, measured on the calls that had one).
    const per = rows.flatMap(r => r.perCall || [{ reqChars: r.promptChars, completionChars: r.completionChars, promptTokens: r.promptTokens || null, completionTokens: r.completionTokens || null }]);
    const estPrompt = Math.round(per.reduce((a, c) => a + (c.promptTokens ?? c.reqChars / 3.65), 0));
    const estCompletion = Math.round(per.reduce((a, c) => a + (c.completionTokens ?? c.completionChars / 3.65), 0));
    summary[arm] = { pass: rows.filter(r => r.pass).length, n: rows.length, byKind, modelCalls: sum("modelCalls"), estPromptTokens: estPrompt, estCompletionTokens: estCompletion, promptTokens: sum("promptTokens"), completionTokens: sum("completionTokens"),
      promptChars: sum("promptChars"), completionChars: sum("completionChars"), measured: rows.every(r => r.measured), medianSeconds: rows.map(r => r.seconds).sort((a, b) => a - b)[Math.floor(rows.length / 2)] };
  }
  const outDir = path.join(__dirname, "results");
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${state.today}-${(MODEL || "default").replace(/[^a-z0-9.-]+/gi, "_")}${process.env.TAG ? "-" + process.env.TAG : ""}.json`);
  fs.writeFileSync(file, JSON.stringify({ site: SITE, router: new URL(ROUTER).host, model: MODEL, judgeModel: JUDGE_MODEL, state, summary, results }, null, 1));
  console.log(JSON.stringify(summary, null, 1));
  console.log("saved", file);
})().catch(e => { console.error(scrub(e.message).split("\n")[0]); process.exit(1); });
