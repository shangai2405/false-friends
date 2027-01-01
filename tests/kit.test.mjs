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

// These came out of a mutation run: small bugs were planted in the engine, and these are
// the kinds that no test noticed.

test("a rule with two ways to pass gives the hardest value of either", () => {
  const s = load("accessible");
  const both = [{ door: 80, lip: 1 }, { door: 70, ramp: 5 }, { bed: 58 }];
  for (const ways of [both, [...both].reverse()]) {
    const m = new K.RuleMeaning(s, { yes_when: ways });
    assert.deepEqual(["door", "lip", "ramp", "bed", "shower"].map((id) => m.limit(id)), [70, 1, 5, 58, null]);
    assert.equal(m.verdict(s.fill({ door: 70 })), K.YES);
    assert.equal(m.verdict(s.fill({ door: 70, lip: 1 })), K.UNSAID);
    assert.deepEqual(m.judge(s.fill({ door: 65, bed: 64 })).verdict, K.NO);
  }
  assert.equal(new K.RuleMeaning(s, { yes_when: { door: 80 } }).limit("door"), 80);
  assert.doesNotThrow(() => new K.RuleMeaning(s, { yes_when: Array(50).fill({ lip: 1 }) }));
  for (const bad of [{ yes_when: [] }, { yes_when: [{ lip: 1 }, null] }, { yes_when: ["lip"] }, { yes_when: [7] }, {}, null]) assert.throws(() => new K.RuleMeaning(s, bad), /needs yes_when/);
});

test("never mentioned stays with its one case, and a no replaces an easier-minded yes", () => {
  const s = load("accessible");
  const me = new K.AnswerMeaning(s, [{ case: { bed: 64 }, verdict: K.UNSAID }]);
  assert.equal(me.verdict(s.fill({ bed: 64 })), K.UNSAID);
  for (const other of [{ bed: 58 }, { bed: 71 }, { door: 80 }]) assert.equal(me.verdict(s.fill(other)), K.UNTESTED);
  assert.deepEqual(me.add({ bed: 71 }, K.YES), []);
  assert.equal(me.add({ bed: 58 }, K.UNSAID).length, 0);
  assert.equal(me.verdict(s.fill({ bed: 71 })), K.YES);
  // "No" to something easier than an earlier "yes": the newer answer wins, and the old one is named.
  const dropped = me.add({ bed: 58 }, K.NO);
  assert.deepEqual(dropped.map((d) => d.key), ["bed=71"]);
  assert.equal(me.verdict(s.fill({ bed: 71 })), K.NO);
  assert.equal(me.add({ bed: 58 }, K.YES).length, 0);
  assert.equal(me.answers.filter((a) => a.key === "bed=58").length, 1);
  assert.throws(() => me.add({ bed: 58 }, "perhaps"), /yes, no or unsaid/);
  assert.deepEqual(me.add({}, K.YES), []);
  assert.throws(() => me.add({}, K.NO), /easiest case/);
});

test("a rule written from refused combinations lists the accepted ones, without repeats", () => {
  const s = load("accessible");
  const me = new K.AnswerMeaning(s, [{ case: { ramp: 5 }, verdict: K.YES }, { case: { ramp: 8.3 }, verdict: K.YES }, { case: { bed: 58 }, verdict: K.YES }, { case: { ramp: 8.3, bed: 58 }, verdict: K.NO }, { case: { ramp: 5, bed: 58 }, verdict: K.YES }]);
  const rule = me.toRule();
  assert.deepEqual(rule.yes_when.map((w) => JSON.stringify(w)).sort(), ['{"ramp":5,"bed":58}', '{"ramp":8.3,"bed":48}']);
  const none = new K.AnswerMeaning(s, [{ case: { lip: 1, bed: 53 }, verdict: K.NO }]);
  assert.deepEqual(none.toRule(), { yes_when: [{ lip: 0, bed: 48 }] });
  const t = K.together(s, new K.AnswerMeaning(s, [{ case: { ramp: 5 }, verdict: K.YES }, { case: { bed: 58 }, verdict: K.YES }, { case: { lip: 1 }, verdict: K.YES }]));
  assert.equal(t.all, true);
  assert.equal(K.together(s, new K.AnswerMeaning(s, [{ case: { ramp: 5 }, verdict: K.YES }, { case: { bed: 58 }, verdict: K.YES }, { case: { lip: 1 }, verdict: K.YES }, { case: { ramp: 5, bed: 58, lip: 1 }, verdict: K.NO }])).all, false);
});

test("facts that cannot be right are named, short, and facts never asked for are not", () => {
  const s = load("accessible");
  const r = K.readFacts(s, { lip: -1, door: "x".repeat(99), bed: null, shower: undefined, ramp: "5" });
  assert.deepEqual(r.facts, { lip: null, door: null, ramp: 5, bed: null, shower: null });
  assert.deepEqual(r.doubts.map((d) => [d.part, d.value.length]), [["lip", 2], ["door", 40]]);
  assert.deepEqual(K.readFacts(s, "door").doubts, []);
});

test("on the line: only values that pass, by less than the tape can tell", () => {
  const s = load("accessible");
  const t = (part, value, limit) => K.onTheLine(s, part, value, limit);
  assert.deepEqual([t("door", 80, 80), t("door", 80.9, 80), t("door", 81, 80), t("door", 79.5, 80), t("door", 90, 80)], [true, true, false, false, false]);
  assert.deepEqual([t("bed", 58, 58), t("bed", 57, 58), t("lip", 0, 0), t("lip", 1, 1), t("door", null, 80), t("door", 80, null), t("shower", "2cm", "2cm")], [true, false, false, true, false, false, false]);
});

