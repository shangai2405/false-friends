// Every test here began as a way to make the page say something untrue. Most of them
// worked once. They stay, so that none of them works again.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Board } from "../js/board.js";
import * as K from "../kit/meaning-kit.js";
import { runChecks, selfCheck, seeded, reference } from "../js/self-check.js";

const json = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), "utf8"));
const QUICK = Boolean(process.env.QUICK); // fewer random rounds, for the mutation run
const WORDS = ["accessible", "gluten-free", "vegetarian"];
const DATA = await Promise.all(WORDS.map((w) => json(`../spaces/${w}.json`)));
const SPACES = Object.fromEntries(DATA.map((d) => [d.word, new K.Space(d)]));
const HOTEL = { id: "h", name: "Hotel", words: ["accessible"], page: "https://h.example/", network: "https://h.example/h" };
const CAFE = { id: "c", name: "Cafe", words: ["gluten-free", "vegetarian"], page: "https://c.example/", network: "https://c.example/c" };
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const RULE = { yes_when: [{ lip: 2, door: 80, ramp: 8.3 }] };
const ROOM = { lip: 0, door: 95, ramp: 5, bed: 50, shower: "level" };

/** A board with one other site on the line. `site` overrides what that site answers. */
async function board(site = {}, store = memory()) {
  const sent = [];
  const ruleFor = (word) => site.rule ?? (word === "accessible" ? RULE : { yes_when: [{}] });
  const honest = (word, cases) => ({ answers: cases.map((key) => ({ key, verdict: new K.RuleMeaning(SPACES[word], ruleFor(word)).verdict(SPACES[word].fromKey(key)) })) });
  const link = {
    read: async (calls) => calls.map(({ name, args }) => {
      sent.push({ name, args });
      if (name === "get_meaning") return site.meaning ? site.meaning(args.word) : { space: SPACES[args.word].id, says: "We do our best.", ...ruleFor(args.word) };
      if (name === "judge_cases") return site.judge ? site.judge(args.cases, honest(args.word, args.cases)) : honest(args.word, args.cases);
      return site.offers === undefined ? { offers: [{ id: "x", name: "Room X", called: true, facts: ROOM }] } : site.offers;
    }),
    change: async (call) => { sent.push(call); return site.change(call); },
  };
  const b = new Board({ partners: [HOTEL, CAFE], store, askConsent: async () => true, link: () => link, random: seeded(7), today: () => "2027-01-02" });
  await b.load((w) => json(`../spaces/${w}.json`));
  return Object.assign(b, { sent });
}
const limits = (b, set = { lip: "1", door: "80", ramp: "8.3", bed: "58", shower: "2cm" }) => { for (const [part, upto] of Object.entries(set)) assert.equal(b.setLimit(part, upto).ok, true); return b; };
const room = (b) => b.partnerView(HOTEL).offers[0];

test("a site that leaves cases out is not confirmed", async () => {
  for (const judge of [() => ({ answers: [] }), () => ({}), () => null, (cases, r) => ({ answers: r.answers.slice(3) }), (cases) => ({ answers: cases.map(() => ({ key: "lip=1", verdict: "yes" })) }), (cases, r) => ({ answers: r.answers.map((a) => ({ ...a, verdict: "certainly" })) })]) {
    const r = await (await board({ judge })).askPartner("h");
    assert.equal(r.code_matches_rule, false);
    assert.ok(r.cases_left_unanswered > 0);
  }
});

test("a site that answers one case twice, both ways, is not confirmed", async () => {
  const r = await (await board({ judge: (c, r) => ({ answers: [...r.answers, { key: "door=75", verdict: "yes" }] }) })).askPartner("h");
  assert.equal(r.code_matches_rule, false);
});

