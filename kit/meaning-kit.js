// Meaning Kit: compare what two speakers mean by the same word. No dependencies.
//
// The idea. A word such as "accessible" draws a line through a space of concrete cases:
// a 1 cm lip, a 3 cm lip, an 80 cm door, a 70 cm door. Two speakers share a meaning when
// they draw the same line. Every space here is ordered: each part of a case goes from
// easiest to hardest, and nobody accepts a harder case after refusing an easier one.
// That order is what makes the comparison cheap: one answer settles every case beyond it.
//
// Three verdicts, as in Schoenegger et al., "Verifiable Semantics for Agent-to-Agent
// Communication" (arXiv 2602.16424): yes (assent), no (dissent), unsaid (neutral).
//
// Licence: MIT. Copy this one file into any site.

export const YES = "yes";
export const NO = "no";
export const UNSAID = "unsaid";
/** A case nobody has asked this speaker about yet. Only answer-based meanings give it. */
export const UNTESTED = "untested";

const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/** A space of cases: the parts that matter for one word, each ordered easiest first. */
export class Space {
  constructor(data) {
    if (!data || !Array.isArray(data.parts) || !data.parts.length) throw new Error("A space needs parts.");
    this.data = data;
    this.word = data.word;
    this.id = data.id;
    this.parts = data.parts.map((part) => {
      if (!Array.isArray(part.levels) || part.levels.length < 2) throw new Error(`Part ${part.id} needs two or more levels.`);
      const values = part.levels.map((level) => level.v);
      const numeric = values.every((v) => typeof v === "number");
      const rising = numeric ? values[values.length - 1] > values[0] : true;
      for (let i = 1; i < values.length; i += 1) {
        if (values.indexOf(values[i]) !== i) throw new Error(`Part ${part.id} repeats a level.`);
        if (numeric && (values[i] > values[i - 1]) !== rising) throw new Error(`Part ${part.id} is not in order.`);
      }
      return { ...part, values, numeric, rising };
    });
    this.byId = new Map(this.parts.map((part) => [part.id, part]));
  }

  part(id) {
    const part = this.byId.get(id);
    if (!part) throw new Error(`"${this.word}" has no part called ${id}.`);
    return part;
  }

