import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import * as K from "../kit/meaning-kit.js";

const load = (w) => new K.Space(JSON.parse(readFileSync(new URL(`../spaces/${w}.json`, import.meta.url))));
const WORDS = ["accessible", "gluten-free", "vegetarian"];
const book = (space, id) => { const b = space.data.rulebooks.find((r) => r.id === id); return new K.RuleMeaning(space, b, b); };
// A small seeded generator, so every run tests the same cases.
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const randomRule = (space, rand, keep = 1) => ({ yes_when: [Object.fromEntries(space.parts.filter(() => rand() < keep).map((p) => [p.id, p.values[Math.floor(rand() * p.values.length)]]))] });

test("every space loads, and every rulebook accepts the easiest case", () => {
  for (const word of WORDS) {
    const space = load(word);
    assert.equal(space.word, word);
    assert.equal([...space.cases()].length, space.size);
    for (const b of space.data.rulebooks) {
      const m = new K.RuleMeaning(space, b);
      assert.equal(m.verdict(space.easiest()), K.YES, `${word} ${b.id}`);
      assert.match(b.source, /^https:/);
      for (const id of Object.keys(b.unsaid_note)) space.part(id);
      // A part with no limit needs a note that says so.
      for (const p of space.parts) if (m.limit(p.id) === null) assert.ok(b.unsaid_note[p.id], `${word} ${b.id} ${p.id} has no note`);
    }
  }
});

test("the published numbers give the verdicts the rulebooks give", () => {
  const s = load("accessible");
  const v = (id, c) => book(s, id).verdict(s.fill(c));
  assert.deepEqual(["us", "uk", "de", "in"].map((id) => v(id, { lip: 1.5 })), ["no", "yes", "yes", "unsaid"]);
  assert.deepEqual(["us", "uk", "de", "in"].map((id) => v(id, { lip: 2 })), ["no", "no", "yes", "unsaid"]);
  assert.deepEqual(["us", "uk", "de", "in"].map((id) => v(id, { door: 85 })), ["yes", "yes", "no", "no"]);
  assert.deepEqual(["us", "uk", "de", "in"].map((id) => v(id, { door: 80 })), ["no", "yes", "no", "no"]);
  assert.deepEqual(["us", "uk", "de", "in"].map((id) => v(id, { ramp: 8.3 })), ["yes", "yes", "no", "yes"]);
  assert.deepEqual(["us", "uk", "de", "in"].map((id) => v(id, { bed: 71 })), ["unsaid", "unsaid", "unsaid", "unsaid"]);
  const g = load("gluten-free");
  const w = (id, c) => book(g, id).verdict(g.fill(c));
  assert.deepEqual(["us", "eu", "au"].map((id) => w(id, { gluten: 15 })), ["yes", "yes", "no"]);
  assert.deepEqual(["us", "eu", "au"].map((id) => w(id, { oats: "pure" })), ["yes", "yes", "no"]);
  assert.deepEqual(["us", "eu", "au"].map((id) => w(id, { oats: "ordinary" })), ["yes", "no", "no"]);
  assert.deepEqual(["us", "eu", "au"].map((id) => w(id, { malt: "malt" })), ["no", "yes", "no"]);
  const e = load("vegetarian");
  assert.equal(book(e, "in").verdict(e.fill({ egg: "egg" })), K.NO);
  assert.equal(book(e, "uk").verdict(e.fill({ egg: "egg" })), K.YES);
});

test("harder never turns a no into a yes", () => {
  const rank = { no: 0, unsaid: 1, yes: 2 };
  const rand = rng(7);
  for (const word of WORDS) {
    const space = load(word);
    const all = [...space.cases()];
    for (let i = 0; i < 40; i += 1) {
      const m = new K.RuleMeaning(space, randomRule(space, rand, 0.7));
      for (let j = 0; j < 60; j += 1) {
        const a = all[Math.floor(rand() * all.length)];
        const b = Object.fromEntries(space.parts.map((p) => [p.id, space.hardness(p.id, a[p.id]) > space.hardness(p.id, all[0][p.id]) && rand() < 0.5 ? p.values[0] : a[p.id]]));
        assert.ok(space.easierOrSame(b, a));
        assert.ok(rank[m.verdict(b)] >= rank[m.verdict(a)]);
      }
    }
  }
});

