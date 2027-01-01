import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Board } from "../js/board.js";
import { Space, readMeaning, auditAnswers } from "../kit/meaning-kit.js";

const json = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), "utf8"));
const PARTNERS = [{ id: "larkhill-house", name: "Larkhill House", words: ["accessible"], page: "https://l.example/", network: "https://l.example/larkhill_house" }, { id: "cafe-sorrel", name: "Café Sorrel", words: ["gluten-free", "vegetarian"], page: "https://s.example/", network: "https://s.example/cafe_sorrel" }];
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

/** A stand-in for the other site that runs that site's real rule, code and data. */
async function fakeLink(id, sent, patch = (x) => x) {
  const doc = patch(await json(`../partners/${id}/meanings.json`));
  const rules = await import(`../partners/${id}/js/house-rules.js`);
  return { read: async (calls) => { sent.push(...calls); return Promise.all(calls.map(async ({ name, args }) => {
    if (name === "get_meaning") return { site: doc.site, word: args.word, ...doc.words[args.word] };
    const space = new Space(await json(`../spaces/${args.word}.json`));
    if (name === "judge_cases") return { answers: args.cases.map((key) => ({ key, verdict: rules.judge(args.word, space.fromKey(key)) })) };
    return { offers: rules.SITE.offers.map((o) => ({ id: o.id, name: o.name, called: true, facts: o.facts[args.word] })) };
  })); }, change: async (call) => { sent.push(call); return { ok: true, reference: "X-1", to_measure: [] }; } };
}
async function board({ consent = true, store = memory(), patch, sent = [] } = {}) {
  const links = Object.fromEntries(await Promise.all(PARTNERS.map(async (p) => [p.network, await fakeLink(p.id, sent, patch)])));
  const b = new Board({ partners: PARTNERS, store, askConsent: async () => consent, link: (url) => links[url] });
  await b.load((w) => json(`../spaces/${w}.json`));
  return Object.assign(b, { sent });
}
const answerAll = (b, yes) => { let n = 0; for (let q = b.question(); q; q = b.question()) { b.answer(q.key, yes(q.case) ? "yes" : "no"); n += 1; assert.ok(n < 30); } return n; };
const visitor = (c) => c.lip <= 1 && c.door >= 80 && c.ramp <= 8.3 && c.bed <= 58 && ["level", "2cm"].includes(c.shower);

test("nothing is sent before the visitor agrees", async () => {
  const b = await board({ consent: false });
  const r = await b.askPartner("larkhill-house");
  assert.equal(r.ok, false);
  assert.match(r.reason, /did not agree/);
  assert.equal(b.sent.length, 0);
});

test("a partner gets the word and made-up cases, never the visitor's answers", async () => {
  const b = await board();
  answerAll(b, visitor);
  await b.askPartner("larkhill-house");
  assert.deepEqual(b.sent.map((c) => c.name), ["get_meaning", "judge_cases", "list_offers"]);
  const withAnswers = JSON.stringify(b.sent);
  const fresh = await board();
  await fresh.askPartner("larkhill-house");
  assert.equal(withAnswers, JSON.stringify(fresh.sent), "what is sent must not depend on the answers");
});

test("rooms are judged by the visitor's meaning, and a missing fact is never a yes", async () => {
  const b = await board();
  await b.askPartner("larkhill-house");
  answerAll(b, visitor);
  const rooms = Object.fromEntries(b.partnerView(PARTNERS[0]).offers.map((o) => [o.id, o]));
  assert.equal(rooms.garden.verdict, "fits");
  assert.equal(rooms.courtyard.verdict, "no");
  assert.equal(rooms.courtyard.fails.length, 3);
  // 76 cm lies between a yes at 80 and a no at 75. Nobody asked, so it is not guessed.
  assert.deepEqual(rooms.courtyard.you_were_not_asked_about, ["Clear width of the door: 76 cm"]);
  assert.equal(rooms.orchard.verdict, "ask");
  assert.deepEqual(rooms.orchard.not_measured, ["Height of the bed"]);
});

test("the part nobody mentions still gets asked about", async () => {
  const b = await board();
  answerAll(b, visitor);
  assert.ok(b.me.bounds("bed").asked);
  const silent = b.breaks().find((x) => x.part === "bed");
  assert.equal(silent.kind, "silent");
  assert.deepEqual(silent.case.bed, 64);
});

test("the audit finds the label code that broke its promise, and only that", async () => {
  const b = await board();
  b.openWord("gluten-free");
  await b.askPartner("cafe-sorrel");
  const { audit } = b.partnerState["cafe-sorrel"].words["gluten-free"];
  assert.ok(audit.wrong.some((w) => w.key === "malt=malt" && w.published === "no" && w.answered === "yes"));
  assert.ok(audit.wrong.every((w) => w.case.malt === "malt"));
  b.openWord("vegetarian");
  await b.askPartner("cafe-sorrel");
  assert.equal(b.partnerState["cafe-sorrel"].words.vegetarian.audit.wrong.length, 0);
});

