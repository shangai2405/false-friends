// The state of the page: one word, who says it, what you mean by it, and where they part.
// The page's buttons and the assistant call the same methods. No drawing happens here.
import { Space, RuleMeaning, AnswerMeaning, compare, splits, nextQuestion, settled, probes, auditAnswers, fingerprint, wilsonUpper, readMeaning, YES, NO, UNSAID, UNTESTED } from "../kit/meaning-kit.js";
import { PartnerLink } from "./partner-link.js";

export const WORDS = ["accessible", "gluten-free", "vegetarian"];
const refuse = (reason, field) => ({ ok: false, reason, ...(field ? { field } : {}) });

export class Board {
  constructor({ partners = [], store = null, askConsent = null, link = (url) => new PartnerLink(url) } = {}) {
    this.partners = partners;
    this.store = store;
    this.askConsent = askConsent;
    this.link = link;
    this.spaces = {};
    this.speakers = {};
    this.mine = {};
    this.skipped = {};
    this.word = WORDS[0];
    this.partnerState = {};
    this.version = 0;
    this.listeners = new Set();
  }

  async load(read) {
    for (const word of WORDS) {
      const space = new Space(await read(word));
      this.spaces[word] = space;
      this.speakers[word] = space.data.rulebooks.map((book) => ({ id: book.id, name: book.name, spoken: book.spoken, short: book.short, type: "rulebook", meaning: new RuleMeaning(space, book, book), says: book.says, source: book.source, where: book.where, book: book.book }));
      this.mine[word] = new AnswerMeaning(space);
      this.skipped[word] = new Set();
      this.restore(word);
    }
    return this;
  }

  get space() { return this.spaces[this.word]; }
  get me() { return this.mine[this.word]; }
  get voices() { return this.speakers[this.word]; }

  changed() { this.version += 1; for (const listener of this.listeners) listener(this); }

  // ---- what you mean ----

  openWord(word) {
    if (!WORDS.includes(word)) return refuse(`This page knows ${WORDS.join(", ")}.`, "word");
    this.word = word;
    this.changed();
    return this.state();
  }

  question() {
    const meanings = this.voices.map((v) => v.meaning);
    // First, every case somebody says yes to. Then the parts on which everybody is silent:
    // no speaker can clash there, and nobody would warn the visitor either.
    let next = settled(this.space, this.me, meanings) ? null : nextQuestion(this.space, this.me, meanings, this.skipped[this.word]);
    let silent = false;
    if (!next) {
      const quiet = this.quietParts();
      const elsewhere = new Set([...this.skipped[this.word], ...this.space.simpleCases().filter((c) => !quiet.includes(this.space.harderParts(c)[0])).map((c) => this.space.key(c))]);
      next = quiet.length ? nextQuestion(this.space, this.me, meanings, elsewhere) : null;
      silent = Boolean(next);
    }
    if (!next) return null;
    return { key: next.key, case: next.case, words: this.space.describe(next.case), ask: this.space.data.ask, silent, answered: this.me.answers.length };
  }

  /** Parts where no speaker accepts or refuses anything harder than the easiest case. */
  quietParts() {
    return this.space.parts.filter((p) => p.values.slice(1).every((v) => this.voices.every((voice) => [UNSAID, UNTESTED].includes(voice.meaning.verdict(this.space.fill({ [p.id]: v })))))).map((p) => p.id);
  }

  answer(key, verdict) {
    let item;
    try { item = this.space.fromKey(key); } catch (error) { return refuse(error.message, "case"); }
    if (![YES, NO].includes(verdict)) return refuse("Answer yes or no.", "verdict");
    if (key === "easiest") return refuse("Everybody accepts the easiest case, so it needs no answer.", "case");
    const dropped = this.me.add(item, verdict);
    this.skipped[this.word].delete(key);
    this.save();
    this.changed();
    return { ok: true, recorded: { case: this.space.describe(item), verdict }, replaced: dropped.map((d) => ({ case: this.space.describe(d.case), verdict: d.verdict })), ...this.summary() };
  }

  skip(key) { this.skipped[this.word].add(key); this.changed(); return { ok: true }; }

