# Deadline Desk — an open agentic website

Deadline Desk lists prize contests and hackathons you can still enter, sorted by deadline.
Filter by category, language, generative-AI rules, prize and dates, shortlist a few, and the
desk works back from each deadline to start, draft and submit dates (with an `.ics` export).

The page has an embedded assistant built with the
[agentify-website skill](https://github.com/cognizant-ai-labs/agentic-web) of the
Worldwide Agentic Web MVP spec. It runs in your browser, with no key needed (the site pays for a
small daily allowance; your own key works too), answers only
from the board's data, and acts through the same functions as the page's buttons.

- Live site: https://deadline-desk-agent.pages.dev/
- Network URL (what another agent site puts in its `tools`): https://deadline-desk-agent.pages.dev/deadline_desk
  (manifest: `agent-manifest.json`, network: `deadline_desk.network.json`)
- MCP endpoint (read-only, no key, CORS open): https://deadline-desk-agent.pages.dev/api/mcp

## Try it without a key

Open the site and ask. The default model route is the site's own, `/llm/v1`
(`llm_router.publisher_funded` in `agent-manifest.json`, spec section 4, "Default
inference"), so a visitor needs no account and no key. The route is a small server
function ([js/funded-route.js](js/funded-route.js)) that:

- adds the site's provider key from a server secret, and never forwards a key that comes
  from the browser;
- pays for one model only, `alibaba/qwen3.8-flash`, the model the network file names, and
  sets the output limit itself;
- asks the provider again when the provider's own upstream is down (HTTP 502, 503, 504 or
  a dropped connection): twice more for the same model, then once for a backup model,
  `google/gemini-3.5-flash`. On 2026-12-03 the provider answered 502 for about half of the
  calls to the paid model for over an hour; with this in place the chat kept answering.
  A visitor's call is counted once however many tries it takes;
- serves this site's own pages only, and counts calls: 250 a day for everyone, 80 a day
  for one visitor, 5,000 in total. One question takes about 2.5 calls. When an allowance
  is used up, or the counter cannot be saved, the chat says so in plain words and asks for
  the visitor's own key;
- keeps no messages. The counter holds a number per day and a short hash per visitor.

A visitor who adds their own key in **⚙ AI model settings** leaves this route: the browser
then sends the key straight to the provider (`llm_router.byok_router`), never to this site.

## Measured

30 questions to the hosted assistant with a real model (`alibaba/qwen3.8-flash` through
Otari), each answer checked against what the page's own `Board` code returns at that
moment (2026-11-22, [eval/](eval/README.md)):

| | Right | Cost per question |
|---|---|---|
| The site's assistant, run 1 | 30 / 30 | about $0.0015 |
| The site's assistant, run 2 | 29 / 30 | about $0.0015 |
| Same model, no tools, the board's text pasted in | 18 / 30 (18 of the 22 it could answer from text) | about $0.0011 |

The one miss: asked for "writing contests", the assistant also listed two poetry calls and
an essay prize, labelled as such. The pasted-page misses were date windows, prize
thresholds and categories, which the assistant leaves to the page's code. Median answer
time 19 seconds.

## Where each fact comes from

Every call on the board carries its organizer's page (`url`) and the day its listing was
last checked there (`checked`). Both travel with every answer: the page's cards, the
assistant's tools, the reads shared with other sites and the MCP endpoint all return the
same summary from `Board.summary()`. A call checked more than 7 days ago comes back with
`stale: true` and is marked on its card, and the board state counts them (`staleCalls`),
so an agent on another site can tell a fresh listing from an old one and send its visitor
to the organizer's page.

The assistant is told nothing about the calls in advance. Its prompt and its tool
definitions name no call, not even an id, so every fact has to come from a search in the
same turn, and the page refuses an id it does not know (a test checks both).

The last pass was on 2026-12-01 (Japan time):

- **56 of 56 open calls were read on the organizer's page that day.** Of the 36 already
  listed, 34 were unchanged and 2 had changed: one organizer had extended its deadline by
  a month and raised its top prize, and one closing time was 30 minutes earlier than
  listed. 20 calls that close between mid-January and April 2027 were added.
- **54 of 56 official links answered a script** (`node tools/check-links.mjs`, result in
  [eval/links/2026-12-01.json](eval/links/2026-12-01.json)). The other two refuse scripts
  with 403 and were opened in a browser.
- Where an organizer gives a day and no time, the board lists the end of that day in the
  organizer's zone. Where a wording can be read two ways, it lists the earlier reading.

## What the assistant can do

| Action | Effect | Wraps |
| --- | --- | --- |
| `website_get_board_state` | read | `Board.getState()` — today (JST), the day the whole board was last checked, how many open calls are stale, filters, shortlist |
| `website_find_calls` | read | `Board.findCalls()` — search by filters, sorted by deadline; each call with its official link and `checked` day |
| `website_show_calls` | write | `Board.showCalls()` — filter the list on the page |
| `website_add_to_shortlist` | write | `Board.addToShortlist()` — refuses unknown ids, closed calls, duplicates, a full list |
| `website_remove_from_shortlist` | write | `Board.removeFromShortlist()` |
| `website_plan_shortlist` | read | `Board.planShortlist()` — start/draft/submit dates and clashes |
| `website_plan_calls` | read | `Board.planCalls()` — the same plan for calls named by id, no shortlist needed |

It declines what the site cannot do: registering or submitting an entry, writing or judging
entries, contacting organizers, or confirming eligibility beyond what the board lists. It
then gives the call's official link. Nothing here is irreversible, so no action needs a
confirmation dialog.

## What another agent site gets

The spec runs a called site's network in the *caller's* browser, where the called site's
page does not exist. Deadline Desk still answers with real data, in two ways.

| Path | Used when | What runs |
| --- | --- | --- |
| Shared reads (`bridge/bridge-actions.js`) | the caller's runtime loads this site's action bridge | `get_board_state`, `find_calls` and `plan_calls`, in a hidden frame on this site's origin, with the page's own `Board` code |
| `board_lookup`, the second agent | the front agent has no `website_*` tools at all | this site's MCP endpoint, `/api/mcp`, with the same `Board` code on the server |

The three shared reads have the names and input of the page's own actions, so one set of
instructions fits both places. They list `"*"` as caller, because they return only what
the public page shows everyone: open calls, deadlines, prizes and official links. The
shortlist and the filters on a visitor's page belong to that visitor, so the bridge shares
neither, and no write is shared: a caller's visitor is told that shortlists are kept on
this site's page.

The caller's visitor sees one consent card, for Deadline Desk, before anything is fetched.
The caller's key goes only to the caller's router: this site receives the static file
requests, or the MCP tool arguments, and nothing else.

## Call Deadline Desk from your agent site

1. Put `"https://deadline-desk-agent.pages.dev/deadline_desk"` in the calling agent's `tools`.
2. Put `"https://deadline-desk-agent.pages.dev"` in your manifest's `allowed_peers`.
3. Label it in your `.hocon`: `"link_labels": {"https://deadline-desk-agent.pages.dev/deadline_desk": "Deadline Desk"}`.
4. Tell your agent when to ask, for example: "For contests, hackathons or prize deadlines,
   ask deadline_desk which open calls match."

Check it from your side with the spec repository's script:

```shell
node skills/agentify-website/scripts/check_partner.mjs https://deadline-desk-agent.pages.dev/deadline_desk --origin <your origin>
```

## A site that calls it: Spare Hours

[Spare Hours](https://spare-hours-agent.pages.dev/)
([code](https://github.com/Class-now/spare-hours)) is a second agentic website on another
origin. It holds a visitor's free hours per weekday and knows nothing about contests. Its
assistant asks Deadline Desk which calls are open, after the consent card, and then tests
each one against the visitor's own week. Try there: "Ask Deadline Desk which hackathons
that allow generative AI close in the next eight weeks, and tell me which ones fit my
week."

## Use the board from any MCP client

`POST https://deadline-desk-agent.pages.dev/api/mcp` speaks JSON-RPC 2.0 (MCP, stateless,
plain JSON answers). Two read-only tools, backed by the same `js/board.js` the page runs:

- `find_open_calls`: filters `category`, `language`, `aiPolicy`, `minPrizeUsd`,
  `withinDays`, `deadlineFrom`, `deadlineTo`, `keyword`, `limit`. Returns today's date in
  Japan time and the open calls sorted by deadline.
- `plan_deadlines`: `ids` (1 to 12) and `bufferDays`. Returns start, draft and submit dates
  and clashes. Nothing is stored.

```shell
curl -s https://deadline-desk-agent.pages.dev/api/mcp -H "Content-Type: application/json"   -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"find_open_calls","arguments":{"category":"hackathon","withinDays":28}}}'
```

This site calls no partner sites. Two sites call it: [Spare Hours](https://spare-hours-agent.pages.dev/)
(my own reference caller, on its own origin) and [BacaJelas](https://bacajelas-agentic.web.app/)
(another team's reading site, which lists Deadline Desk in its `links.json`).

## Privacy

Without a key, the assistant sends your messages, and the page data it reads, through
this site's route `/llm/v1` to the model provider (Otari). The route stores no messages.
With your own key, they go straight from your browser to the LLM provider you choose in
**⚙ AI model settings**, and the key stays in this site's browser storage. To stop,
select **Delete setup** under **Advanced settings (optional)** and close the tab. The
shortlist is kept in your browser's local storage only.

## Run it locally

From the root of a clone of `cognizant-ai-labs/agentic-web`, with Node.js 22 or newer:

```shell
node skills/agentify-website/scripts/serve_site.mjs <path to this folder> --port 8080
```

Then open http://127.0.0.1:8080/. Tests (no LLM is called):

```shell
node skills/agentify-website/scripts/build_network.mjs <this folder>/deadline_desk.hocon --manifest <this folder>/agent-manifest.json --check
node --test <this folder>/tests/agentified.test.mjs <this folder>/tests/mcp.test.mjs
```

## Files

- `index.html`, `styles.css`, `js/board.js` (page logic), `js/calls-data.js` (the board: every call with its official link and the day it was checked there)
- `tools/check-links.mjs` (asks every open call's official link whether it still answers) → `eval/links/<day>.json`
- `site-actions.js` (actions), `site.js` and `assistant.css` (the assistant on the page)
- `deadline_desk.hocon` (network source) → `deadline_desk.network.json` (generated)
- `agent-manifest.json`, `links.json`, `agent-mcp.json`, `.well-known/` (discovery), `bridge/` (for calling sites: the bridge page the build writes, and `bridge-actions.js`, the three reads shared with them)
- `api/mcp.js` (the MCP endpoint), `functions/api/mcp.js` (runs it as a Cloudflare Pages Function), `_headers` (CORS on the public files, the sandbox worker's CSP)
- `js/funded-route.js` (the default model route the site pays for), `functions/llm/v1/[[path]].js` (runs it as a Cloudflare Pages Function), `wrangler.toml` (the counter store's binding)
- `runtime/` (the browser runtime from the skill, unchanged), `tests/` (28 tests: the page and network, the shared reads, where each fact comes from, the MCP endpoint, and the default model route)

## Limits

Static files plus two small server functions (the MCP endpoint and the default model route), with the skill's patched copy of the nsdeploy
runtime. Write actions run without a dialog. The board is checked by hand, call by call;
it says when, and marks a call after 7 days, but always confirm rules and deadlines on the
organizer's page. The LLM provider must allow CORS. The
network file, including instructions, is public. Opened from another origin, such as a
local copy, the page's assistant still works, but `/api/mcp` is then a third-party
service and the runtime asks before contacting it.

## License

MIT (see `LICENSE`). The files under `runtime/` keep their own license, Apache 2.0 (`runtime/LICENSE.txt`).