test("a fact that is left out, or cannot be right, is never a yes", async () => {
  for (const [facts, where] of [[{ lip: 0, door: 95 }, "bed"], [{ ...ROOM, bed: undefined }, "bed"], [{ ...ROOM, lip: 0.05 }, "lip"], [{ ...ROOM, lip: -4 }, "lip"], [{ ...ROOM, door: 0.95 }, "door"], [{ ...ROOM, door: 37 }, "door"], [{ ...ROOM, bed: Infinity }, "bed"], [{ ...ROOM, shower: "wet" }, "shower"], [{ ...ROOM, bed: { cm: 50 } }, "bed"], [{ ...ROOM, bed: true }, "bed"], ["nothing", "bed"], [null, "bed"]]) {
    const b = limits(await board({ offers: { offers: [{ id: "x", name: "X", called: true, facts }] } }));
    await b.askPartner("h");
    assert.equal(room(b).verdict, "ask", JSON.stringify(facts));
    assert.ok(room(b).not_measured.includes(b.space.part(where).label));
  }
});

test("a number written as text is still a number, and an unknown part is ignored", async () => {
  const b = limits(await board({ offers: { offers: [{ id: "x", name: "X", called: true, facts: { ...ROOM, door: "82", window: 3 } }] } }));
  await b.askPartner("h");
  assert.equal(room(b).verdict, "fits");
  assert.equal(room(b).facts[1].value, "82 cm");
});

test("strange offers never break the page", async () => {
  for (const offers of [null, {}, { offers: "many" }, { offers: [null, 3, {}, { id: "" }] }, { offers: Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, name: "n".repeat(9999), facts: {} })) }]) {
    const b = await board({ offers });
    const r = await b.askPartner("h");
    assert.equal(r.ok, true);
    assert.ok(r.offers.length <= 40 && r.offers.every((o) => o.name.length <= 80));
  }
});

test("a rule that cannot be read is refused, not guessed", async () => {
  for (const yes_when of [undefined, [], [null], "always", [{ lip: "high" }], [{ window: 3 }], [{ lip: 0.02 }], Array(51).fill({ lip: 1 })]) {
    const b = await board({ meaning: () => ({ space: "accessible@1", says: "x", yes_when }) });
    await assert.rejects(b.askPartner("h"), Error, JSON.stringify(yes_when));
    assert.equal(b.partnerView(HOTEL).asked, false);
  }
  await assert.rejects((await board({ meaning: () => ({ space: "accessible@9", ...RULE }) })).askPartner("h"), /uses the space/);
});

test("the rule is shown in our words, whatever the site says about itself", async () => {
  const b = await board({ meaning: () => ({ space: "accessible@1", says: "No step at all, anywhere.", yes_when: [{ lip: 12 }] }) });
  const r = await b.askPartner("h");
  assert.match(r.its_rule_in_numbers, /12 cm at most/);
  assert.equal(r.promises_nothing_about.length, 4);
});

test("a label that the site's own rule refuses is named", async () => {
  const b = await board({ offers: { offers: [{ id: "a", name: "A", called: true, facts: { ...ROOM, lip: 5 } }, { id: "b", name: "B", called: true, facts: ROOM }] } });
  const r = await b.askPartner("h");
  assert.deepEqual(r.offers.map((o) => o.label_breaks_their_rule), [true, false]);
});

test("a broken link opens the page and changes nothing", async () => {
  const b = limits(await board());
  const before = JSON.stringify(b.me.answers);
  for (const hash of ["#%E0%A4%A", "#%", "#accessible:door=3!y", "#accessible:door=80", "#accessible:door=80!maybe", "#accessible:door=80&door=75!y", "#__proto__:x", "#accessible:easiest!n", "#accessible:!y", `#accessible:${"a".repeat(1e5)}`]) assert.equal(b.openHash(hash), false, hash.slice(0, 30));
  assert.equal(JSON.stringify(b.me.answers), before);
});