  /** Set one limit at once: yes up to this level, no to the next one. */
  setLimit(part, upto) {
    let found;
    try { found = this.space.part(part); } catch (error) { return refuse(error.message, "part"); }
    const at = found.values.findIndex((v) => String(v) === String(upto));
    if (at < 0) return refuse(`${found.label} has these levels: ${found.levels.map((l) => l.v).join(", ")}.`, "upto");
    this.mine[this.word].answers = this.me.answers.filter((a) => !(this.space.harderParts(a.case).length === 1 && this.space.harderParts(a.case)[0] === part));
    if (at > 0) this.me.add({ [part]: found.values[at] }, YES);
    if (at + 1 < found.values.length) this.me.add({ [part]: found.values[at + 1] }, NO);
    this.save();
    this.changed();
    return { ok: true, part: found.label, accepts_up_to: this.space.label(part, found.values[at]), ...this.summary() };
  }

  undo() {
    if (!this.me.answers.length) return refuse("There is no answer to take back.");
    this.me.answers.pop();
    this.save();
    this.changed();
    return { ok: true };
  }

  forget() {
    const had = this.me.answers.length;
    if (!had) return refuse("There are no answers to clear for this word.");
    this.mine[this.word] = new AnswerMeaning(this.space);
    this.skipped[this.word].clear();
    this.save();
    this.changed();
    return { ok: true, cleared: had, word: this.word };
  }

  save() {
    try { this.store?.setItem(`ff:${this.word}`, JSON.stringify(this.me.answers.map((a) => [a.key, a.verdict]))); } catch { /* private mode: the answers last until the tab closes */ }
  }

  restore(word) {
    try {
      const saved = JSON.parse(this.store?.getItem(`ff:${word}`) || "[]");
      for (const [key, verdict] of saved) this.mine[word].add(this.spaces[word].fromKey(key), verdict);
    } catch { /* an old or broken save is ignored */ }
  }

  /** The part of a link after #. Browsers never send it to a server. */
  shareHash() {
    return `#${this.word}:${this.me.answers.map((a) => `${a.key}!${a.verdict === YES ? "y" : "n"}`).join(";")}`;
  }

  openHash(hash) {
    const match = /^#([a-z-]+)(?::(.*))?$/.exec(decodeURIComponent(hash || ""));
    if (!match || !WORDS.includes(match[1])) return false;
    this.word = match[1];
    if (match[2]) {
      const meaning = new AnswerMeaning(this.space);
      try {
        for (const piece of match[2].split(";").slice(0, 60)) {
          const [key, verdict] = piece.split("!");
          meaning.add(this.space.fromKey(key), verdict === "y" ? YES : NO);
        }
      } catch { return false; }
      this.mine[this.word] = meaning;
      this.save();
    }
    this.changed();
    return true;
  }

  // ---- where the word breaks ----

  results() {
    return this.voices.map((voice) => ({ voice, ...compare(this.space, this.me, voice.meaning) }));
  }

  /**
   * The breaks, one per part: the mildest case somebody says yes to and you refuse, with
   * everybody who does. Parts nobody mentions come last, since nobody warns you there.
   */
  breaks() {
    const results = this.results();
    const out = [];
    for (const part of this.space.parts) {
      const hits = results.flatMap((r) => r.clashParts.filter((c) => c.part === part.id).map((c) => ({ who: r.voice.spoken || r.voice.name, case: c.case })));
      if (hits.length) {
        const mildest = hits.reduce((a, b) => (this.space.distance(a.case) <= this.space.distance(b.case) ? a : b)).case;
        const key = this.space.key(mildest);
        out.push({ part: part.id, kind: "clash", case: mildest, who: hits.filter((h) => this.space.key(h.case) === key).map((h) => h.who), later: hits.filter((h) => this.space.key(h.case) !== key).map((h) => ({ who: h.who, case: h.case })) });
      } else if (this.quietParts().includes(part.id)) {
        const refused = part.values.slice(1).map((v) => this.space.fill({ [part.id]: v })).find((c) => this.me.verdict(c) === NO);
        if (refused) out.push({ part: part.id, kind: "silent", case: refused, who: [], later: [] });
      }
    }
    return out.sort((a, b) => (a.kind === b.kind ? b.who.length + b.later.length - a.who.length - a.later.length : a.kind === "clash" ? -1 : 1));
  }

  /** One row per part: what you accept, in words, or null when you were not asked. */
  myLimits() {
    return this.space.parts.map((part) => {
      const { lastYes, firstNo, asked } = this.me.bounds(part.id);
      return { part: part.id, label: part.label, asked, lastYes, firstNo, yes: asked && lastYes !== null ? this.space.label(part.id, lastYes) : null, no: firstNo !== null ? this.space.label(part.id, firstNo) : null };
    });
  }

