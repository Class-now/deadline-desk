import test from "node:test";
import assert from "node:assert/strict";
import { scoreClash } from "../eval/score-clash.cjs";

test("a specific clash still counts when another pair or another milestone does not clash", () => {
  const steps = [
    { title: "Gossip Goblin x Showrunner AI Film Competition" },
    { title: "TYO Student Movie Award (7th)" },
    { title: "Flick AI Film Festival 2026" },
  ];
  const clash = `${steps[0].title} and ${steps[1].title} are due within 0 day(s) of each other.`;
  const plan = { steps, clashes: [clash] };
  const names = "Gossip Goblin x Showrunner and TYO Student Movie Award";
  assert.equal(scoreClash(plan, `${names} have the same submit date. No clash with Flick.`).pass, true);
  assert.equal(scoreClash(plan, `${names} clash on the listed day, with no conflict on the film upload date.`).pass, true);
  assert.equal(scoreClash(plan, `${names} fall on the same day. There is no clash for final uploads.`).pass, true);
  assert.equal(scoreClash(plan, "Flick AI Film Festival and TYO Student Movie Award clash.").pass, false);
  assert.equal(scoreClash(plan, `${names} do not clash.`).pass, false);
  assert.equal(scoreClash({ steps, clashes: [] }, "No clashes are reported.").pass, true);
});