test("a site's published change is shown case by case", async () => {
  const b = await board();
  const r = await b.askPartner("larkhill-house");
  assert.match(r.changed_since_last_visit.when, /2026-12-20/);
  assert.deepEqual(r.changed_since_last_visit.cases.map((c) => c.key), ["door=75", "ramp=10"]);
});

test("a silent change between two visits is noticed", async () => {
  const store = memory();
  const first = await board({ store, patch: (d) => { delete d.words.accessible?.previous; return d; } });
  assert.equal((await first.askPartner("larkhill-house")).changed_since_last_visit, null);
  const later = await board({ store, patch: (d) => { if (d.words.accessible) { delete d.words.accessible.previous; d.words.accessible.yes_when[0].door = 65; } return d; } });
  const r = await later.askPartner("larkhill-house");
  assert.match(r.changed_since_last_visit.when, /last asked/);
  assert.deepEqual(r.changed_since_last_visit.cases.map((c) => c.key), ["door=65"]);
});

test("a hold needs a meaning, a partner that was asked and a room that fits", async () => {
  const b = await board();
  assert.match(b.checkHold("larkhill-house", "garden").reason, /first/);
  await b.askPartner("larkhill-house");
  assert.match(b.checkHold("larkhill-house", "garden").reason, /Answer at least one/);
  answerAll(b, visitor);
  assert.match(b.checkHold("larkhill-house", "courtyard").reason, /does not fit/);
  assert.match(b.checkHold("larkhill-house", "attic").reason, /offers/);
  const r = await b.hold("larkhill-house", "garden");
  assert.equal(r.ok, true);
  const sent = b.sent.at(-1);
  assert.equal(sent.name, "hold_on_meaning");
  assert.deepEqual(Object.fromEntries(sent.args.terms.map((t) => [t.part, t.upto])), { lip: "1", door: "80", ramp: "8.3", bed: "58", shower: "2cm" });
});

test("a limit in one step equals the answers that lead to it", async () => {
  const b = await board();
  assert.equal(b.setLimit("door", "80").ok, true);
  assert.deepEqual([b.me.bounds("door").lastYes, b.me.bounds("door").firstNo], [80, 75]);
  b.setLimit("door", "90");
  assert.deepEqual([b.me.bounds("door").lastYes, b.me.bounds("door").firstNo], [90, 85]);
  assert.equal(b.setLimit("door", "81").ok, false);
  assert.equal(b.setLimit("window", "1").ok, false);
  b.setLimit("lip", "0");
  assert.equal(b.me.bounds("lip").firstNo, 1);
});

test("answers survive a reload and a shared link, and a broken link changes nothing", async () => {
  const store = memory();
  const b = await board({ store });
  answerAll(b, visitor);
  const again = await board({ store });
  assert.deepEqual(again.myLimits(), b.myLimits());
  const other = await board();
  assert.equal(other.openHash(b.shareHash()), true);
  assert.deepEqual(other.myLimits(), b.myLimits());
  const before = JSON.stringify(other.myLimits());
  assert.equal(other.openHash("#accessible:door=3!y"), false);
  assert.equal(other.openHash("#constructor:x"), false);
  assert.equal(JSON.stringify(other.myLimits()), before);
});

test("a site known from its answers is marked as heard, and its contradictions are named", async () => {
  const b = await board();
  const q = b.probeQuestions();
  assert.ok(q.cases.length <= 8 && q.request.includes("accessible"));
  const r = b.recordSite("Quay Hotel", [{ case_key: "door=75", verdict: "no" }, { case_key: "door=70", verdict: "yes" }, { case_key: "bed=71", verdict: "unsaid" }], "asked its agent");
  assert.equal(r.ok, true);
  assert.equal(r.contradictions.length, 1);
  assert.match(r.how_sure, /47%/);
  assert.equal(b.voices.at(-1).type, "heard");
  assert.equal(b.recordSite("X", [{ case_key: "door=1", verdict: "no" }], "asked its agent").ok, false);
  assert.equal(b.recordSite("X", [], "asked its agent").ok, false);
});

test("the note for a place names every limit the visitor gave, and nothing else", async () => {
  const b = await board();
  assert.equal(b.note(), "");
  b.setLimit("door", "80");
  assert.match(b.note(), /I need 80 cm at least/);
  assert.doesNotMatch(b.note(), /mattress/);
});

test("the demo businesses publish rules the kit can read", async () => {
  for (const id of ["larkhill-house", "cafe-sorrel"]) {
    const doc = await json(`../partners/${id}/meanings.json`);
    for (const word of Object.keys(doc.words)) {
      const space = new Space(await json(`../spaces/${word}.json`));
      const rule = readMeaning(space, doc);
      assert.equal(rule.verdict(space.easiest()), "yes");
      assert.ok(auditAnswers(space, rule, [{ key: "easiest", verdict: "yes" }]).wrong.length === 0);
    }
  }
});
