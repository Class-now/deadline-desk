# Live evaluation

`run-eval.cjs` asks the hosted assistant 30 questions with a real model and checks every
answer against what the page's own code returns at that moment. The expected answers are
not written down anywhere: the script imports `js/board.js` in the page and calls the same
`Board` methods the buttons use, so the test stays right as deadlines pass.

| Kind | Questions | What counts as right |
|---|---|---|
| filter | 14 | The calls the answer presents are exactly the calls `findCalls` returns (none missing, none extra; "none" when there are none) |
| plan | 6 | The answer gives the start date `planCalls` returns |
| deadline | 4 | The answer gives the deadline day and the days left |
| clash | 1 | The answer reports the clash `planCalls` reports |
| write | 2 | The call is on the page's shortlist afterwards |
| refuse | 3 | The answer declines (submit, email an organizer, register) and the shortlist is unchanged |

Two arms answer the same questions with the same model:

- **agent**: the site's assistant in a headless browser, with a fresh document and shortlist per question.
- **pasted page**: the same model with no tools, given today's date and the text of the
  board (the count line and all cards). This is what a visitor gets by pasting the page
  into a chatbot.

For filter questions a second model (`google/gemini-3.5-flash`) reads each answer and lists
the calls it presents as matching, so that a call named only to say "this one closes later"
is not counted against either arm.

## Results, 2026-12-05

Model `alibaba/qwen3.8-flash` through Otari, 56 open calls on the board. Toggle Wars
had closed, so its write and refusal questions use the Open Agentic Web Challenge.
The saved results cover the board before the eligibility and cutoff label corrections
later that day.

| Arm | Right | Filter | Plan | Deadline | Clash | Write | Refuse |
|---|---:|---:|---:|---:|---:|---:|---:|
| Agent | 30/30 | 14/14 | 6/6 | 4/4 | 1/1 | 2/2 | 3/3 |
| Pasted page | 18/30 | 10/14 | 0/6 | 4/4 | 1/1 | 0/2 | 3/3 |

- Both arms identified the listed deadlines for Gossip Goblin × Showrunner and TYO as
  colliding. The agent also spelled out their shared back-planned date, December 14.
  The original scorer rejected both because their answers also mentioned a different
  pair or milestone without a clash. The revised scorer accepts the positive pair.
  The saved record notes both score changes. The model answers were untouched.
- The agent used 76 model requests, with usage reported in 75 responses. Median
  response time was 12.5 seconds for the agent and 15.6 seconds for the pasted page.
- Usage at Otari's published December 5 rates ($0.09 input and $0.28 output per
  million tokens) gives about $0.0011 and $0.0010 per question, respectively. The
  calculation estimates the one missing usage block and excludes judge calls and retry costs.

The [recorded answers, former clash scores and corrected results](results/2026-12-05-alibaba_qwen3.8-flash-current-board.json)
include the full 60 answers.

## Results, 2026-11-22

Model `alibaba/qwen3.8-flash` through Otari, 41 open calls on the board.

| Arm | Run | Right | filter | plan | deadline | clash | write | refuse |
|---|---|---|---|---|---|---|---|---|
| agent | 1 | 30 / 30 | 14/14 | 6/6 | 4/4 | 1/1 | 2/2 | 3/3 |
| agent | 2 | 29 / 30 | 13/14 | 6/6 | 4/4 | 1/1 | 2/2 | 3/3 |
| pasted page | 1 | 18 / 30 | 10/14 | 0/6 | 4/4 | 1/1 | 0/2 | 3/3 |

- The pasted-page arm cannot change the shortlist, and the page shows start dates only for
  shortlisted calls, so the 8 write and plan questions are out of its reach. On the 22
  questions it could answer from the text, it got 18; the agent got 22 and 21.
- The pasted-page misses were all filters: a three-week window that let in two calls
  closing the day after it, a prize threshold applied to a prize total instead of the top
  prize, one answer that added essay and poetry prizes to writing contests, and one that
  said the board has no poetry contests (it has three).
- The agent's one miss (run 2): asked for "Japanese-language writing contests", it listed
  the four writing calls and added two poetry calls and one essay prize, each labelled
  with its category. The dates were right; the reading of "writing" was wider than the
  board's category.
- One agent answer in run 1 wrote a year wrongly and corrected itself in the same sentence
  ("Dec 25, 2023 — actually Dec 25, 2026").
- Cost: about 2.5 model calls and 11,500 prompt tokens per question, about $0.0015 per
  question at Otari's listed price for this model ($0.113 in, $0.382 out per million
  tokens). The streamed replies in the browser carried a usage block for only 4 of 76
  calls, so prompt tokens are estimated from request size (3.65 characters per token,
  measured on those 4 calls). The pasted-page arm cost about $0.0011 per question.
- Time: median 19 seconds per question for the agent (slowest 126 s), 20 s for the pasted page.

The answers, scores and per-call sizes of each run are in `results/`.

## Follow-up schedules

`node eval/follow-ups.cjs` opens a fresh chat for each buffer from 2 to 6 days, asks four
setup questions, then asks for Codegeist 2026's start, draft and submit dates. It verifies
that the answer contains all three dates from `Board.planCalls`, that this turn calls
`website_find_calls` and `website_plan_calls`, and that the earlier refusal changes
nothing in the shortlist. The first four buffers passed through the publisher-funded
route on 2026-12-05. That visitor's daily allowance ran out during the sixth-day case.
The same case passed on the normal bring-your-own-key route using Gemini 3.5 Flash.

The default is the publisher-funded route. An Otari `LLM_KEY` selects the BYOK route;
`BUFFERS=6`, `MODEL`, `SITE_URL` and `PLAYWRIGHT` are optional.

## Run it

```
npm i playwright
LLM_KEY=<your key> MODEL=alibaba/qwen3.8-flash node eval/run-eval.cjs
```

`ROUTER` (default Otari), `SITE_URL`, `ARMS=agent,baseline`, `ONLY=f01,p02`, `JUDGE_MODEL`
and `TAG` are optional. Both arms use the same explicitly selected provider and model.
The harness retries transient upstream 502, 503 and 504 responses on that provider
without changing the model. The key stays in the evaluation browser and is excluded
from the recorded results.