test("a surprise check draws whole rooms, real in-between values, and hides the repeats", () => {
  const s = load("accessible"); const asked = s.simpleCases().map((c) => s.key(c));
  let between = 0; let numbers = 0; let last = 0; const places = [];
  for (let run = 0; run < 40; run += 1) {
    const cases = K.surpriseCases(s, { asked, random: rng(run + 1) });
    const fresh = cases.filter((c) => c.of === null); const again = cases.filter((c) => c.of !== null);
    assert.equal(fresh.length, 45); assert.equal(again.length, 15); assert.equal(new Set(cases.map((c) => c.key)).size, 60);
    for (const c of fresh) for (const p of s.parts) {
      assert.ok(s.sane(p.id, c.case[p.id]));
      if (!p.numeric) continue;
      const v = c.case[p.id]; numbers += 1; const ends = [p.values[0], p.values.at(-1)];
      assert.ok(v >= Math.min(...ends) && v <= Math.max(...ends));
      if (!p.values.includes(v)) between += 1;
    }
    for (const c of again) { assert.ok(asked.includes(c.of) && !asked.includes(c.key)); assert.deepEqual(s.fromKey(c.key), s.fromKey(c.of)); assert.equal(c.key.split("&").length, 5); }
    places.push(cases.findIndex((c) => c.of !== null)); if (cases.at(-1).of !== null) last += 1;
  }
  assert.ok(between / numbers > 0.25 && between / numbers < 0.55, `${between / numbers}`);
  assert.ok(new Set(places).size > 5 && last > 0 && last < 40, "the repeats stand at a fixed place");
  assert.ok(K.surpriseCases(s, { between: false, random: rng(9) }).every((c) => s.parts.every((p) => p.values.includes(c.case[p.id]))));
  const luck = Array.from({ length: 500 }, K.chance);
  assert.ok(luck.every((x) => x >= 0 && x < 1) && new Set(luck).size > 490 && Math.abs(luck.reduce((a, b) => a + b) / 500 - 0.5) < 0.1);
});

test("a surprise result counts right and shows the simplest example first", () => {
  const s = load("accessible"); const rule = new K.RuleMeaning(s, { yes_when: [{ door: 80, lip: 2, ramp: 8.3, bed: 64, shower: "bath" }] });
  const make = (key, of = null) => ({ key, case: s.fromKey(key), of });
  const cases = ["lip=5&door=70", "door=65", "door=70", "lip=1"].map((k) => make(k)).concat(make("shower=level&bed=58&ramp=0&door=100&lip=0", "bed=58"));
  const r = K.judgeSurprise(s, rule, cases, cases.map((c) => ({ key: c.key, verdict: K.YES })), [{ key: "bed=58", verdict: K.YES }]);
  assert.deepEqual([r.fresh, r.echoes, r.kept], [4, 1, false]);
  assert.deepEqual(r.wrong.map((w) => w.key), ["door=70", "door=65", "lip=5&door=70"]);
  assert.equal(r.bound, K.wilsonUpper(3, 4));
  const o = K.judgeSurprise(s, null, ["lip=5&door=70", "lip=3", "lip=2", "door=90&lip=1"].map((k) => make(k)), [{ key: "lip=5&door=70", verdict: K.YES }, { key: "lip=3", verdict: K.YES }, { key: "lip=2", verdict: K.NO }, { key: "door=90&lip=1", verdict: K.NO }]);
  assert.deepEqual([s.key(o.order.hard), s.key(o.order.easy)], ["lip=3", "lip=2"]);
  const empty = K.judgeSurprise(s, rule, [], [], []); assert.equal(empty.kept, false);
  const missing = K.judgeSurprise(s, rule, cases, cases.slice(0, 4).map((c) => ({ key: c.key, verdict: rule.verdict(c.case) })), []); assert.deepEqual([missing.echoes, missing.unanswered.length], [0, 1]);
  assert.equal(K.auditAnswers(s, rule, [], []).kept, false);
  assert.deepEqual(K.auditAnswers(s, rule, [null, { key: "lip=1", verdict: "yes" }, { key: "lip=1", verdict: "yes" }, { key: "x", verdict: "yes" }], ["lip=1"]), { checked: 1, asked: 1, wrong: [], unanswered: [], twice: [], kept: true });
});

test("two answers to one case, limits between levels, and limits never refused together", () => {
  const s = load("accessible"); const rule = new K.RuleMeaning(s, { yes_when: [{ door: 80 }] });
  const twice = K.auditAnswers(s, rule, [{ key: "door=75", verdict: "yes" }, { key: "door=75", verdict: "no" }], ["door=75"]);
  assert.deepEqual([twice.twice, twice.kept], [["door=75"], false]);
  const again = K.auditAnswers(s, rule, [{ key: "door=75", verdict: "no" }, { key: "door=75", verdict: "yes" }], ["door=75"]);
  assert.deepEqual([again.wrong.length, again.twice, again.kept], [0, ["door=75"], false]);
  const me = new K.AnswerMeaning(s, [{ case: { door: 83 }, verdict: K.YES }, { case: { door: 78 }, verdict: K.NO }, { case: { bed: 58 }, verdict: K.YES }]);
  assert.deepEqual(me.bounds("door"), { lastYes: 83, firstNo: 78, asked: true });
  assert.deepEqual(me.toRule(), { yes_when: [{ door: 83, bed: 58 }] });
});