test("keys go both ways", () => {
  for (const word of WORDS) { const s = load(word); for (const c of s.cases()) assert.deepEqual(s.fromKey(s.key(c)), c); }
  assert.throws(() => load("accessible").fromKey("door=3"));
  assert.throws(() => load("accessible").fromKey("window=3"));
});

test("answers spread by the order, and nothing else is assumed", () => {
  const s = load("accessible");
  const me = new K.AnswerMeaning(s);
  me.add({ lip: 2 }, K.NO);
  me.add({ door: 80 }, K.YES);
  assert.equal(me.verdict(s.fill({ lip: 5, bed: 71 })), K.NO);
  assert.equal(me.verdict(s.fill({ door: 90 })), K.YES);
  assert.equal(me.verdict(s.fill({ door: 75 })), K.UNTESTED);
  assert.equal(me.verdict(s.fill({ lip: 1 })), K.UNTESTED);
  // Yes to a door and yes to a bed is not yes to both at once.
  me.add({ bed: 58 }, K.YES);
  assert.equal(me.verdict(s.fill({ door: 80, bed: 58 })), K.UNTESTED);
});

test("a contradicting answer replaces the old one and is reported", () => {
  const s = load("accessible");
  const me = new K.AnswerMeaning(s, [{ case: { lip: 2 }, verdict: K.NO }]);
  const dropped = me.add({ lip: 3 }, K.YES);
  assert.equal(dropped.length, 1);
  assert.equal(me.verdict(s.fill({ lip: 2 })), K.YES);
  assert.equal(me.conflicts.length, 1);
});

test("measured facts between two levels are judged, and unmeasured ones are not guessed", () => {
  const s = load("accessible");
  const me = new K.AnswerMeaning(s, [{ case: { door: 80 }, verdict: K.YES }, { case: { door: 75 }, verdict: K.NO }]);
  assert.equal(me.verdict(s.fill({ door: 82 })), K.YES);
  assert.equal(me.verdict(s.fill({ door: 74 })), K.NO);
  assert.equal(me.verdict(s.fill({ door: 78 })), K.UNTESTED);
  assert.deepEqual(me.judge(s.fill({ bed: null })).missing, ["bed"]);
  assert.equal(me.verdict(s.fill({ bed: null })), K.UNTESTED);
  assert.equal(me.verdict(s.fill({ bed: null, door: 70 })), K.NO);
});

test("the mildest clash really is a clash, and none is milder", () => {
  const rand = rng(11);
  for (const word of WORDS) {
    const space = load(word);
    for (let i = 0; i < 12; i += 1) {
      const speaker = new K.RuleMeaning(space, randomRule(space, rand));
      const listener = new K.RuleMeaning(space, randomRule(space, rand));
      const r = K.compare(space, listener, speaker);
      assert.equal(r.cases, space.size);
      assert.equal(r.agree + r.untested + r.other + r.clash + r.missed + r.gap, r.cases);
      const clashes = [...space.cases()].filter((c) => listener.verdict(c) === K.NO && speaker.verdict(c) === K.YES);
      assert.equal(r.clash, clashes.length);
      if (!clashes.length) { assert.equal(r.mildestClash, null); continue; }
      assert.ok(clashes.some((c) => space.key(c) === space.key(r.mildestClash)));
      // No clash is easier in every part: the witness is minimal.
      assert.ok(!clashes.some((c) => space.key(c) !== space.key(r.mildestClash) && space.easierOrSame(c, r.mildestClash)));
    }
  }
});

