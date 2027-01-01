// What False Friends shares with every other agentic website: three reads, no keys, no
// personal data. Another site's agent can ask what a word means elsewhere before it
// promises anything to its own visitor.
import { Space, RuleMeaning, splits, compare } from "../kit/meaning-kit.js";

const WORDS = ["accessible", "gluten-free", "vegetarian"];
const spaces = {};
for (const word of WORDS) spaces[word] = new Space(await (await fetch(new URL(`../spaces/${word}.json`, import.meta.url))).json());
const word = { type: "string", enum: WORDS, description: "The word." };
const read = (name, description, properties, execute) => ({ name, description, effect: "read", availability: "bridge", callerOrigins: ["*"], inputSchema: { type: "object", additionalProperties: false, properties, required: Object.keys(properties) }, execute });
const voices = (w) => spaces[w].data.rulebooks.map((b) => ({ id: b.id, name: b.name, meaning: new RuleMeaning(spaces[w], b) }));

/** Read limits such as "door=80&lip=1" into a rule. */
function ruleFrom(space, text) {
  const way = {};
  for (const piece of text.split("&").filter(Boolean)) {
    const [id, raw] = piece.split("=");
    const value = space.part(id).values.find((v) => String(v) === raw) ?? (space.part(id).numeric && Number.isFinite(Number(raw)) ? Number(raw) : undefined);
    if (value === undefined) throw new Error(`${id} has no level ${raw}.`);
    way[id] = value;
  }
  return new RuleMeaning(space, { yes_when: [way] });
}
const showSplits = (space, found, a, b) => found.map((s) => ({ part: space.part(s.part).label, case: space.describe(s.case), case_key: s.key, [a]: s.a, [b]: s.b }));

export function registerActions(actions) {
  actions.register(read("explain_word", "What accessible, gluten-free or vegetarian means in each rulebook False Friends compares, with sources, parts and levels.", { word }, ({ word: w }) => ({ ok: true, word: w, parts: spaces[w].parts.map((p) => ({ id: p.id, label: p.label, levels: p.levels.map((l) => ({ value: l.v, label: l.label })) })), senses: spaces[w].data.rulebooks.map((b) => ({ id: b.id, who: b.name, says: b.says, source: b.source, where: b.where })) })));
  actions.register(read("compare_two", "The mildest case, for each part, on which two rulebooks differ about a word. Ids come from explain_word.", { word, a: { type: "string", maxLength: 20, description: "First rulebook id." }, b: { type: "string", maxLength: 20, description: "Second rulebook id." } }, ({ word: w, a, b }) => {
    const list = voices(w); const one = list.find((v) => v.id === a); const two = list.find((v) => v.id === b);
    if (!one || !two) return { ok: false, reason: `For ${w}, choose from: ${list.map((v) => v.id).join(", ")}.` };
    return { ok: true, word: w, a: one.name, b: two.name, first_disagreements: showSplits(spaces[w], splits(spaces[w], one.meaning, two.meaning), a, b) };
  }));
  actions.register(read("check_my_meaning", "Does a site's or a visitor's line for a word match what others mean? Give the hardest case still accepted in each part, such as door=80&lip=1. Returns, for each rulebook, the mildest case it refuses and you accept, and the other way round. Send no personal details.", { word, limits: { type: "string", minLength: 3, maxLength: 200, description: "Limits such as door=80&lip=1." } }, ({ word: w, limits }) => {
    const space = spaces[w]; let mine;
    try { mine = ruleFrom(space, limits); } catch (error) { return { ok: false, reason: error.message }; }
    return { ok: true, word: w, against: voices(w).map((v) => { const r = compare(space, v.meaning, mine); return { who: v.name, you_accept_they_refuse: r.mildestClash ? space.describe(r.mildestClash) : null, they_accept_you_refuse: r.mildestMissed ? space.describe(r.mildestMissed) : null }; }) };
  }));
}
