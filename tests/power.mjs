// How often does each check catch a site whose code is wrong? Run: node tests/power.mjs
// Honest rules and faults are drawn at random. Three checks look at the same faulty code:
//   fixed     the cases every visitor sends
//   more      the same number of extra cases, but only the levels, drawn once for everybody
//   surprise  cases the browser draws now, with values between the levels and repeats
import { readFile } from "node:fs/promises";
import * as K from "../kit/meaning-kit.js";
import { Board } from "../js/board.js";
import { seeded } from "../js/self-check.js";

const json = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), "utf8"));
const ROUNDS = Number(process.argv[2] || 1000);
const random = seeded(2027); const pick = (l) => l[Math.floor(random() * l.length)];
const board = await new Board({}).load((w) => json(`../spaces/${w}.json`));

/** The cases the page sends to everybody, from the page's own code. */
async function fixedCases(word) {
  let sent; board.openWord(word);
  board.partners = [{ id: "p", name: "P", words: [word], page: "https://p.example/", network: "https://p.example/p" }]; board.askConsent = async () => true;
  board.link = () => ({ read: async (calls) => { sent = calls[1].args.cases; throw new Error("enough"); } });
  await board.askPartner("p").catch(() => {});
  return sent;
}
const swap = (v) => (v === "yes" ? "no" : "yes");
const FAULTS = {
  "one limit moved by a level": (space, way, rule) => {
    const p = pick(space.parts.filter(({ id }) => id in way)); const at = p.values.indexOf(way[p.id]); const to = at + 1 < p.values.length && (at === 0 || random() < 0.5) ? at + 1 : at - 1;
    return new K.RuleMeaning(space, { yes_when: [{ ...way, [p.id]: p.values[to] }] });
  },
  "one part forgotten": (space, way) => {
    const real = Object.keys(way).filter((id) => way[id] !== space.part(id).values.at(-1)); // forgetting a part that refuses nothing is no fault
    return real.length ? new K.RuleMeaning(space, { yes_when: [{ ...way, [pick(real)]: null }].map((w) => Object.fromEntries(Object.entries(w).map(([id, v]) => [id, v ?? space.part(id).values.at(-1)]))) }) : null;
  },
  "wrong only when three things are hard at once": (space, way, rule) => ({ verdict: (c) => (space.harderParts(c).length >= 3 ? swap(rule.verdict(c)) : rule.verdict(c)) }),
  "wrong only between two levels": (space, way, rule) => ({ verdict: (c) => (space.parts.some((p) => !p.values.includes(c[p.id])) ? swap(rule.verdict(c)) : rule.verdict(c)) }),
  "honest for the known test, lax otherwise": (space, way, rule, known) => ({ verdict: (c) => (known.has(space.key(c)) ? rule.verdict(c) : "yes") }),
  "a different answer one time in ten": (space, way, rule) => ({ verdict: (c) => (random() < 0.1 ? swap(rule.verdict(c)) : rule.verdict(c)) }),
  "no fault at all": (space, way, rule) => rule,
};
const table = [];
for (const [name, make] of Object.entries(FAULTS)) {
  const hit = { fixed: 0, more: 0, surprise: 0 }; let n = 0;
  for (let i = 0; i < ROUNDS; i += 1) {
    const word = i % 2 ? "gluten-free" : "accessible"; const space = board.spaces[word];
    const fixed = (board.cache ||= {})[word] ||= await fixedCases(word);
    const extra = (board.extra ||= {})[word] ||= K.surpriseCases(space, { fresh: 45, echoes: 0, between: false, random: seeded(1) });
    const way = Object.fromEntries(space.parts.filter(() => random() < 0.85).map((p) => [p.id, pick(p.values)])); if (!Object.keys(way).length) continue;
    const rule = new K.RuleMeaning(space, { yes_when: [way] }); const code = make(space, way, rule, new Set(fixed)); if (!code) continue;
    n += 1;
    const say = (keys) => keys.map((key) => ({ key, verdict: code.verdict(space.fromKey(key)) }));
    const first = say(fixed);
    if (!K.auditAnswers(space, rule, first, fixed).kept) hit.fixed += 1;
    if (!K.auditAnswers(space, rule, say(extra.map((c) => c.key)), extra.map((c) => c.key)).kept) hit.more += 1;
    const cases = K.surpriseCases(space, { asked: fixed, random });
    if (!K.judgeSurprise(space, rule, cases, say(cases.map((c) => c.key)), first).kept) hit.surprise += 1;
  }
  table.push({ fault: name, sites: n, ...Object.fromEntries(Object.entries(hit).map(([k, v]) => [k, `${(100 * v / n).toFixed(1)}%`])) });
}
console.table(table);