test("somebody else's link never overwrites my answers", async () => {
  const store = memory();
  const b = await board({}, store);
  b.setLimit("door", "90");
  const mine = store.getItem("ff:accessible");
  assert.equal(b.openHash("#accessible:door=75!y;bed=53!n"), true);
  assert.equal(store.getItem("ff:accessible"), mine);
  b.takeLink("keep");
  assert.equal(store.getItem("ff:accessible"), mine);
  b.openHash("#accessible:door=75!y;bed=53!n");
  b.takeLink("combine");
  assert.equal(b.me.bounds("door").lastYes, 90);
  assert.equal(b.me.verdict(b.space.fill({ bed: 53 })), "no");
  b.putBack();
  assert.equal(store.getItem("ff:accessible"), mine);
  assert.equal(b.takeLink("use").ok, false);
});

test("an answer about a real 76 cm door counts, in both directions", async () => {
  for (const [verdict, want] of [["yes", "fits"], ["no", "no"]]) {
    const b = limits(await board({ offers: { offers: [{ id: "x", name: "X", called: true, facts: { ...ROOM, door: 76 } }] }, rule: { yes_when: [{ door: 70 }] } }));
    await b.askPartner("h");
    assert.equal(room(b).verdict, "unknown");
    assert.equal(b.answer("door=76", verdict).ok, true);
    assert.equal(room(b).verdict, want);
    assert.equal(b.me.limits().door, verdict === "yes" ? 76 : 80);
  }
});

test("two tabs keep each other's answers", async () => {
  const store = memory();
  const one = await board({}, store); const two = await board({}, store);
  one.setLimit("door", "80"); two.reload("accessible");
  two.setLimit("lip", "1"); one.reload("accessible");
  assert.deepEqual(one.me.limits(), { lip: 1, door: 80 });
  assert.deepEqual(two.me.limits(), one.me.limits());
});

test("one bad saved entry does not lose the others", async () => {
  const store = memory();
  store.setItem("ff:accessible", JSON.stringify([["lip=1", "yes"], null, ["window=1", "no"], ["door=80", "perhaps"], ["door=80", "yes"]]));
  assert.deepEqual((await board({}, store)).me.limits(), { lip: 1, door: 80 });
  store.setItem("ff:accessible", "{{{"); assert.deepEqual((await board({}, store)).me.limits(), {});
});

test("a word opened while a site is answering does not mix the two", async () => {
  const b = await board(); let go;
  b.askConsent = () => new Promise((resolve) => { go = () => resolve(true); });
  const asked = b.askPartner("h");
  b.openWord("vegetarian"); go();
  const r = await asked;
  assert.equal(r.word, "accessible");
  assert.equal(r.offers.length, 1);
  assert.equal(b.partnerView(HOTEL, "accessible").asked, true);
  assert.equal(b.voices.some((v) => v.id === "h"), false);
});

test("limits that are fine alone and refused together are found, and change the verdict", async () => {
  const b = limits(await board({ offers: { offers: [{ id: "x", name: "X", called: true, facts: { ...ROOM, ramp: 8.3, bed: 58 } }, { id: "y", name: "Y", called: true, facts: { ...ROOM, ramp: 0, bed: 58 } }] } }));
  await b.askPartner("h");
  assert.equal(room(b).verdict, "fits");
  assert.equal(room(b).all_at_once, "not asked");
  const real = (c) => !(c.ramp >= 8.3 && c.bed >= 58);
  let asked = 0;
  for (let t = b.together(); t.status === "ask"; t = b.together()) { b.answer(t.key, real(t.case) ? "yes" : "no"); asked += 1; assert.ok(asked < 12); }
  assert.deepEqual(b.together().parts, ["ramp", "bed"]);
  const [x, y] = b.partnerView(HOTEL).offers;
  assert.equal(x.verdict, "no"); assert.equal(x.fails_together.length, 2);
  assert.equal(y.verdict, "fits");
  assert.match(b.checkHold("h", "x").reason, /together/);
  assert.match(b.note(), /Not all of these at once/);
  const doc = b.myDocument().words.accessible;
  assert.equal(doc.all_at_once, "no");
  assert.notEqual(new K.RuleMeaning(b.space, doc).verdict(b.space.fill({ ramp: 8.3, bed: 58 })), "yes");
});