test("questions always end, and end with every clash found", () => {
  const rand = rng(3);
  const summary = {};
  for (const word of WORDS) {
    const space = load(word);
    const speakers = space.data.rulebooks.map((b) => new K.RuleMeaning(space, b));
    speakers.push(new K.RuleMeaning(space, randomRule(space, rng(5), 1)));
    const counts = [];
    for (let i = 0; i < (process.env.QUICK ? 40 : 400); i += 1) {
      const truth = new K.RuleMeaning(space, randomRule(space, rand));
      const me = new K.AnswerMeaning(space);
      let asked = 0;
      for (;;) {
        if (K.settled(space, me, speakers)) break;
        const q = K.nextQuestion(space, me, speakers);
        assert.ok(q, "no question left while a clash is still open");
        me.add(q.case, truth.verdict(q.case));
        asked += 1;
        assert.ok(asked <= space.simpleCases().length);
      }
      assert.equal(me.conflicts.length, 0);
      for (const s of speakers) {
        const real = K.clashes(space, truth, s).clashParts.map((c) => c.part).sort();
        const found = K.clashes(space, me, s).clashParts.map((c) => c.part).sort();
        assert.deepEqual(found, real);
      }
      counts.push(asked);
    }
    counts.sort((a, b) => a - b);
    summary[word] = { median: counts[counts.length >> 1], most: counts.at(-1), oneByOne: space.simpleCases().length };
  }
  console.log("questions needed:", JSON.stringify(summary));
});

test("splits name the first case on which two rulebooks part", () => {
  const s = load("accessible");
  const found = Object.fromEntries(K.splits(s, book(s, "us"), book(s, "de")).map((x) => [x.part, x]));
  assert.equal(found.door.key, "door=85");
  assert.equal(found.lip.key, "lip=1.5");
  assert.equal(found.ramp.key, "ramp=8.3");
  assert.ok(found.door.hard && !found.shower.hard);
});

test("the Wilson bound matches the paper's rule", () => {
  // With no conflict the bound is z^2 / (k + z^2).
  const z2 = 1.6448536269514722 ** 2;
  for (const k of [1, 8, 52, 400]) assert.ok(Math.abs(K.wilsonUpper(0, k) - z2 / (k + z2)) < 1e-12);
  assert.equal(K.answersToCertify(0.05), 52);
  assert.equal(K.wilsonUpper(0, 0), 1);
  assert.ok(K.wilsonUpper(3, 50) > 0.06);
});

test("an audit catches code that does not do what the rule says", () => {
  const s = load("accessible");
  const rule = new K.RuleMeaning(s, { yes_when: [{ door: 80 }] });
  const answers = s.simpleCases().map((c) => ({ key: s.key(c), verdict: rule.verdict(c) }));
  assert.equal(K.auditAnswers(s, rule, answers).wrong.length, 0);
  const lax = answers.map((a) => (a.key === "door=75" ? { ...a, verdict: "yes" } : a));
  assert.deepEqual(K.auditAnswers(s, rule, lax).wrong.map((w) => w.key), ["door=75"]);
});

test("a fingerprint ignores key order and notices a changed number", async () => {
  const a = await K.fingerprint({ yes_when: [{ lip: 1, door: 80 }] });
  assert.equal(a, await K.fingerprint({ yes_when: [{ door: 80, lip: 1 }] }));
  assert.notEqual(a, await K.fingerprint({ yes_when: [{ door: 75, lip: 1 }] }));
});

test("probes cover every part and stay within the limit", () => {
  for (const word of WORDS) {
    const s = load(word);
    const p = K.probes(s, s.data.rulebooks.map((b) => new K.RuleMeaning(s, b)), 8);
    assert.ok(p.length <= 8);
    assert.equal(new Set(p.map((c) => s.key(c))).size, p.length);
    assert.equal(new Set(p.flatMap((c) => s.harderParts(c))).size, s.parts.length);
  }
});

test("the build command passes honest code and stops a broken promise", () => {
  const run = (word, site) => spawnSync(process.execPath, ["kit/meaning-audit.mjs", `spaces/${word}.json`, `partners/${site}/meanings.json`, `partners/${site}/js/house-rules.js`, "--seed", "7"], { cwd: new URL("..", import.meta.url), encoding: "utf8" });
  assert.equal(run("accessible", "larkhill-house").status, 0);
  assert.equal(run("vegetarian", "cafe-sorrel").status, 0);
  const broken = run("gluten-free", "cafe-sorrel");
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /barley malt in the recipe: you promise no, your code says yes/);
  assert.equal(run("vegetarian", "larkhill-house").status, 2);
});
