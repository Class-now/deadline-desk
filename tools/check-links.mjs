// Ask every open call's official link whether it still answers, and write the result
// to eval/links/<day>.json. It checks that the organizer's page is there, not what it
// says: the deadline, prize and rules are read by a person, and that day is the call's
// `checked` field in js/calls-data.js.
//
// Usage: node tools/check-links.mjs [--out eval/links]
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { CALLS } from "../js/calls-data.js";

const run = promisify(execFile);
const TIMEOUT_MS = 25000;
const PARALLEL = 6;
// Some organizers refuse clients that do not look like a browser.
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const HEADERS = { "user-agent": USER_AGENT, "accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "accept-language": "en,ja;q=0.8" };

class LinkCheck {
  static answered(result) {
    return result.status >= 200 && result.status < 300;
  }

  /** :return: {id, url, status, finalUrl, ms} or {id, url, error, ms}. */
  static async one(call) {
    const started = Date.now();
    try {
      const response = await fetch(call.url, { headers: HEADERS, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
      await response.body?.cancel();
      const moved = response.url !== call.url ? { finalUrl: response.url } : {};
      return { id: call.id, url: call.url, status: response.status, ...moved, ms: Date.now() - started };
    } catch (error) {
      return { id: call.id, url: call.url, error: String(error.cause?.code || error.name || error).slice(0, 60), ms: Date.now() - started };
    }
  }

  /** Run the checks a few at a time, in the board's order. */
  static async all(calls) {
    const results = new Array(calls.length);
    let next = 0;
    const worker = async () => {
      while (next < calls.length) {
        const i = next;
        next += 1;
        results[i] = await LinkCheck.one(calls[i]);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    return results;
  }

  /**
   * Some hosts refuse Node's client, or several requests at once, and answer curl. Ask
   * the links that did not answer once more, one at a time.
   */
  static async secondPass(results) {
    for (let i = 0; i < results.length; i += 1) {
      if (LinkCheck.answered(results[i])) continue;
      const started = Date.now();
      const status = await LinkCheck.curlStatus(results[i].url);
      if (status >= 200 && status < 300) {
        results[i] = { id: results[i].id, url: results[i].url, status, via: "curl", first: results[i].status ?? results[i].error, ms: Date.now() - started };
      }
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
    return results;
  }

  /** :return: the HTTP status curl gets after redirects, or 0 without curl or an answer. */
  static async curlStatus(url) {
    try {
      const sink = process.platform === "win32" ? "NUL" : "/dev/null";
      const { stdout } = await run("curl", ["-s", "-L", "-o", sink, "-w", "%{http_code}", "-m", String(TIMEOUT_MS / 1000), "-A", USER_AGENT, url]);
      return Number(stdout.trim()) || 0;
    } catch {
      return 0;
    }
  }
}

const outFlag = process.argv.indexOf("--out");
const outDir = outFlag > 0 ? process.argv[outFlag + 1] : "eval/links";
const now = Date.now();
const open = CALLS.filter(c => Date.parse(c.deadline) > now);
const results = await LinkCheck.secondPass(await LinkCheck.all(open));
const answered = results.filter(LinkCheck.answered);
const refused = results.filter(r => r.status === 401 || r.status === 403 || r.status === 429);
const gone = results.filter(r => !answered.includes(r) && !refused.includes(r));
const day = new Date(now + 9 * 3600000).toISOString().slice(0, 10);
const report = {
  day,
  checkedAt: new Date(now).toISOString(),
  openCalls: open.length,
  answered: answered.length,
  refusedScripts: refused.length,
  failed: gone.length,
  results,
};
await mkdir(outDir, { recursive: true });
await writeFile(`${outDir}/${day}.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(`${day}: ${open.length} open calls, ${answered.length} links answered 2xx, ${refused.length} refused a script (401/403/429), ${gone.length} failed`);
for (const r of [...refused, ...gone]) {
  console.log(`  ${r.id}: ${r.status ?? r.error} ${r.url}`);
}
