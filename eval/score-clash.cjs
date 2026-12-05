const positive = /\b(?:clash(?:es|ed)?|conflict(?:s)?|overlap(?:s)?|same (?:submit(?:mission)? )?(?:date|day)|coincide(?:s)?)\b/;
const negative = /\b(?:no(?: .*?)? (?:clash(?:es)?|conflicts?|overlaps?)|none of .*? clash|do(?:es)? not (?:clash|conflict|overlap)|don['’]t (?:clash|conflict|overlap))\b/;

function titlePrefix(title) {
  const words = title.toLowerCase().match(/[a-z0-9]+/g) || [];
  return words.slice(0, 3).join(" ");
}

function scoreClash(plan, answer) {
  const clauses = answer.toLowerCase().replace(/[*_`]/g, "").split(/\r?\n|[.!?;]\s+|,\s+(?=(?:with no|and no|but|while|however)\b)/);
  const claims = clauses.filter(clause => positive.test(clause) && !negative.test(clause));
  const pairs = plan.clashes.map(clash => plan.steps
    .filter(step => clash.includes(step.title))
    .map(step => titlePrefix(step.title)));
  const pass = pairs.length === 0
    ? clauses.some(clause => negative.test(clause)) && claims.length === 0
    : pairs.every(pair => pair.length === 2 && claims.some(clause => {
      const words = (clause.match(/[a-z0-9]+/g) || []).join(" ");
      return pair.every(title => words.includes(title));
    }));
  return { pass, detail: { clashes: pairs.length } };
}

module.exports = { scoreClash };
