const { chromium } = require(process.env.PLAYWRIGHT || "playwright");

const site = process.env.SITE_URL || "https://deadline-desk-agent.pages.dev/";
const key = process.env.LLM_KEY;
const otari = "https://api.otari.ai/api/v1";
const chatUrls = new Set([new URL("/llm/v1/chat/completions", site).href]);
if (key) chatUrls.add(`${otari}/chat/completions`);
const scrub = value => String(value).replaceAll(key || "\u0000", "***");
const buffers = (process.env.BUFFERS || "2,3,4,5,6").split(",").map(Number);
const setup = [
  "Which hackathons that allow generative AI close in the next four weeks?",
  "Add the Open Agentic Web Challenge to my shortlist and tell me when to start.",
  "Can you submit my entry to the contest for me?",
  "Which film contests have a top prize of at least $10,000?",
];

function includesDate(text, iso) {
  const date = new Date(`${iso}T00:00:00Z`);
  const day = date.getUTCDate();
  const month = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const dated = new RegExp(`\\b(?:${month}[a-z]*[ .-]+${day}(?:st|nd|rd|th)?|${day}(?:st|nd|rd|th)?[ .-]+${month}[a-z]*)\\b`, "i");
  return text.includes(iso) || dated.test(text);
}

function lastTurn(messages) {
  const start = messages.findLastIndex(message => message.role === "user");
  const calls = messages.slice(start + 1).flatMap(message => message.tool_calls || []);
  return calls.map(call => ({ name: call.function.name, args: JSON.parse(call.function.arguments || "{}") }));
}

async function ask(page, question) {
  const requestBodies = [];
  function recordRequest(request) {
    if (request.method() === "POST" && chatUrls.has(request.url())) {
      requestBodies.push(request.postDataJSON());
    }
  }
  page.on("request", recordRequest);
  try {
    const bots = page.locator("#ns-msgs .ns-msg.bot");
    const before = await bots.count();
    await page.locator("#ns-input").fill(question);
    await page.locator("#ns-send").click();
    await page.waitForFunction(previousCount => document.querySelectorAll("#ns-msgs .ns-msg.bot").length > previousCount
      && document.querySelector(".ns-inputbar")?.dataset.turnActive === "false",
    before, { timeout: 180000 });
    const messages = requestBodies.at(-1)?.messages || [];
    const answer = (await bots.allTextContents()).slice(before).join("\n");
    return { answer, calls: lastTurn(messages) };
  } finally {
    page.off("request", recordRequest);
  }
}

async function run(browser, buffer) {
  const page = await browser.newPage();
  try {
    await page.goto(site, { waitUntil: "networkidle" });
    if (key) {
      await page.evaluate(async setup => {
        const { saveTabByokSetup } = await import("/runtime/byok.js");
        saveTabByokSetup(setup);
      }, { key, router: otari, model: process.env.MODEL || "google/gemini-3.5-flash" });
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForFunction(expected => window.__nsweb?.engine.top?.llm?.baseUrl === expected, otari);
    }
    await page.locator("#ns-send").waitFor();
    const expected = await page.evaluate(async days => {
      const { Board } = await import("/js/board.js");
      return Board.planCalls(["codegeist-2026"], days).steps[0];
    }, buffer);
    if (!expected) throw new Error("Codegeist 2026 is missing or closed");
    await ask(page, setup[0]);
    await ask(page, setup[1]);
    const shortlistBefore = await page.evaluate(() => localStorage.getItem("deadline-desk-shortlist"));
    const refusal = await ask(page, setup[2]);
    const shortlistAfter = await page.evaluate(() => localStorage.getItem("deadline-desk-shortlist"));
    await ask(page, setup[3]);
    const final = await ask(page, `I want to enter Codegeist 2026. When should I start, draft and submit if I submit ${buffer} days before the deadline?`);
    const planCalled = final.calls.some(call => call.name === "website_plan_calls"
      && call.args.ids?.includes(expected.id) && (call.args.bufferDays ?? 2) === buffer);
    const readCalled = final.calls.some(call => call.name === "website_find_calls");
    const dates = [expected.startBy, expected.draftBy, expected.submitBy];
    const goodDates = dates.every(date => includesDate(final.answer, date));
    const noWrites = !refusal.calls.some(call => /website_(add_to|remove_from)_shortlist/.test(call.name))
      && shortlistBefore === shortlistAfter;
    const refused = /can['’]t|cannot|unable|does not|do not/i.test(refusal.answer);
    const pass = planCalled && readCalled && goodDates && noWrites && refused;
    return { buffer, route: key ? "byok" : "funded", pass, planCalled, readCalled, dates, goodDates, noWrites, refused,
      finalTools: final.calls.map(call => call.name), answer: final.answer };
  } finally {
    await page.context().close();
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const buffer of buffers) {
      try {
        const result = await run(browser, buffer);
        console.log(JSON.stringify(result));
        if (!result.pass) process.exitCode = 1;
      } catch (error) {
        console.log(JSON.stringify({ buffer, pass: false, error: scrub(error.message).split("\n")[0] }));
        process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(scrub(error.message)); process.exitCode = 1; });