  askInstead(partId) {
    const part = this.space.part(partId);
    const { lastYes } = this.me.bounds(partId);
    if (part.question_none && (lastYes ?? part.values[0]) === part.values[0]) return part.question_none;
    return (part.question || `${part.label}: I accept {limit} at most.`).replace("{limit}", this.space.label(partId, lastYes ?? part.values[0]));
  }

  /** A message to send to any place, with no agent involved. */
  note() {
    const rows = this.myLimits().filter((row) => row.asked && row.yes !== null);
    if (!rows.length) return "";
    return [`When I say ${this.word}, this is what I mean:`, ...rows.map((row) => `- ${this.askInstead(row.part)}`), "Please give me the real answer for each one. If you have not checked or measured it, please say so."].join("\n");
  }

  myDocument() {
    return { format: "meanings/0.1", site: "a visitor", words: { [this.word]: { space: this.space.id, ...this.me.toRule() } } };
  }

  voice(id) { return this.voices.find((v) => v.id === id || v.name.toLowerCase() === String(id).toLowerCase() || v.short?.toLowerCase() === String(id).toLowerCase()); }

  compareTwo(word, a, b) {
    if (!WORDS.includes(word)) return refuse(`This page knows ${WORDS.join(", ")}.`, "word");
    const list = [...this.speakers[word], { id: "you", name: "You", short: "you", meaning: this.mine[word] }];
    const find = (id) => list.find((v) => [v.id, v.name, v.short].some((n) => String(n || "").toLowerCase() === String(id).toLowerCase()));
    const [one, two] = [find(a), find(b)];
    if (!one || !two) return refuse(`For ${word}, choose from: ${list.map((v) => v.id).join(", ")}.`, one ? "b" : "a");
    const space = this.spaces[word];
    const found = splits(space, one.meaning, two.meaning);
    return {
      ok: true, word, a: one.name, b: two.name,
      same_verdict_everywhere: found.length === 0,
      first_disagreements: found.map((s) => ({ part: space.part(s.part).label, case: space.describe(s.case), case_key: s.key, [one.id]: s.a, [two.id]: s.b })),
      note: found.length ? "Each case is the mildest one in its part on which the two differ. 'unsaid' means that meaning never mentions it." : "No difference in any part, one part at a time.",
    };
  }

  explain(word) {
    if (!WORDS.includes(word)) return refuse(`This page knows ${WORDS.join(", ")}.`, "word");
    const space = this.spaces[word];
    return {
      ok: true, word, about: space.data.about,
      parts: space.parts.map((p) => ({ id: p.id, label: p.label, levels: p.levels.map((l) => ({ value: l.v, label: l.label })) })),
      senses: this.speakers[word].map((v) => ({ id: v.id, who: v.name, type: v.type, says: v.says || v.meaning.info.says || "", source: v.source || "", how_known: v.type === "rulebook" ? "published rule, compared by code" : v.how || "", not_mentioned: space.parts.filter((p) => v.meaning.kind === "rule" && v.meaning.limit(p.id) === null).map((p) => p.label) })),
    };
  }

  summary() {
    const q = this.question();
    return {
      word: this.word,
      you_accept: this.myLimits().filter((r) => r.asked).map((r) => ({ part: r.label, up_to: r.yes, not: r.no })),
      breaks: this.results().filter((r) => r.clashParts.length).map((r) => ({ who: r.voice.name, says_yes_but_you_say_no: r.clashParts.map((c) => this.space.describe(c.case)), ask_instead: r.clashParts.map((c) => this.askInstead(c.part)) })),
      next_question: q ? { case_key: q.key, case: q.words, ask: q.ask, ...(q.silent ? { why: "No speaker here mentions this at all." } : {}) } : null,
    };
  }

  state() {
    return {
      ok: true, version: this.version, words: WORDS, ...this.summary(),
      speakers: this.voices.map((v) => ({ id: v.id, name: v.name, type: v.type })),
      partners: this.partners.map((p) => this.partnerView(p)),
      stays_here: "Your answers are kept in this browser only.",
    };
  }

  // ---- other sites ----

  partnerView(p) {
    const s = this.partnerState[p.id] || {};
    const here = s.words?.[this.word];
    return {
      id: p.id, name: p.name, page: p.page, words: p.words, asked: Boolean(here),
      ...(here ? {
        says: here.published.says,
        code_matches_rule: here.audit.wrong.length === 0,
        ...(here.audit.wrong.length ? { code_breaks_rule: here.audit.wrong.slice(0, 6).map((w) => ({ case: this.space.describe(w.case), published: w.published, code_said: w.answered })) } : {}),
        cases_checked: here.audit.checked,
        changed_since_last_visit: here.changed,
        offers: here.offers.map((o) => this.judgeOffer(p.id, o)),
      } : {}),
    };
  }