  /** How hard a value is. Numbers between two levels are fine: a door can be 82 cm. */
  hardness(partId, value) {
    const part = this.part(partId);
    if (part.numeric) {
      if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${part.label} needs a number.`);
      return part.rising ? value : -value;
    }
    const index = part.values.indexOf(value);
    if (index < 0) throw new Error(`${part.label} has no level ${value}.`);
    return index;
  }

  isLevel(partId, value) { return this.part(partId).values.includes(value); }

  /** The easiest case of all: everybody should accept it. */
  easiest() { return Object.fromEntries(this.parts.map((part) => [part.id, part.values[0]])); }

  /** Fill the parts a case leaves out with their easiest level. null means "not measured". */
  fill(partial = {}) {
    for (const key of Object.keys(partial)) this.part(key);
    return { ...this.easiest(), ...partial };
  }

  /** True when a is at least as easy as b in every part. */
  easierOrSame(a, b) {
    return this.parts.every(({ id }) => this.hardness(id, a[id]) <= this.hardness(id, b[id]));
  }

  /** The parts in which a case is harder than the easiest case. */
  harderParts(item) {
    return this.parts.filter(({ id, values }) => item[id] !== null && this.hardness(id, item[id]) > this.hardness(id, values[0])).map(({ id }) => id);
  }

  /** How far from the easiest case, in level steps. Used only to pick the mildest case. */
  distance(item) {
    let steps = 0;
    for (const { id, values } of this.parts) {
      const hard = this.hardness(id, item[id]);
      steps += values.filter((v) => this.hardness(id, v) < hard).length / (values.length - 1);
    }
    return steps;
  }

  get size() { return this.parts.reduce((n, part) => n * part.values.length, 1); }

  /** Every case in the space. */
  * cases() {
    const index = new Array(this.parts.length).fill(0);
    for (;;) {
      yield Object.fromEntries(this.parts.map((part, i) => [part.id, part.values[index[i]]]));
      let at = this.parts.length - 1;
      while (at >= 0) {
        index[at] += 1;
        if (index[at] < this.parts[at].values.length) break;
        index[at] = 0;
        at -= 1;
      }
      if (at < 0) return;
    }
  }

  /** Cases that are hard in one part only. A person can picture these and answer. */
  simpleCases() {
    const out = [];
    for (const part of this.parts) for (const value of part.values.slice(1)) out.push(this.fill({ [part.id]: value }));
    return out;
  }

  /** A stable name for a case, such as "door=75" or "easiest". */
  key(item) {
    const parts = this.parts.filter(({ id, values }) => item[id] !== values[0]).map(({ id }) => `${id}=${item[id]}`);
    return parts.join("&") || "easiest";
  }

  /** The case a key names. */
  fromKey(key) {
    if (key === "easiest") return this.easiest();
    const partial = {};
    for (const piece of String(key).split("&")) {
      const at = piece.indexOf("=");
      const part = this.part(piece.slice(0, at));
      const raw = piece.slice(at + 1);
      const value = part.values.find((v) => String(v) === raw);
      if (value === undefined) throw new Error(`${part.label} has no level ${raw}.`);
      partial[part.id] = value;
    }
    return this.fill(partial);
  }

  /** The words for one value, such as "a 75 cm door". */
  words(partId, value) {
    const part = this.part(partId);
    if (value === null || value === undefined) return `${part.label.toLowerCase()}: not measured`;
    const level = part.levels.find((l) => l.v === value);
    if (level) return level.case;
    return (part.template || "{v}").replace("{v}", String(value));
  }

  label(partId, value) {
    if (value === null || value === undefined) return "not measured";
    const part = this.part(partId);
    const level = part.levels.find((l) => l.v === value);
    return level ? level.label : `${value}${part.unit ? ` ${part.unit}` : ""}`;
  }

  /** A limit as a promise: "80 cm at least", "1 cm at most", or the levels it covers. */
  promise(partId, limit) {
    const part = this.part(partId);
    if (part.numeric) return limit === part.values[0] && limit === 0 ? this.label(partId, limit) : `${this.label(partId, limit)} at ${part.rising ? "most" : "least"}`;
    const covered = part.values.filter((v) => this.hardness(partId, v) <= this.hardness(partId, limit)).map((v) => this.label(partId, v));
    return covered.length > 1 ? `${covered.slice(0, -1).join(", ")} or ${covered[covered.length - 1]}` : covered[0];
  }

  /** The words for a whole case, naming only what makes it harder. */
  describe(item) {
    const named = this.parts.filter(({ id, values }) => item[id] !== values[0]).map(({ id }) => this.words(id, item[id]));
    if (!named.length) return this.data.easiest_words || "the easiest case";
    if (named.length === 1) return named[0];
    return `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
  }
}

/**
 * A meaning somebody published as a rule.
 * rule.yes_when is a list of ways to pass. Each way gives, for a part, the hardest value
 * still accepted ({"door": 80}). A part the rule never mentions is unsaid: when a case is
 * harder there, the verdict is "unsaid", not "yes".
 */
export class RuleMeaning {
  constructor(space, rule, info = {}) {
    this.space = space;
    this.kind = "rule";
    this.info = info;
    const ways = Array.isArray(rule?.yes_when) ? rule.yes_when : [rule?.yes_when];
    if (!ways.length || ways.some((way) => !way || typeof way !== "object")) throw new Error("A rule needs yes_when.");
    for (const way of ways) for (const [id, upto] of Object.entries(way)) space.hardness(id, upto);
    this.ways = ways;
  }

  judge(item) {
    let best = null;
    const rank = { [NO]: 0, [UNSAID]: 1, [YES]: 2 };
    for (const way of this.ways) {
      const failed = [];
      const unsaid = [];
      for (const { id, values } of this.space.parts) {
        const value = item[id];
        if (own(way, id)) {
          if (value === null) unsaid.push(id);
          else if (this.space.hardness(id, value) > this.space.hardness(id, way[id])) failed.push(id);
        } else if (value === null || this.space.hardness(id, value) > this.space.hardness(id, values[0])) unsaid.push(id);
      }
      const verdict = failed.length ? NO : unsaid.length ? UNSAID : YES;
      const result = { verdict, failed, unsaid: failed.length ? [] : unsaid };
      if (!best || rank[verdict] > rank[best.verdict]) best = result;
    }
    return best;
  }

  verdict(item) { return this.judge(item).verdict; }