test("the combined questions always end, soon, with a smallest refused set", () => {
  const rand = seeded(5); const counts = { fine: [], clash: [] };
  for (let i = 0; i < (QUICK ? 300 : 3000); i += 1) {
    const data = DATA[i % 3]; const space = SPACES[data.word];
    const way = Object.fromEntries(data.parts.map((p) => [p.id, p.levels[1 + Math.floor(rand() * (p.levels.length - 1))].v]));
    const size = Math.floor(rand() * 4); const bad = [...data.parts].sort(() => rand() - 0.5).slice(0, size).map((p) => p.id);
    const no = (c) => size >= 2 && bad.every((id) => space.hardness(id, c[id]) >= space.hardness(id, way[id]));
    const me = new K.AnswerMeaning(space, data.parts.map((p) => ({ case: { [p.id]: way[p.id] }, verdict: "yes" })));
    let t = K.together(space, me); let asked = 0;
    while (t.status === "ask") { me.add(t.case, no(t.case) ? "no" : "yes"); asked += 1; t = K.together(space, me); assert.ok(asked <= 2 ** data.parts.length); }
    assert.equal(t.status, size >= 2 ? "clash" : "fine");
    if (size >= 2) assert.deepEqual([...t.parts].sort(), [...bad].sort());
    if (data.parts.length === 5) counts[t.status].push(asked);
  }
  const mid = (l) => l.sort((a, b) => a - b)[Math.floor(l.length / 2)];
  console.log("combined questions, 5 limits:", JSON.stringify({ fine: Math.max(...counts.fine), clashMedian: mid(counts.clash), clashMost: Math.max(...counts.clash), everyCombination: 2 ** 5 - 5 - 1 }));
});

test("a value inside the tape's error is on the line, and a clear one is not", async () => {
  const b = limits(await board({ offers: { offers: [{ id: "x", name: "X", called: true, facts: { ...ROOM, door: 80.5, bed: 56 } }] } }));
  await b.askPartner("h");
  assert.equal(room(b).verdict, "fits");
  assert.equal(room(b).on_the_line.length, 1);
  assert.match(room(b).on_the_line[0], /80.5 cm and your limit is 80 cm/);
});

const agree = async (call) => ({ ok: true, reference: "HO-1", to_measure: [], terms_sha256: await K.fingerprint({ offer: call.args.offer, word: call.args.word, yes_when: [Object.fromEntries(call.args.terms.map(({ part, upto }) => [part, SPACES[call.args.word].parse(part, upto)]))] }) });
test("a hold is checked against what was sent, kept, and compared later", async () => {
  const store = memory(); const site = { change: agree };
  const b = limits(await board(site, store));
  await b.askPartner("h");
  assert.equal((await b.hold("h", "x")).same_terms_as_sent, true);
  assert.equal(b.heldView("h").needs_attention, false);
  // The visitor changes: the hold says so.
  b.setLimit("ramp", "0");
  assert.equal(b.heldView("h").still, "no"); assert.equal(b.heldView("h").you_changed.length, 1);
  b.setLimit("ramp", "8.3");
  // Next week, in a new visit, the site has another bed in the room and a laxer rule.
  const later = limits(await board({ ...site, rule: { yes_when: [{ lip: 12 }] }, offers: { offers: [{ id: "x", name: "Room X", called: true, facts: { ...ROOM, bed: 64 } }] } }, store));
  assert.equal(later.heldView("h").asked_again, false);
  await later.askPartner("h");
  const view = later.heldView("h");
  assert.deepEqual([view.still, view.their_rule_moved, view.they_changed.length], ["no", true, 1]);
  const gone = limits(await board({ ...site, offers: { offers: [] } }, store)); await gone.askPartner("h");
  assert.equal(gone.heldView("h").still, "gone");
  gone.dropHold("h"); assert.equal(gone.heldView("h"), null);
  assert.equal((await board({}, store)).heldView("h"), null);
});

