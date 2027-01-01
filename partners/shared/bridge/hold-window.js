// A hold that is agreed on the visitor's meaning instead of on a word. It runs in this
// site's own window. The window shows each thing the visitor means next to what this site
// measured, and the visitor confirms. Nothing measured is promised as if it were.
import { RuleMeaning, fingerprint, NO } from "../kit/meaning-kit.js";
import { SITE, SPACES, WORDS } from "../js/offers.js";
import { CALLERS } from "./callers.js";

const el = (tag, text, className) => { const n = document.createElement(tag); if (text) n.textContent = text; if (className) n.className = className; return n; };

export function holdAction() {
  return {
    name: "hold_on_meaning",
    description: `Hold a room or dish at ${SITE.name} on what the visitor means by a word, given as limits. A window opens on this site, where the visitor checks each limit against what was measured and confirms. Returns a reference, what was agreed and what still has to be measured. Never send names or contact details.`,
    effect: "irreversible",
    availability: "bridge",
    callerOrigins: CALLERS,
    confirmsInWindow: true,
    inputSchema: {
      type: "object", additionalProperties: false, required: ["offer", "word", "terms"],
      properties: {
        offer: { type: "string", enum: SITE.offers.map((o) => o.id), description: "The offer id from list_offers." },
        word: { type: "string", enum: WORDS, description: "The word the limits belong to." },
        terms: { type: "array", minItems: 1, maxItems: 12, description: "The hardest case the visitor accepts, for each part.", items: { type: "object", additionalProperties: false, required: ["part", "upto"], properties: { part: { type: "string", maxLength: 40, description: "Part id." }, upto: { type: "string", maxLength: 40, description: "Level value." } } } },
      },
    },
    execute: start,
  };
}

/** Check the request with this site's facts. Refuse before showing anything. */
export function checkHold(args) {
  const space = SPACES[args.word];
  const offer = SITE.offers.find((o) => o.id === args.offer);
  const way = {};
  for (const { part, upto } of args.terms) {
    const found = space.byId.get(part);
    const value = found?.values.find((v) => String(v) === upto);
    if (value === undefined) return { ok: false, reason: `"${part}: ${upto}" is not a case we know.` };
    way[part] = value;
  }
  const meaning = new RuleMeaning(space, { yes_when: [way] });
  const facts = offer.facts[args.word];
  const rows = Object.keys(way).map((id) => ({ id, label: space.part(id).label, limit: space.promise(id, way[id]), fact: facts[id] === null ? null : space.label(id, facts[id]), ok: facts[id] === null ? null : space.hardness(id, facts[id]) <= space.hardness(id, way[id]) }));
  if (meaning.verdict(space.fill(facts)) === NO) return { ok: false, reason: `${offer.name} does not meet this: ${rows.filter((r) => r.ok === false).map((r) => `${r.label.toLowerCase()} is ${r.fact}`).join(", ")}.` };
  return { ok: true, offer, space, way, rows };
}

function start(args, context) {
  const check = checkHold(args);
  if (!check.ok) return check;
  return new Promise((resolve) => show(check, args, context, resolve));
}

async function show({ offer, way, rows }, args, context, resolve) {
  for (const file of ["../theme.css", "../partner.css"]) { const sheet = el("link"); sheet.rel = "stylesheet"; sheet.href = new URL(file, import.meta.url).href; document.head.append(sheet); }
  document.title = `${SITE.name}: hold on your meaning`;
  const box = el("main", "", "hold");
  let caller = "another site";
  try { caller = new URL(context.callerOrigin).host; } catch { /* keep the plain words */ }
  const heading = el("h1", `Hold the ${offer.name}?`); heading.tabIndex = -1;
  const table = el("table"); const head = el("tr");
  for (const t of ["", "You mean", "We have"]) head.append(el("th", t));
  table.append(head);
  for (const r of rows) { const tr = el("tr"); tr.append(el("th", r.label), el("td", r.limit), el("td", r.fact === null ? "not measured: we will measure it before you come" : r.fact)); table.append(tr); }
  const yes = el("button", "Hold it on this meaning"); const no = el("button", "Cancel", "second");
  const row = el("p"); row.append(yes, " ", no);
  box.append(heading, el("p", `${caller} sent what you mean by "${args.word}". We agree to the table below, not to the word. This is a demo business: nothing is really booked, and no details about you are needed.`), table, row);
  document.body.append(box);
  heading.focus();
  no.addEventListener("click", () => resolve({ ok: false, reason: `You cancelled in ${SITE.name}'s window. Nothing is held.` }), { once: true });
  yes.addEventListener("click", async () => {
    const mark = await fingerprint({ offer: offer.id, word: args.word, yes_when: [way] });
    resolve({ ok: true, reference: `${SITE.id.slice(0, 2).toUpperCase()}-${mark.slice(0, 6).toUpperCase()}`, agreed: rows.map((r) => ({ part: r.label, you_mean: r.limit, we_have: r.fact ?? "not measured" })), to_measure: rows.filter((r) => r.fact === null).map((r) => r.label), terms_sha256: mark, note: "A demo hold. Nothing was really booked." });
  }, { once: true });
}