  /** The hardest value accepted in one part when all else is easiest, or null when unsaid. */
  limit(partId) {
    const limits = this.ways.filter((way) => own(way, partId)).map((way) => way[partId]);
    if (!limits.length) return null;
    return limits.reduce((a, b) => (this.space.hardness(partId, a) >= this.space.hardness(partId, b) ? a : b));
  }
}

/**
 * A meaning learned from answers: a visitor's, or a site's whose agent was asked.
 * Each answer spreads by the order of the space: yes to a case is yes to all easier ones,
 * no to a case is no to all harder ones. Everything else stays "untested".
 */
export class AnswerMeaning {
  constructor(space, answers = [], info = {}) {
    this.space = space;
    this.kind = "answers";
    this.info = info;
    this.answers = [];
    this.conflicts = [];
    for (const answer of answers) this.add(answer.case, answer.verdict);
  }

  /** Add an answer. An earlier answer it contradicts is dropped and returned. */
  add(item, verdict) {
    if (![YES, NO, UNSAID].includes(verdict)) throw new Error("An answer is yes, no or unsaid.");
    const full = this.space.fill(item);
    const key = this.space.key(full);
    this.answers = this.answers.filter((a) => a.key !== key);
    const clash = [];
    if (verdict !== UNSAID) {
      this.answers = this.answers.filter((a) => {
        const broken = (verdict === YES && a.verdict === NO && this.space.easierOrSame(a.case, full))
          || (verdict === NO && a.verdict === YES && this.space.easierOrSame(full, a.case));
        if (broken) clash.push(a);
        return !broken;
      });
    }
    this.answers.push({ key, case: full, verdict });
    for (const old of clash) this.conflicts.push({ dropped: old, kept: { key, case: full, verdict } });
    return clash;
  }

  judge(item) {
    const missing = this.space.parts.filter(({ id }) => item[id] === null).map(({ id }) => id);
    // A part nobody measured cannot rescue a case that already fails on another part.
    const known = missing.length ? { ...item, ...Object.fromEntries(missing.map((id) => [id, this.space.part(id).values[0]])) } : item;
    const against = this.answers.find((a) => a.verdict === NO && this.space.easierOrSame(a.case, known));
    if (against) return { verdict: NO, because: against, missing };
    if (missing.length) return { verdict: UNTESTED, missing };
    const support = this.answers.find((a) => a.verdict === YES && this.space.easierOrSame(item, a.case));
    if (support || this.space.key(item) === "easiest") return { verdict: YES, because: support || null, missing };
    const neutral = this.answers.find((a) => a.verdict === UNSAID && a.key === this.space.key(item));
    return { verdict: neutral ? UNSAID : UNTESTED, missing };
  }

  verdict(item) { return this.judge(item).verdict; }

  /** What is settled in one part, all else easiest: the last yes and the first no. */
  bounds(partId) {
    const part = this.space.part(partId);
    let lastYes = null;
    let firstNo = null;
    for (const value of part.values) {
      const verdict = this.verdict(this.space.fill({ [partId]: value }));
      if (verdict === YES) lastYes = value;
      if (verdict === NO && firstNo === null) firstNo = value;
    }
    return { lastYes, firstNo, asked: this.answers.some((a) => this.space.harderParts(a.case).includes(partId)) };
  }

  limit(partId) { const { lastYes, asked } = this.bounds(partId); return asked ? lastYes : null; }