  partner(id) { return this.partners.find((p) => p.id === id); }

  /** Ask a partner's own code what it means. Nothing is fetched before you agree. */
  async askPartner(id) {
    const p = this.partner(id);
    if (!p) return refuse(`Choose one of: ${this.partners.map((x) => x.id).join(", ")}.`, "partner");
    if (!p.words.includes(this.word)) return refuse(`${p.name} does not use the word ${this.word}.`, "partner");
    const space = this.space; const word = this.word;
    // Every case that is hard in one part, and a few that are hard in two.
    const single = space.simpleCases();
    const pairs = probes(space, this.voices.map((v) => v.meaning), space.parts.length).map((c, i, all) => {
      const other = all[(i + 1) % all.length];
      return space.fill(Object.fromEntries([...space.harderParts(other).map((id) => [id, other[id]]), ...space.harderParts(c).map((id) => [id, c[id]])]));
    });
    const cases = [...new Set([...single, ...pairs].map((c) => space.key(c)))].slice(0, 60);
    const agreed = await this.askConsent?.({ name: p.name, host: new URL(p.network).host, word, cases: cases.length });
    if (!agreed) return refuse(`You did not agree, so nothing was sent to ${p.name}.`);
    const link = this.link(p.network);
    const [published, judged, offers] = await link.read([
      { name: "get_meaning", args: { word } },
      { name: "judge_cases", args: { word, cases } },
      { name: "list_offers", args: { word } },
    ]);
    const meaning = readMeaning(space, { site: p.name, words: { [word]: published } }, word);
    const audit = auditAnswers(space, meaning, judged.answers.filter((a) => cases.includes(a.key)));
    const mark = await fingerprint({ yes_when: published.yes_when });
    let before = null;
    try { before = JSON.parse(this.store?.getItem(`ff:seen:${p.id}:${word}`) || "null"); this.store?.setItem(`ff:seen:${p.id}:${word}`, JSON.stringify({ mark, yes_when: published.yes_when })); } catch { /* no storage: no memory of the last visit */ }
    let changed = null;
    const older = before && before.mark !== mark ? before.yes_when : published.previous?.yes_when;
    if (older) {
      const was = new RuleMeaning(space, { yes_when: older });
      const moved = splits(space, was, meaning);
      if (moved.length) changed = { when: before && before.mark !== mark ? "since you last asked" : `on ${published.since}`, cases: moved.map((m) => ({ case: space.describe(m.case), key: m.key, before: m.a, now: m.b })) };
    }
    this.partnerState[id] ||= { words: {} };
    this.partnerState[id].link = link;
    this.partnerState[id].words[word] = { published, meaning, audit, mark, changed, offers: offers.offers };
    const voice = { id: p.id, name: p.name, short: p.name, type: "site", meaning, says: published.says, source: p.page, where: "asked just now", book: "its own meanings.json" };
    this.speakers[word] = [...this.speakers[word].filter((v) => v.id !== p.id), voice];
    this.changed();
    return { ok: true, ...this.partnerView(p) };
  }

  /** Judge one real room or dish by your meaning, not by the site's word. */
  judgeOffer(partnerId, offer) {
    const here = this.partnerState[partnerId].words[this.word];
    const item = this.space.fill(offer.facts);
    const mine = this.me.judge(item);
    const theirs = here.meaning.judge({ ...item });
    const fails = mine.verdict === NO ? this.space.parts.filter((p) => item[p.id] !== null && this.me.verdict(this.space.fill({ [p.id]: item[p.id] })) === NO).map((p) => p.id) : [];
    const missing = this.space.parts.filter((p) => item[p.id] === null).map((p) => p.id);
    const open = this.space.parts.filter((p) => item[p.id] !== null && this.me.verdict(this.space.fill({ [p.id]: item[p.id] })) === UNTESTED).map((p) => p.id);
    const verdict = fails.length || mine.verdict === NO ? "no" : missing.length ? "ask" : open.length ? "unknown" : "fits";
    return {
      id: offer.id, name: offer.name, they_call_it: offer.called ? this.word : `not ${this.word}`, their_rule: theirs.verdict, verdict,
      facts: this.space.parts.map((p) => ({ part: p.label, value: this.space.label(p.id, item[p.id]) })),
      fails: fails.map((id) => `${this.space.part(id).label}: ${this.space.label(id, item[id])}`),
      not_measured: missing.map((id) => this.space.part(id).label),
      you_were_not_asked_about: open.map((id) => `${this.space.part(id).label}: ${this.space.label(id, item[id])}`),
    };
  }