test("a site that confirms other terms than the ones sent is reported", async () => {
  const b = limits(await board({ change: async (c) => ({ ...(await agree(c)), terms_sha256: "0".repeat(64) }) }));
  await b.askPartner("h");
  const r = await b.hold("h", "x");
  assert.equal(r.same_terms_as_sent, false); assert.match(r.warning, /other terms/);
  assert.equal(b.heldView("h").needs_attention, true);
});

test("a hold belongs to its word", async () => {
  const b = await board({ change: agree, offers: { offers: [{ id: "x", name: "Soup", called: true, facts: {} }] } });
  b.openWord("gluten-free"); b.setLimit("malt", "none"); b.setLimit("oats", "pure");
  await b.askPartner("c"); await b.hold("c", "x");
  assert.ok(b.heldView("c", "gluten-free")); assert.equal(b.heldView("c", "vegetarian"), null);
});

test("the surprise check is asked for, unguessable, and carries no answers", async () => {
  const a = limits(await board()); await a.askPartner("h"); await a.surprisePartner("h");
  const first = a.sent.at(-1).args.cases; await a.surprisePartner("h");
  assert.notDeepEqual(a.sent.at(-1).args.cases, first);
  assert.ok(first.length <= 60 && new Set(first).size === first.length);
  const b = await board(); await b.askPartner("h"); await b.surprisePartner("h");
  assert.deepEqual(b.sent.at(-1).args.cases, first, "what is sent must not depend on the answers");
  b.askConsent = async () => false; const n = b.sent.length;
  assert.match((await b.surprisePartner("h")).reason, /did not agree/); assert.equal(b.sent.length, n);
  assert.match((await (await board()).surprisePartner("h")).reason, /first/);
});

test("honest code passes, and each way to cheat is named", async () => {
  const rule = { yes_when: [{ lip: 2, door: 80, ramp: 8.3, bed: 58, shower: "2cm" }] };
  let seen = 0;
  const cheats = {
    none: (c, r) => r,
    wrong: (c, r) => ({ answers: r.answers.map((a) => (/door=\d+\.\d/.test(a.key) ? { ...a, verdict: "yes" } : a)) }),
    order: (c, r) => ({ answers: r.answers.map((a) => (/door=(65|70)/.test(a.key) && a.key.includes("&") ? { ...a, verdict: "yes" } : a)) }),
    changed: (c, r) => ({ answers: r.answers.map((a) => (/^shower=/.test(a.key) ? { ...a, verdict: a.verdict === "yes" ? "no" : "yes" } : a)) }),
    unanswered: (c, r) => ({ answers: r.answers.slice(0, 50) }),
  };
  for (const [name, cheat] of Object.entries(cheats)) {
    let calls = 0;
    const b = await board({ rule, judge: (c, r) => { calls += 1; return calls === 1 ? r : cheat(c, r); } });
    assert.equal((await b.askPartner("h")).code_matches_rule, true, "the fixed test does not see it");
    const r = await b.surprisePartner("h"); const s = b.partnerState.h.words.accessible.surprise;
    assert.equal(r.kept_its_rule, name === "none", name);
    if (name !== "none") { const hit = s[name]; assert.ok(Array.isArray(hit) ? hit.length : hit, name); seen += 1; }
  }
  assert.equal(seen, 4);
});

test("a site with no published rule can still be caught contradicting itself", () => {
  const space = SPACES.accessible; const cases = [{ key: "door=75", case: space.fromKey("door=75"), of: null }, { key: "door=80", case: space.fromKey("door=80"), of: null }];
  const r = K.judgeSurprise(space, null, cases, [{ key: "door=75", verdict: "yes" }, { key: "door=80", verdict: "no" }]);
  assert.equal(r.wrong.length, 0); assert.equal(r.kept, false); assert.equal(space.key(r.order.hard), "door=75");
});

