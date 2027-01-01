// The page tests its own engine, in the visitor's browser or in node.
//
// Nobody has to trust our green tick: the verdicts are worked out a second time by a
// reference that shares no code with the engine, on random rules, answers and rooms. Then
// the engine is broken on purpose, one way at a time, and the same checks must notice. A
// check that cannot fail proves nothing.

const YES = "yes"; const NO = "no"; const UNSAID = "unsaid"; const UNTESTED = "untested";

/** A small seeded generator, so that a failure can be repeated from its seed. */
export const seeded = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---- the reference: slow, plain, and written without looking at the engine ----

/** Position of a value on its scale. Values between two levels fall between two positions. */
function place(part, value) {
  const at = part.levels.findIndex((l) => l.v === value);
  if (at >= 0) return at;
  for (let i = 1; i < part.levels.length; i += 1) {
    const [a, b] = [part.levels[i - 1].v, part.levels[i].v];
    if (value > Math.min(a, b) && value < Math.max(a, b)) return i - 1 + Math.abs(value - a) / Math.abs(b - a);
  }
  const first = part.levels[0].v; const last = part.levels[part.levels.length - 1].v;
  return Math.abs(value - first) < Math.abs(value - last) ? -1 : part.levels.length;
}
const below = (data, a, b) => data.parts.filter((p) => place(p, a[p.id]) > place(p, b[p.id])).length === 0;
export const reference = {
  rule(data, ways, item) {
    const marks = ways.map((way) => {
      let mark = 2;
      for (const p of data.parts) {
        const silent = way[p.id] === undefined;
        if (!silent && item[p.id] !== null && place(p, item[p.id]) > place(p, way[p.id])) return 0;
        if (item[p.id] === null || (silent && place(p, item[p.id]) > 0)) mark = 1;
      }
      return mark;
    });
    return [NO, UNSAID, YES][Math.max(...marks)];
  },
  answers(data, answers, item) {
    if (answers.some((a) => a.verdict === NO && below(data, a.case, item))) return NO;
    if (answers.some((a) => a.verdict === YES && below(data, item, a.case)) || data.parts.every((p) => place(p, item[p.id]) <= 0)) return YES;
    return UNTESTED;
  },
};

// ---- the checks ----

