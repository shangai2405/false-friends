// The state of the page: one word, who says it, what you mean by it, and where they part.
// The page's buttons and the assistant call the same methods. No drawing happens here.
import { Space, RuleMeaning, AnswerMeaning, clashes, splits, nextQuestion, settled, probes, together, auditAnswers, surpriseCases, judgeSurprise, readFacts, onTheLine, ruleWords, fingerprint, wilsonUpper, readMeaning, chance, YES, NO, UNSAID, UNTESTED } from "../kit/meaning-kit.js";
import { PartnerLink } from "./partner-link.js";

export const WORDS = ["accessible", "gluten-free", "vegetarian"];
const refuse = (reason, field) => ({ ok: false, reason, ...(field ? { field } : {}) });
const short = (text, most) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, most);

export class Board {
  constructor({ partners = [], store = null, askConsent = null, link = (url) => new PartnerLink(url), random = chance, today = () => new Date().toISOString().slice(0, 10) } = {}) {
    this.partners = partners;
    this.store = store;
    this.askConsent = askConsent;
    this.link = link;
    this.random = random;
    this.today = today;
    this.incoming = null;
    this.before = {};
    this.replaced = [];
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
    const files = await Promise.all(WORDS.map((word) => read(word)));
    for (const [i, word] of WORDS.entries()) {
      const space = new Space(files[i]);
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

  /** Another tab wrote new answers: take them over, so that neither tab loses any. */
  reload(word) {
    if (!WORDS.includes(word)) return;
    this.mine[word] = new AnswerMeaning(this.spaces[word]);
    this.restore(word);
    this.changed();
  }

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

  /** Each limit is fine on its own. Are they fine all in one room or dish? */
  together() {
    const found = together(this.space, this.me);
    const key = found.case ? this.space.key(found.case) : null;
    return { ...found, key, skipped: found.status === "ask" && this.skipped[this.word].has(key) };
  }

  /** The combined question, once the single ones are done. */
  extraQuestion() {
    const t = this.together();
    if (t.status !== "ask" || t.skipped) return null;
    return { key: t.key, case: t.case, words: this.space.describe(t.case), ask: t.all ? `Each of these is fine on its own. Are they still fine all in one ${this.space.data.thing || "case"}?` : `And a ${this.space.data.thing || "case"} with only these?`, parts: t.parts, together: true };
  }

  answer(key, verdict) {
    let item;
    try { item = this.space.fromKey(key); } catch (error) { return refuse(error.message, "case"); }
    if (![YES, NO].includes(verdict)) return refuse("Answer yes or no.", "verdict");
    if (this.space.key(item) === "easiest") return refuse("Everybody accepts the easiest case, so it needs no answer.", "case");
    const dropped = this.me.add(item, verdict);
    this.replaced = dropped;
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
    this.replaced = [];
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
    this.replaced = [];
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
    let saved = [];
    try { saved = JSON.parse(this.store?.getItem(`ff:${word}`) || "[]"); } catch { /* a broken save is ignored */ }
    // One entry that no longer fits must not take the others with it.
    for (const entry of Array.isArray(saved) ? saved.slice(0, 200) : []) {
      try { const [key, verdict] = entry; this.mine[word].add(this.spaces[word].fromKey(key), verdict); } catch { /* skip it */ }
    }
  }

  /** The part of a link after #. Browsers never send it to a server. */
  shareHash() {
    return `#${this.word}:${this.me.answers.map((a) => `${a.key}!${a.verdict === YES ? "y" : "n"}`).join(";")}`;
  }

  /**
   * Open a word from a link. Answers in the link never overwrite the visitor's own: when
   * there are some already, the link waits until the visitor says what to do with it.
   */
  openHash(hash) {
    let text = "";
    try { text = decodeURIComponent(hash || ""); } catch { return false; }
    const match = /^#([a-z-]+)(?::(.*))?$/.exec(text);
    if (!match || !WORDS.includes(match[1])) return false;
    const space = this.spaces[match[1]];
    const meaning = new AnswerMeaning(space);
    if (match[2]) {
      try {
        for (const piece of match[2].split(";").slice(0, 60)) {
          const [key, mark] = piece.split("!");
          if (!["y", "n"].includes(mark)) return false;
          meaning.add(space.fromKey(key), mark === "y" ? YES : NO);
        }
      } catch { return false; }
    }
    this.word = match[1];
    if (meaning.answers.length) {
      const list = (m) => m.answers.map((a) => `${a.key}!${a.verdict}`).sort().join(";");
      if (!this.me.answers.length) { this.mine[this.word] = meaning; this.save(); } else if (list(meaning) !== list(this.me)) this.incoming = { word: this.word, meaning };
    }
    this.changed();
    return true;
  }

  /** What to do with somebody's answers from a link: "combine", "use" or "keep". */
  takeLink(choice) {
    if (!this.incoming) return refuse("There are no answers from a link waiting.");
    if (!["combine", "use", "keep"].includes(choice)) return refuse("Choose combine, use or keep.", "choice");
    const { word, meaning } = this.incoming;
    this.incoming = null;
    this.word = word;
    if (choice !== "keep") {
      this.before[word] = { answers: this.me.answers, how: choice };
      this.mine[word] = choice === "use" ? meaning : AnswerMeaning.both(this.me, meaning);
      this.skipped[word].clear();
      this.save();
    }
    this.changed();
    return { ok: true, choice, ...this.summary() };
  }

  /** Put back the answers from before a link was used. */
  putBack() {
    const old = this.before[this.word];
    if (!old) return refuse("There is nothing to put back.");
    this.mine[this.word] = new AnswerMeaning(this.space, old.answers);
    delete this.before[this.word];
    this.save();
    this.changed();
    return { ok: true };
  }

  // ---- where the word breaks ----

  results() {
    return this.voices.map((voice) => ({ voice, ...clashes(this.space, this.me, voice.meaning) }));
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
    const t = this.together();
    const pair = t.status === "clash" ? [`- Not all of these at once: ${this.space.describe(t.case)}. Each one alone is fine.`] : [];
    return [`When I say ${this.word}, this is what I mean:`, ...rows.map((row) => `- ${this.askInstead(row.part)}`), ...pair, "Please give me the real answer for each one. If you have not checked or measured it, please say so."].join("\n");
  }

  myDocument() {
    return { format: "meanings/0.1", site: "a visitor", words: { [this.word]: { space: this.space.id, all_at_once: { fine: "yes", clash: "no", ask: "not asked", none: "not needed" }[this.together().status], ...this.me.toRule() } } };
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
    const q = this.question() || this.extraQuestion();
    const t = this.together();
    return {
      word: this.word,
      you_accept: this.myLimits().filter((r) => r.asked).map((r) => ({ part: r.label, up_to: r.yes, not: r.no })),
      breaks: this.results().filter((r) => r.clashParts.length).map((r) => ({ who: r.voice.name, says_yes_but_you_say_no: r.clashParts.map((c) => this.space.describe(c.case)), ask_instead: r.clashParts.map((c) => this.askInstead(c.part)) })),
      all_limits_at_once: t.status === "fine" ? "The visitor said yes to all of them together." : t.status === "clash" ? `The visitor said no to these together, though each alone is fine: ${this.space.describe(t.case)}.` : t.status === "ask" ? "Not asked yet." : "Fewer than two limits, so nothing to combine.",
      ...(this.incoming ? { answers_from_a_link: `A link brought ${this.incoming.meaning.answers.length} answers about ${this.incoming.word}. The page asks the visitor whether to combine, use or ignore them.` } : {}),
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

  partnerView(p, word = this.word) {
    const here = this.partnerState[p.id]?.words?.[word];
    const space = this.spaces[word];
    const held = this.heldView(p.id, word);
    return {
      id: p.id, name: p.name, page: p.page, words: p.words, asked: Boolean(here),
      ...(here ? {
        says: here.published.says,
        its_rule_in_numbers: here.numbers.says, promises_nothing_about: here.numbers.silent,
        code_matches_rule: here.audit.kept,
        ...(here.audit.wrong.length ? { code_breaks_rule: here.audit.wrong.slice(0, 6).map((w) => ({ case: space.describe(w.case), published: w.published, code_said: w.answered })) } : {}),
        cases_checked: here.audit.checked,
        ...(here.audit.unanswered.length ? { cases_left_unanswered: here.audit.unanswered.length } : {}),
        surprise_check: here.surprise ? this.surpriseView(here.surprise, space) : "Not run yet.",
        changed_since_last_visit: here.changed,
        offers: here.offers.map((o) => this.judgeOffer(p.id, o, word)),
      } : {}),
      ...(held ? { held } : {}),
    };
  }

  surpriseView(s, space) {
    return {
      kept_its_rule: s.kept, random_cases: s.fresh, repeated_cases: s.echoes,
      ...(s.wrong.length ? { broke_its_rule_on: s.wrong.length, for_example: { case: space.describe(s.wrong[0].case), published: s.wrong[0].published, code_said: s.wrong[0].answered } } : {}),
      ...(s.changed.length ? { changed_its_answer_on: s.changed.map((c) => ({ case: space.describe(c.case), first: c.before, then: c.now })).slice(0, 3) } : {}),
      ...(s.order ? { contradicts_itself: `It said ${s.order.hardVerdict} to ${space.describe(s.order.hard)} and ${s.order.easyVerdict} to the easier ${space.describe(s.order.easy)}.` } : {}),
      ...(s.unanswered.length ? { left_unanswered: s.unanswered.length } : {}),
      how_sure: `Up to ${Math.ceil(s.bound * 100)}% of cases drawn like this could still break the rule (Wilson bound, 95%).`,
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
    const books = this.voices.filter((v) => v.type === "rulebook").map((v) => v.meaning);
    const single = space.simpleCases();
    const pairs = probes(space, books, space.parts.length).map((c, i, all) => {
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
    // Everything below came from another site. Nothing of it is trusted to be complete or well formed.
    const meaning = readMeaning(space, { site: p.name, words: { [word]: published } }, word);
    if (!meaning) throw new Error(`${p.name} publishes no meaning for ${word}.`);
    const rule = { yes_when: published.yes_when };
    const safe = { says: short(published.says, 400) || "It gives no sentence of its own.", since: short(published.since, 10), ...rule };
    const answers = (Array.isArray(judged?.answers) ? judged.answers : []).filter((a) => a && typeof a.key === "string").slice(0, 200);
    const audit = auditAnswers(space, meaning, answers, cases);
    const mark = await fingerprint(rule);
    let before = null;
    try { before = JSON.parse(this.store?.getItem(`ff:seen:${p.id}:${word}`) || "null"); this.store?.setItem(`ff:seen:${p.id}:${word}`, JSON.stringify({ mark, yes_when: rule.yes_when })); } catch { /* no storage: no memory of the last visit */ }
    let changed = null;
    const moved = before && before.mark !== mark;
    const older = moved ? before.yes_when : published.previous?.yes_when;
    try {
      const diff = older ? splits(space, new RuleMeaning(space, { yes_when: older }), meaning) : [];
      if (diff.length) changed = { when: moved ? "since you last asked" : `on ${safe.since}`, cases: diff.map((m) => ({ case: space.describe(m.case), key: m.key, before: m.a, now: m.b })) };
    } catch { /* an older rule that cannot be read says nothing about a change */ }
    const list = (Array.isArray(offers?.offers) ? offers.offers : []).slice(0, 40).filter((o) => o && typeof o === "object" && short(o.id, 40)).map((o) => ({ id: short(o.id, 40), name: short(o.name, 80) || short(o.id, 40), called: o.called === true, ...readFacts(space, o.facts) }));
    this.partnerState[id] ||= { words: {} };
    this.partnerState[id].link = link;
    this.partnerState[id].words[word] = { published: safe, numbers: ruleWords(space, rule), meaning, audit, mark, changed, cases, answers: answers.filter((a) => cases.includes(a.key)), surprise: null, offers: list };
    const voice = { id: p.id, name: p.name, short: p.name, type: "site", meaning, says: safe.says, source: p.page, where: "asked just now", book: "its own meanings.json" };
    this.speakers[word] = [...this.speakers[word].filter((v) => v.id !== p.id), voice];
    this.changed();
    return { ok: true, word, ...this.partnerView(p, word) };
  }

  /**
   * The first check uses the same cases for everybody, so a site could learn them. This one
   * is drawn by the browser after the site has published its rule and given its answers.
   */
  async surprisePartner(id) {
    const p = this.partner(id);
    if (!p) return refuse(`Choose one of: ${this.partners.map((x) => x.id).join(", ")}.`, "partner");
    const word = this.word; const space = this.space;
    const here = this.partnerState[id]?.words[word];
    if (!here) return refuse(`Ask ${p.name} first.`, "partner");
    const cases = surpriseCases(space, { asked: here.cases, random: this.random });
    const agreed = await this.askConsent?.({ name: p.name, host: new URL(p.network).host, word, cases: cases.length, surprise: true });
    if (!agreed) return refuse(`You did not agree, so nothing was sent to ${p.name}.`);
    const [judged] = await this.partnerState[id].link.read([{ name: "judge_cases", args: { word, cases: cases.map((c) => c.key) } }]);
    here.surprise = judgeSurprise(space, here.meaning, cases, judged?.answers, here.answers);
    this.changed();
    return { ok: true, site: p.name, word, ...this.surpriseView(here.surprise, space) };
  }

  /** Judge one real room or dish by your meaning, not by the site's word. */
  judgeOffer(partnerId, offer, word = this.word) {
    const here = this.partnerState[partnerId].words[word];
    return this.judgeFacts(offer, word, here.meaning);
  }

  judgeFacts(offer, word, rule = null) {
    const space = this.spaces[word]; const me = this.mine[word];
    const item = offer.facts;
    const one = (id) => me.verdict(space.fill({ [id]: item[id] }));
    const ids = space.parts.map((p) => p.id);
    const known = ids.filter((id) => item[id] !== null);
    const missing = ids.filter((id) => item[id] === null);
    const fails = known.filter((id) => one(id) === NO);
    const open = known.filter((id) => one(id) === UNTESTED);
    const mine = me.judge(item);
    const theirs = rule?.judge(item).verdict;
    const combined = mine.verdict === NO && !fails.length ? space.harderParts(mine.because.case) : [];
    const verdict = mine.verdict === NO ? "no" : missing.length ? "ask" : open.length ? "unknown" : "fits";
    const limits = me.limits();
    const close = known.filter((id) => one(id) === YES && onTheLine(space, id, item[id], limits[id] ?? null));
    const hard = space.harderParts(item);
    return {
      id: offer.id, name: offer.name, they_call_it: offer.called ? word : `not ${word}`, their_rule: theirs, verdict,
      label_breaks_their_rule: Boolean(offer.called && theirs === NO),
      facts: space.parts.map((p) => ({ part: p.label, value: space.label(p.id, item[p.id]) })),
      fails: fails.map((id) => `${space.part(id).label}: ${space.label(id, item[id])}`),
      fails_together: combined.map((id) => space.words(id, item[id])),
      all_at_once: verdict !== "fits" ? null : mine.verdict === YES || hard.length < 2 ? "yes" : "not asked",
      case_key: verdict === "fits" ? space.key(item) : null,
      on_the_line: close.map((id) => `${space.part(id).label.toLowerCase()}: they measured ${space.label(id, item[id])} and your limit is ${space.label(id, limits[id])}`),
      cannot_be_right: (offer.doubts || []).map((d) => `${space.part(d.part).label}: they wrote ${d.value}`),
      not_measured: missing.map((id) => space.part(id).label),
      you_were_not_asked_about: open.map((id) => `${space.part(id).label}: ${space.label(id, item[id])}`),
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
    const way = this.me.limits();
    if (!Object.keys(way).length) return refuse("Answer at least one question first, so there is a meaning to send.");
    const judged = this.judgeOffer(partnerId, offer);
    if (judged.verdict === "no") return refuse(`${offer.name} does not fit what you mean: ${[...judged.fails, ...(judged.fails_together.length ? [`${judged.fails_together.join(" and ")} together`] : [])].join(", ")}.`, "offer");
    return { ok: true, partner: p, offer, judged, way, terms: Object.entries(way).map(([id, upto]) => ({ part: id, label: this.space.part(id).label, value: upto, limit: this.space.promise(id, upto) })) };
  }

  /** Hold a room or dish on your meaning. The other site's window asks you to confirm. */
  async hold(partnerId, offerId) {
    const check = this.checkHold(partnerId, offerId);
    if (!check.ok) return check;
    const word = this.word; const here = this.partnerState[partnerId].words[word];
    const result = await this.partnerState[partnerId].link.change({ name: "hold_on_meaning", args: { offer: offerId, word, terms: check.terms.map(({ part, value }) => ({ part, upto: String(value) })) } });
    if (!result?.ok) return result ?? refuse(`${check.partner.name} gave no answer. Nothing is held.`);
    // The site sends back a fingerprint of what it agreed to. It has to match what was sent.
    const sent = await fingerprint({ offer: offerId, word, yes_when: [check.way] });
    const agreed = result.terms_sha256 === sent;
    const held = { offer: { id: offerId, name: check.offer.name, facts: check.offer.facts, called: check.offer.called, doubts: [] }, reference: short(result.reference, 40), way: check.way, mark: here.mark, on: this.today(), to_measure: (Array.isArray(result.to_measure) ? result.to_measure : []).slice(0, 12).map((m) => short(m, 60)), same_terms: agreed };
    try { this.store?.setItem(`ff:held:${partnerId}:${word}`, JSON.stringify(held)); } catch { /* no storage: the hold shows until the tab closes */ }
    (this.held ||= {})[`${partnerId}:${word}`] = held;
    this.changed();
    return { ...result, same_terms_as_sent: agreed, ...(agreed ? {} : { warning: `${check.partner.name} confirmed other terms than the ones you sent. Check with them before you rely on this.` }) };
  }

  heldRecord(partnerId, word) {
    const at = `${partnerId}:${word}`;
    if (this.held?.[at] !== undefined) return this.held[at];
    let found = null;
    try { found = JSON.parse(this.store?.getItem(`ff:held:${at}`) || "null"); } catch { /* a broken record is no record */ }
    if (found) {
      try {
        const space = this.spaces[word];
        found.offer = { ...found.offer, name: short(found.offer.name, 80), ...readFacts(space, found.offer.facts) };
        for (const [id, upto] of Object.entries(found.way)) if (!space.sane(id, upto)) throw new Error("unreadable");
      } catch { found = null; }
    }
    (this.held ||= {})[at] = found;
    return found;
  }

  /**
   * A hold is a promise about numbers, and both sides can move after it. This compares the
   * hold with what you mean now, and with what the site says now if it was asked again.
   */
  heldView(partnerId, word = this.word) {
    const held = this.heldRecord(partnerId, word);
    if (!held) return null;
    const space = this.spaces[word];
    const now = this.partnerState[partnerId]?.words[word];
    const limits = this.mine[word].limits();
    const moved = [];
    for (const { id, label } of space.parts) {
      const was = held.way[id]; const is = limits[id];
      if (was === is) continue;
      if (was === undefined) moved.push(`${label.toLowerCase()}: you now say ${space.promise(id, is)}, and the hold says nothing`);
      else if (is === undefined) moved.push(`${label.toLowerCase()}: the hold says ${space.promise(id, was)}, and you have no answer now`);
      else moved.push(`${label.toLowerCase()}: the hold says ${space.promise(id, was)}, and you now say ${space.promise(id, is)}`);
    }
    const offer = now?.offers.find((o) => o.id === held.offer.id);
    const site = [];
    if (now && !offer) site.push(`${held.offer.name} is no longer on offer`);
    if (offer) for (const { id, label } of space.parts) if (offer.facts[id] !== held.offer.facts[id]) site.push(`${label.toLowerCase()}: ${space.label(id, held.offer.facts[id])} when you held it, ${space.label(id, offer.facts[id])} now`);
    const verdict = now && !offer ? "gone" : this.judgeFacts(offer || held.offer, word).verdict;
    return { offer: held.offer.name, offer_id: held.offer.id, reference: held.reference, on: held.on, to_measure: held.to_measure, same_terms: held.same_terms, asked_again: Boolean(now), you_changed: moved, they_changed: site, their_rule_moved: Boolean(now && now.mark !== held.mark), still: verdict, needs_attention: verdict === "no" || verdict === "gone" || site.length > 0 || moved.length > 0 || !held.same_terms };
  }

  /** Drop the record on this page. A real site would also need to be told. */
  dropHold(partnerId) {
    (this.held ||= {})[`${partnerId}:${this.word}`] = null;
    try { this.store?.removeItem(`ff:held:${partnerId}:${this.word}`); } catch { /* nothing stored */ }
    this.changed();
    return { ok: true };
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