test("the engine agrees with the reference, and the checks can fail", () => {
  let count = 0;
  for (let seed = 1; seed <= (QUICK ? 3 : 25); seed += 1) { const r = runChecks(K, DATA, { rounds: 40, seed }); assert.deepEqual(r.wrong, []); count += r.count; }
  const r = selfCheck(K, DATA, { rounds: 40, seed: 3 });
  assert.deepEqual(r.breaks.filter((b) => !b.noticed), []);
  console.log(`reference checks: ${count}, deliberate breaks noticed: ${r.breaks.length} of ${r.breaks.length}`);
});

// A visitor who clicks at random for a long time, with a model that knows what must hold.
test("no order of clicks breaks the board", async () => {
  let steps = 0;
  for (let seed = 1; seed <= (QUICK ? 1 : 12); seed += 1) {
    const rand = seeded(seed * 101); const pick = (l) => l[Math.floor(rand() * l.length)];
    const store = memory(); let b = await board({ change: agree, judge: (c, r) => (rand() < 0.2 ? { answers: r.answers.slice(1) } : r) }, store);
    const key = () => { const s = b.space; const c = {}; for (let n = 1 + Math.floor(rand() * 3); n; n -= 1) { const p = pick(s.parts); c[p.id] = pick(p.values); } return s.key(s.fill(c)); };
    const acts = {
      word: () => b.openWord(pick(WORDS)), answer: () => b.answer(key(), pick(["yes", "no"])), question: () => { const q = b.question() || b.extraQuestion(); return q && b.answer(q.key, pick(["yes", "no"])); },
      skip: () => { const q = b.question() || b.extraQuestion(); return q && b.skip(q.key); }, limit: () => { const p = pick(b.space.parts); return b.setLimit(p.id, String(pick(p.values))); }, undo: () => b.undo(), forget: () => rand() < 0.2 && b.forget(),
      link: () => b.openHash(`#${b.word}:${key()}!${pick(["y", "n"])}`), take: () => b.takeLink(pick(["combine", "use", "keep"])), back: () => b.putBack(), share: () => assert.notEqual(b.me.answers.length && b.openHash(b.shareHash()), false),
      ask: () => b.askPartner(b.word === "accessible" ? "h" : "c"), surprise: () => b.surprisePartner(b.word === "accessible" ? "h" : "c"), hold: () => b.hold(b.word === "accessible" ? "h" : "c", "x"), reload: () => b.reload(pick(WORDS)),
    };
    for (let i = 0; i < 260; i += 1) {
      const name = pick(Object.keys(acts)); await acts[name](); steps += 1;
      // What must hold after every step.
      const { space, me } = b; const say = `seed ${seed}, step ${i}, ${name}`;
      for (const a of me.answers) assert.equal(me.verdict(a.case), a.verdict, `${say}: an answer is not kept`);
      for (let n = 0; n < 4; n += 1) { const c = space.fromKey(key()); assert.equal(me.verdict(c), reference.answers(space.data, me.answers, c), `${say}: ${space.key(c)}`); }
      const fresh = new K.AnswerMeaning(space, JSON.parse(store.getItem(`ff:${b.word}`) || "[]").map(([k, v]) => ({ case: space.fromKey(k), verdict: v })));
      assert.deepEqual(fresh.limits(), me.limits(), `${say}: what is saved differs from what is shown`);
      for (const p of b.partners) for (const o of b.partnerView(p).offers || []) if (o.verdict === "fits") assert.equal(o.not_measured.length + o.fails.length + o.fails_together.length, 0, say);
      for (const r of me.answers) if (r.verdict === "no") assert.notEqual(new K.RuleMeaning(space, me.toRule()).verdict(r.case), "yes", `${say}: a refusal is published as a yes`);
      assert.doesNotThrow(() => { b.state(); b.breaks(); b.note(); b.myDocument(); b.heldView("h", "accessible"); }, say);
    }
  }
  console.log(`random clicks: ${steps}`);
});