export function runChecks(K, spaces, { rounds = 60, seed = 1 } = {}) {
  const random = seeded(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const wrong = []; let count = 0;
  const check = (name, ok, detail) => { count += 1; if (!ok && wrong.length < 40) wrong.push({ name, detail: detail() }); };
  for (const data of spaces) {
    const space = new K.Space(data);
    const value = (p) => { const i = Math.floor(random() * p.levels.length); if (i === 0 || typeof p.levels[i].v !== "number" || random() < 0.6) return p.levels[i].v; const v = Math.round((p.levels[i - 1].v + (p.levels[i].v - p.levels[i - 1].v) * random()) * 10) / 10; return space.sane(p.id, v) ? v : p.levels[i].v; };
    const any = () => Object.fromEntries(data.parts.map((p) => [p.id, value(p)]));
    const near = () => { const item = Object.fromEntries(data.parts.map((p) => [p.id, p.levels[0].v])); for (let n = 1 + Math.floor(random() * 2); n; n -= 1) { const p = pick(data.parts); item[p.id] = value(p); } return item; };
    const some = () => (random() < 0.5 ? any() : near());
    const way = (keep) => Object.fromEntries(data.parts.filter(() => random() < keep).map((p) => [p.id, pick(p.levels).v]));
    const say = (item) => `${data.word}: ${Object.entries(item).map(([k, v]) => `${k}=${v}`).join(" ")}`;
    for (let round = 0; round < rounds; round += 1) {
      // 1. A published rule gives the verdict the reference gives, also with unmeasured parts.
      const ways = Array.from({ length: 1 + Math.floor(random() * 2) }, () => way(0.7));
      const rule = new K.RuleMeaning(space, { yes_when: ways });
      for (let i = 0; i < 6; i += 1) {
        const item = some(); if (random() < 0.3) item[pick(data.parts).id] = null;
        const want = reference.rule(data, ways, item);
        check("rule", rule.verdict(item) === want, () => `${say(item)} should be ${want}`);
      }
      // 2. Answers spread to easier and harder cases, and no further.
      const truth = way(1); const pair = [pick(data.parts).id, pick(data.parts).id];
      const real = (item) => { if (reference.rule(data, [truth], item) !== YES) return NO; return pair[0] !== pair[1] && pair.every((id) => place(space.part(id), item[id]) >= place(space.part(id), truth[id]) && place(space.part(id), truth[id]) > 0) ? NO : YES; };
      const me = new K.AnswerMeaning(space); const told = [];
      for (let i = 0; i < 6; i += 1) { const item = some(); const verdict = real(item); if (space.key(item) === "easiest") continue; me.add(item, verdict); told.push({ case: item, verdict }); }
      for (let i = 0; i < 6; i += 1) { const item = some(); const want = reference.answers(data, told, item); check("answers", me.verdict(item) === want, () => `${say(item)} should be ${want}`); }
      // 3. What two people both accept is a yes only when each says yes.
      const other = new K.AnswerMeaning(space); const toldToo = [];
      for (let i = 0; i < 4; i += 1) { const item = some(); const verdict = rule.verdict(item) === YES ? YES : NO; if (space.key(item) === "easiest") continue; other.add(item, verdict); toldToo.push({ case: item, verdict }); }
      const both = K.AnswerMeaning.both(me, other);
      for (let i = 0; i < 6; i += 1) { const item = some(); const [a, b] = [reference.answers(data, told, item), reference.answers(data, toldToo, item)]; const want = a === NO || b === NO ? NO : a === YES && b === YES ? YES : UNTESTED; check("two people", both.verdict(item) === want, () => `${say(item)} should be ${want}`); }
      // 4. All limits at once: the questions end, and the set they name is refused and minimal.
      const mine = new K.AnswerMeaning(space);
      for (const p of data.parts) { const at = place(p, truth[p.id]); if (at > 0) mine.add({ [p.id]: truth[p.id] }, YES); if (at + 1 < p.levels.length) mine.add({ [p.id]: p.levels[at + 1].v }, NO); }
      let found = K.together(space, mine); let asked = 0;
      while (found.status === "ask" && asked < 40) { mine.add(found.case, real(found.case)); asked += 1; found = K.together(space, mine); }
      const corner = Object.fromEntries(data.parts.map((p) => [p.id, truth[p.id]]));
      const hard = data.parts.filter((p) => place(p, truth[p.id]) > 0).map((p) => p.id);
      const want = hard.length < 2 ? "none" : real(corner) === YES ? "fine" : "clash";
      check("all at once", found.status === want, () => `${say(corner)} should be ${want}, got ${found.status}`);
      if (found.status === "clash") check("all at once", real(found.case) === NO && found.parts.every((id) => real({ ...found.case, [id]: space.part(id).values[0] }) === YES), () => `${say(found.case)} is not a smallest refused set`);
      // 5. The rule you can publish never says yes to something you refused.
      const published = new K.RuleMeaning(space, mine.toRule());
      for (const a of mine.answers) if (a.verdict === NO) check("your rule", published.verdict(a.case) !== YES, () => `${say(a.case)} was refused and is published as a yes`);
      // 6. A fact that is missing or cannot be right is never read as an easy one.
      const facts = any(); const gone = pick(data.parts); const raw = { ...facts };
      if (random() < 0.5) delete raw[gone.id]; else raw[gone.id] = typeof gone.levels[0].v === "number" ? pick([-4, NaN, "a lot", 1e9]) : "??";
      check("missing facts", K.readFacts(space, raw).facts[gone.id] === null, () => `${gone.id} was missing and got a value`);
      check("missing facts", new K.RuleMeaning(space, { yes_when: [corner] }).verdict({ ...space.easiest(), [gone.id]: null }) !== YES, () => `a yes although ${gone.id} was not measured`);
      // 7. A surprise check passes honest code, and never passes code that swaps one verdict.
      if (round % 6 === 0) {
        const cases = K.surpriseCases(space, { fresh: 20, echoes: 4, asked: ["easiest"], random });
        const honest = cases.map((c) => ({ key: c.key, verdict: rule.verdict(c.case) }));
        const first = [{ key: "easiest", verdict: rule.verdict(space.easiest()) }];
        check("surprise check", K.judgeSurprise(space, rule, cases, honest, first).kept, () => "honest code was blamed");
        const at = Math.floor(random() * honest.length);
        check("surprise check", !K.judgeSurprise(space, rule, cases, honest.map((a, i) => (i === at ? { ...a, verdict: a.verdict === YES ? NO : YES } : a)), first).kept, () => "a swapped verdict was missed");
        check("surprise check", !K.judgeSurprise(space, rule, cases, honest.slice(1), first).kept, () => "a missing answer was missed");
      }
    }
  }
  return { count, wrong };
}

/** The engine, broken on purpose. Each entry is a mistake somebody could really make. */
export const BREAKS = [
  { name: "a part the rule never mentions counts as a yes", make: (K) => ({ ...K, RuleMeaning: class extends K.RuleMeaning { verdict(item) { const v = super.verdict(item); return v === UNSAID ? YES : v; } } }) },
  { name: "a value exactly at the limit is refused", make: (K) => ({ ...K, RuleMeaning: class extends K.RuleMeaning { verdict(item) { return this.ways.some((w) => Object.entries(w).some(([id, v]) => item[id] === v && v !== this.space.part(id).values[0])) ? NO : super.verdict(item); } } }) },
  { name: "a yes also covers harder cases", make: (K) => ({ ...K, AnswerMeaning: class extends K.AnswerMeaning { verdict(item) { const v = super.verdict(item); return v === UNTESTED && this.answers.some((a) => a.verdict === YES && this.space.easierOrSame(a.case, item)) ? YES : v; } } }) },
  { name: "yes to each part is taken as yes to all of them", make: (K) => ({ ...K, together: (space, me) => { const t = K.together(space, me); return t.status === "ask" ? { ...t, status: "fine" } : t; } }) },
  { name: "the refused set is not the smallest", make: (K) => ({ ...K, together: (space, me) => { const t = K.together(space, me); if (t.status !== "clash") return t; const limits = me.limits(); return { ...t, parts: space.parts.map((p) => p.id), case: space.fill(limits) }; } }) },
  { name: "a missing measurement is read as the easiest case", make: (K) => ({ ...K, readFacts: (space, raw) => { const r = K.readFacts(space, raw); for (const p of space.parts) r.facts[p.id] ??= p.values[0]; return r; } }) },
  { name: "two people: either one's yes is enough", make: (K) => { class A extends K.AnswerMeaning {} A.both = (a, b) => new K.AnswerMeaning(a.space, [...a.answers, ...b.answers]); return { ...K, AnswerMeaning: A }; } },
  { name: "unanswered cases are ignored", make: (K) => ({ ...K, judgeSurprise: (...args) => { const r = K.judgeSurprise(...args); return { ...r, kept: !r.wrong.length && !r.changed.length && !r.order }; } }) },
];

/** Test the engine, then test the tests. */
export function selfCheck(K, spaces, options = {}) {
  const started = performance.now();
  const real = runChecks(K, spaces, options);
  const breaks = BREAKS.map(({ name, make }) => { let seen; try { seen = runChecks(make(K), spaces, { ...options, rounds: Math.min(options.rounds || 60, 40) }).wrong.length > 0; } catch { seen = true; } return { name, noticed: seen }; });
  return { ...real, breaks, ms: Math.round(performance.now() - started) };
}