  /** The answers as a publishable rule. Parts never asked about stay out of it. */
  toRule() {
    const way = {};
    for (const { id } of this.space.parts) { const limit = this.limit(id); if (limit !== null) way[id] = limit; }
    return { yes_when: [way] };
  }
}

const mildest = (space, best, item) => {
  if (!best) return item;
  const a = space.harderParts(item).length - space.harderParts(best).length;
  return (a || space.distance(item) - space.distance(best)) < 0 ? item : best;
};

/**
 * Compare what a listener means with what a speaker means, over every case in the space.
 * clash: the speaker says yes, the listener says no. This is the one that hurts.
 * missed: the speaker says no, the listener would have been fine.
 * gap: the listener says no, and the speaker's meaning never covers it.
 */
export function compare(space, listener, speaker) {
  const out = { cases: 0, agree: 0, untested: 0, other: 0, clash: 0, missed: 0, gap: 0, mildestClash: null, mildestMissed: null, mildestGap: null, clashParts: [], gapParts: [] };
  for (const item of space.cases()) {
    out.cases += 1;
    const l = listener.verdict(item);
    const s = speaker.verdict(item);
    if (l === UNTESTED || s === UNTESTED) out.untested += 1;
    else if (l === s) out.agree += 1;
    else if (l === NO && s === YES) { out.clash += 1; out.mildestClash = mildest(space, out.mildestClash, item); }
    else if (l === YES && s === NO) { out.missed += 1; out.mildestMissed = mildest(space, out.mildestMissed, item); }
    else if (l === NO && s === UNSAID) { out.gap += 1; out.mildestGap = mildest(space, out.mildestGap, item); }
    else out.other += 1;
  }
  for (const part of space.parts) {
    for (const value of part.values.slice(1)) {
      const item = space.fill({ [part.id]: value });
      if (listener.verdict(item) !== NO) continue;
      const s = speaker.verdict(item);
      if (s === YES && !out.clashParts.some((c) => c.part === part.id)) out.clashParts.push({ part: part.id, case: item });
      if (s === UNSAID && !out.gapParts.some((c) => c.part === part.id)) out.gapParts.push({ part: part.id, case: item });
    }
  }
  return out;
}

/** The mildest case, part by part, on which two speakers give different verdicts. */
export function splits(space, a, b) {
  const out = [];
  for (const part of space.parts) {
    for (const value of part.values) {
      const item = space.fill({ [part.id]: value });
      const va = a.verdict(item);
      const vb = b.verdict(item);
      if (va !== vb && va !== UNTESTED && vb !== UNTESTED) {
        out.push({ part: part.id, case: item, key: space.key(item), a: va, b: vb, hard: (va === YES && vb === NO) || (va === NO && vb === YES) });
        break;
      }
    }
  }
  return out.sort((x, y) => Number(y.hard) - Number(x.hard));
}

/**
 * The next case worth asking about: the one whose answer settles most of what the
 * speakers disagree on, whichever way it goes. Query by committee over an ordered space.
 */
export function nextQuestion(space, listener, speakers, skipped = new Set()) {
  const open = space.simpleCases().filter((item) => listener.verdict(item) === UNTESTED);
  const weigh = (item) => {
    let yes = 0; let no = 0; let unsaid = 0;
    for (const speaker of speakers) {
      const v = speaker.verdict(item);
      if (v === YES) yes += 1; else if (v === NO) no += 1; else if (v === UNSAID) unsaid += 1;
    }
    return yes * (2 * no + unsaid) + yes + 0.25 * unsaid;
  };
  const weights = open.map(weigh);
  let best = null;
  open.forEach((item, i) => {
    const key = space.key(item);
    if (skipped.has(key) || weights[i] <= 0) return;
    let ifYes = 0; let ifNo = 0;
    open.forEach((other, j) => {
      if (space.easierOrSame(other, item)) ifYes += weights[j];
      if (space.easierOrSame(item, other)) ifNo += weights[j];
    });
    const score = Math.min(ifYes, ifNo) + 0.01 * (ifYes + ifNo);
    if (!best || score > best.score + 1e-9) best = { key, case: item, score, settles: { ifYes, ifNo }, left: open.length };
  });
  return best;
}

/** True when no open simple case could still turn into a clash with any speaker. */
export function settled(space, listener, speakers) {
  return space.simpleCases().every((item) => listener.verdict(item) !== UNTESTED || speakers.every((s) => s.verdict(item) !== YES));
}

/**
 * Cases to put to a site that publishes no rule: where the known speakers split, part by
 * part. At most `most` of them, spread over the parts.
 */
export function probes(space, speakers, most = 8) {
  const byPart = space.parts.map((part) => {
    const ranked = part.values.slice(1).map((value) => {
      const item = space.fill({ [part.id]: value });
      const verdicts = speakers.map((s) => s.verdict(item));
      const yes = verdicts.filter((v) => v === YES).length;
      const no = verdicts.filter((v) => v === NO).length;
      return { item, score: yes * no + 0.1 * Math.min(yes, 1) };
    });
    return ranked.sort((a, b) => b.score - a.score);
  });
  const picked = [];
  for (let round = 0; picked.length < most && round < 12; round += 1) {
    for (const ranked of byPart) if (ranked[round] && picked.length < most) picked.push(ranked[round].item);
  }
  const order = new Map(space.parts.map((part, i) => [part.id, i]));
  return picked.sort((a, b) => order.get(space.harderParts(a)[0]) - order.get(space.harderParts(b)[0]) || space.distance(a) - space.distance(b));
}

/**
 * One-sided Wilson upper bound on a disagreement rate: c conflicts in k compared answers.
 * The certification rule of arXiv 2602.16424, equation 1.
 */
export function wilsonUpper(conflicts, compared, z = 1.6448536269514722) {
  if (!Number.isInteger(compared) || compared < 1) return 1;
  const p = conflicts / compared;
  const z2 = z * z;
  return Math.min(1, (p + z2 / (2 * compared) + z * Math.sqrt((p * (1 - p)) / compared + z2 / (4 * compared * compared))) / (1 + z2 / compared));
}

/** How many clean random answers that rule needs before it certifies at rate tau. */
export function answersToCertify(tau, z = 1.6448536269514722) {
  let k = 1;
  while (wilsonUpper(0, k, z) > tau) k += 1;
  return k;
}

/** Does a site's code do what its published rule says? Compares verdicts case by case. */
export function auditAnswers(space, rule, answers) {
  const wrong = [];
  for (const { key, verdict } of answers) {
    const item = space.fromKey(key);
    const expected = rule.verdict(item);
    if (expected !== verdict) wrong.push({ key, case: item, published: expected, answered: verdict });
  }
  return { checked: answers.length, wrong, bound: wilsonUpper(wrong.length, answers.length) };
}

/** SHA-256 of a meaning, over sorted keys, so a later visit can tell that it changed. */
export async function fingerprint(rule) {
  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  const bytes = new TextEncoder().encode(JSON.stringify(sorted(rule)));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Read a site's meanings.json for one word. */
export function readMeaning(space, doc, word = space.word) {
  const entry = doc?.words?.[word];
  if (!entry) return null;
  if (entry.space !== space.id) throw new Error(`This meaning uses the space ${entry.space}, not ${space.id}.`);
  return new RuleMeaning(space, { yes_when: entry.yes_when }, { ...entry, site: doc.site });
}

/**
 * Two ready-made read actions for an open agentic website. In bridge/bridge-actions.js:
 *   import { meaningActions } from "../kit/meaning-kit.js";
 *   export async function registerActions(actions) {
 *     for (const action of await meaningActions(new URL("../meanings.json", import.meta.url))) actions.register(action);
 *   }
 * `judge` is optional: pass the function your own pages use, so that callers test your
 * code and not only your published rule.
 */
export async function meaningActions(url, { judge = null, availability = "bridge", callerOrigins = ["*"] } = {}) {
  const doc = await (await fetch(url)).json();
  const words = Object.keys(doc.words);
  const spaces = {};
  for (const word of words) spaces[word] = new Space(await (await fetch(new URL(doc.words[word].space_url, url))).json());
  const common = { effect: "read", availability, callerOrigins };
  const word = { type: "string", enum: words, description: "The word to ask about." };
  return [
    {
      ...common,
      name: "get_meaning",
      description: `What ${doc.site} means by a word, as a rule: for each part, the hardest case it still calls yes. Call it before relying on the words ${words.join(", ")}.`,
      inputSchema: { type: "object", additionalProperties: false, required: ["word"], properties: { word } },
      execute: ({ word: w }) => ({ site: doc.site, word: w, ...doc.words[w] }),
    },
    {
      ...common,
      name: "judge_cases",
      description: `Ask ${doc.site}'s own code whether it would use a word for concrete cases. Cases are keys such as "door=75" or "lip=2&door=80". Returns yes, no or unsaid for each.`,
      inputSchema: {
        type: "object", additionalProperties: false, required: ["word", "cases"],
        properties: { word, cases: { type: "array", minItems: 1, maxItems: 60, items: { type: "string", maxLength: 200 }, description: "Case keys." } },
      },
      execute: ({ word: w, cases }) => {
        const space = spaces[w];
        const meaning = readMeaning(space, doc, w);
        return { site: doc.site, word: w, answers: cases.map((key) => { const item = space.fromKey(key); return { key, verdict: judge ? judge(w, item, space) : meaning.verdict(item) }; }) };
      },
    },
  ];
}