  /** What a hold would carry, or why it cannot be made. Changes nothing. */
  checkHold(partnerId, offerId) {
    const p = this.partner(partnerId);
    if (!p) return refuse(`Choose one of: ${this.partners.map((x) => x.id).join(", ")}.`, "partner");
    const here = this.partnerState[partnerId]?.words[this.word];
    if (!here) return refuse(`Ask ${p.name} first.`, "partner");
    const offer = here.offers.find((o) => o.id === offerId);
    if (!offer) return refuse(`${p.name} offers: ${here.offers.map((o) => o.id).join(", ")}.`, "offer");
    const way = this.me.toRule().yes_when[0];
    if (!Object.keys(way).length) return refuse("Answer at least one question first, so there is a meaning to send.");
    const judged = this.judgeOffer(partnerId, offer);
    if (judged.verdict === "no") return refuse(`${offer.name} does not fit what you mean: ${judged.fails.join(", ")}.`, "offer");
    return { ok: true, partner: p, offer, judged, way, terms: Object.entries(way).map(([id, upto]) => ({ part: id, label: this.space.part(id).label, value: upto, limit: this.space.promise(id, upto) })) };
  }

  /** Hold a room or dish on your meaning. The other site's window asks you to confirm. */
  async hold(partnerId, offerId) {
    const check = this.checkHold(partnerId, offerId);
    if (!check.ok) return check;
    const link = this.partnerState[partnerId].link;
    const result = await link.change({ name: "hold_on_meaning", args: { offer: offerId, word: this.word, terms: check.terms.map(({ part, value }) => ({ part, upto: String(value) })) } });
    if (result?.ok) { this.partnerState[partnerId].held = { ...result, offer: check.offer.name }; this.changed(); }
    return result;
  }

  /** Cases to put to an agent whose site publishes no rule. */
  probeQuestions() {
    const space = this.space;
    const list = probes(space, this.voices.map((v) => v.meaning), 8);
    return {
      ok: true, word: this.word,
      request: `For your site, answer yes, no or unsaid: would you call it ${this.word} with… ${list.map((c, i) => `${i + 1}) ${space.describe(c)}`).join("; ")}?`,
      cases: list.map((c, i) => ({ number: i + 1, case_key: space.key(c), case: space.describe(c) })),
    };
  }

  /** Add a site by its answers: what an agent said, or what a model read in its text. */
  recordSite(name, answers, how) {
    const clean = String(name || "").trim().slice(0, 60);
    if (!clean) return refuse("Give the site's name.", "site");
    if (!["asked its agent", "read its text"].includes(how)) return refuse("Say how it is known: asked its agent, or read its text.", "how");
    const meaning = new AnswerMeaning(this.space);
    const seen = [];
    for (const a of answers || []) {
      try { meaning.add(this.space.fromKey(a.case_key), a.verdict); seen.push(a); } catch (error) { return refuse(error.message, "answers"); }
    }
    if (!seen.length) return refuse("Give at least one answer.", "answers");
    const contradictions = meaning.conflicts.map((c) => `It said ${c.dropped.verdict} to ${this.space.describe(c.dropped.case)} and ${c.kept.verdict} to ${this.space.describe(c.kept.case)}.`);
    const id = `site-${clean.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x"}`;
    const bound = wilsonUpper(0, seen.length);
    const voice = { id, name: clean, short: clean, type: "heard", meaning, how, answers: seen.length, contradictions, says: how === "asked its agent" ? `Worked out from ${seen.length} answers its agent gave.` : `Worked out by a model from the site's own text, ${seen.length} cases.` };
    this.speakers[this.word] = [...this.voices.filter((v) => v.id !== id), voice];
    this.changed();
    return { ok: true, site: clean, answers_used: seen.length, contradictions, how_sure: `${seen.length} answers. If these had been random cases with no conflict, the true rate could still be as high as ${Math.round(bound * 100)}% (Wilson bound, 95%).`, ...this.summary() };
  }
}

export { YES, NO, UNSAID, UNTESTED };
