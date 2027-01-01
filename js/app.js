// Draws the page from the board's state, and sends every click to the board.
import { Board, WORDS, YES, NO, UNSAID, UNTESTED } from "./board.js";
import * as KIT from "../kit/meaning-kit.js";
import { selfCheck } from "./self-check.js";
import { drawCase } from "./scenes.js";
import { PARTNERS } from "../site.config.js";

const { RuleMeaning, splits } = KIT;

const $ = (id) => document.getElementById(id);
/** Make an element. Text is always set as text, never as HTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "on") for (const [type, fn] of Object.entries(value)) node.addEventListener(type, fn);
    else if (key === "data") for (const [name, v] of Object.entries(value)) node.dataset[name] = v;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
/** Our own drawings: fixed SVG and numbers from the space files. */
function drawing(space, item, options) {
  const holder = document.createElement("div");
  holder.innerHTML = drawCase(space, item, options);
  return holder.firstElementChild;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

export class App {
  static page = null;
  static busy = {};
  static errors = {};
  static maker = {};
  static chatShown = false;

  static async start() {
    let store = null;
    try { store = window.localStorage; } catch { /* blocked: answers last until the tab closes */ }
    const board = new Board({ partners: PARTNERS, store, askConsent: App.consent });
    App.page = await board.load(async (word) => (await fetch(new URL(`../spaces/${word}.json`, import.meta.url))).json());
    board.openHash(location.hash);
    board.listeners.add(App.render);
    window.addEventListener("hashchange", () => board.openHash(location.hash));
    // Another tab of this page changed the answers: both tabs show the same ones.
    window.addEventListener("storage", (e) => { if (e.key?.startsWith("ff:") && WORDS.includes(e.key.slice(3))) board.reload(e.key.slice(3)); });
    $("forget").addEventListener("click", App.confirmForget);
    $("maker-save").addEventListener("click", App.saveMaker);
    $("self-check-run").addEventListener("click", App.testPage);
    setTimeout(App.chatSettled, 20000);
    App.render();
    return App.page;
  }

  /**
   * The form for site owners waits for the chat. On a slow line its name field used to come
   * first, and a visitor's tool that looks for the message box typed into it.
   */
  static chatSettled() {
    if (App.chatShown) return;
    App.chatShown = true;
    if (App.page) App.renderMaker(App.page);
  }

  /** Redraw, and keep what the visitor is looking at in place when content above it grows. */
  static render() {
    const middle = window.innerHeight / 2;
    const anchor = [...document.querySelectorAll("main > section")].find((s) => { const r = s.getBoundingClientRect(); return r.top <= middle && r.bottom >= middle; });
    const before = anchor?.getBoundingClientRect().top;
    App.draw();
    const moved = anchor ? anchor.getBoundingClientRect().top - before : 0;
    if (Math.abs(moved) > 1 && window.scrollY > 0) window.scrollBy({ top: moved, behavior: "instant" });
  }

  static draw() {
    const board = App.page;
    const { space } = board;
    document.title = `${cap(board.word)}: False Friends`;
    const [before, word, after, second] = space.data.headline;
    $("headline").replaceChildren(el("span", {}, before, el("span", { class: "whole" }, word), after.trim()), " ", el("span", {}, second));
    $("words").replaceChildren(...WORDS.map((word) => el("button", { type: "button", "aria-pressed": String(word === board.word), on: { click: () => { board.openWord(word); history.replaceState(null, "", `#${word}`); } } }, word)));
    App.renderEntry(board);
    App.renderQuestion(board);
    App.renderTapes(board);
    App.renderLimits(board);
    App.renderBreaks(board);
    App.renderSites(board);
    App.renderMaker(board);
  }

  static renderEntry(board) {
    const { space } = board;
    $("entry-head").replaceChildren(el("strong", {}, board.word), el("span", {}, `${space.data.part_of_speech}. In their own numbers:`));
    const senses = board.voices.map((v) => el("li", {},
      el("span", { class: "who" }, `${v.name}. `), v.says || v.meaning.info.says,
      el("span", { class: "src" }, v.type === "heard" ? `Heard, not published. ${v.contradictions.join(" ")}` : el("a", { href: v.source, target: "_blank", rel: "noopener" }, v.book), v.type === "rulebook" ? `, ${v.where}` : "")));
    for (const p of board.partners.filter((x) => x.words.includes(board.word) && !board.voices.some((v) => v.id === x.id))) {
      senses.push(el("li", {}, el("span", { class: "who" }, `${p.name}. `), `${p.what}. Its site says "${board.word}". What does it mean by that?`, el("div", { class: "ask-site" }, el("button", { type: "button", class: "button", on: { click: () => App.ask(p.id) } }, `Ask ${p.name}`))));
    }
    const limits = board.myLimits().filter((r) => r.asked);
    senses.push(el("li", { class: "you" }, el("span", { class: "who" }, "You. "), limits.length ? `${cap(list(limits.map((r) => App.limitWords(r))))}.` : "Not written yet. Your answers write it."));
    $("senses").replaceChildren(...senses);
  }

  static limitWords(row) {
    const name = row.label.toLowerCase();
    if (row.yes && row.no) return `${name}: ${row.yes} yes, ${row.no} no`;
    if (row.yes) return `${name}: ${row.yes} is fine`;
    return `${name}: not ${row.no}`;
  }

  static renderQuestion(board) {
    const { space } = board;
    const q = board.question();
    const box = $("question");
    if (board.incoming?.word === board.word) { box.replaceChildren(App.linkChoice(board)); return; }
    if (q) {
      const say = (verdict) => () => { const focus = document.activeElement?.closest("#question"); board.answer(q.key, verdict); if (focus) box.querySelector("button")?.focus({ preventScroll: true }); };
      box.replaceChildren(drawing(space, q.case), el("div", { class: "text" },
        el("p", { class: "case" }, `${cap(q.words)}.`),
        el("p", {}, q.silent ? `Nobody here says a word about this, so nobody will warn you. ${space.data.ask}` : space.data.ask),
        el("div", { class: "answers" }, el("button", { type: "button", class: "button main", on: { click: say(YES) } }, "Yes"), el("button", { type: "button", class: "button main", on: { click: say(NO) } }, "No"), el("button", { type: "button", class: "plain", on: { click: () => board.skip(q.key) } }, "Not sure")),
        board.replaced.length ? el("p", { class: "small" }, `Your last answer replaced an earlier one: ${list(board.replaced.map((r) => `${r.verdict} to ${space.describe(r.case)}`))}.`) : null,
        el("p", { class: "small" }, q.answered ? `${q.answered} answered. ` : `Answer as ${space.data.listener}, or for somebody you know. `, q.answered ? el("button", { type: "button", class: "plain", on: { click: () => board.undo() } }, "Take back the last answer") : ""), App.putBack(board)));
      return;
    }
    const broken = board.results().filter((r) => r.clashParts.length);
    const worst = broken.sort((a, b) => b.clashParts.length - a.clashParts.length)[0];
    box.replaceChildren(worst ? drawing(space, worst.clashParts[0].case) : drawing(space, space.easiest()), el("div", { class: "text" },
      el("p", { class: "done" }, broken.length ? `${broken.length} of ${board.voices.length} use the word for something you would refuse.` : `Nobody here says ${board.word} where you would say no.`),
      el("p", {}, broken.length ? "Below: the exact case for each one, and the question to ask instead." : "That holds for the cases you answered, one part at a time."),
      el("div", { class: "answers" }, el("a", { class: "button main", href: "#breaks-title" }, "See what to ask"), el("button", { type: "button", class: "plain", on: { click: () => board.undo() } }, "Take back the last answer")),
      App.combined(board), App.putBack(board)));
  }

  /** Every limit is fine alone. Ask once about all of them in one room or dish. */
  static combined(board) {
    const { space } = board;
    const t = board.together();
    if (t.status === "none" || t.skipped) return null;
    const pictures = el("div", { class: "combo" }, ...t.parts.map((part) => drawing(space, t.case, { part })));
    if (t.status === "fine") return el("div", { class: "combined" }, el("p", {}, `You also said yes to all your limits in one ${space.data.thing}.`));
    if (t.status === "clash") return el("div", { class: "combined" }, el("p", { class: "ask-combined" }, "Not these together"), pictures, el("p", {}, `${cap(space.describe(t.case))}. Each one alone is fine for you, so say it to the place: the word will not.`));
    const q = board.extraQuestion();
    const say = (verdict) => () => { board.answer(q.key, verdict); $("question").querySelector(".combined button")?.focus({ preventScroll: true }); };
    return el("div", { class: "combined" }, el("p", { class: "ask-combined" }, q.ask), pictures, el("p", {}, `${cap(q.words)}.`),
      el("div", { class: "answers" }, el("button", { type: "button", class: "button", on: { click: say(YES) } }, "Yes, together"), el("button", { type: "button", class: "button", on: { click: say(NO) } }, "Not together"), el("button", { type: "button", class: "plain", on: { click: () => board.skip(q.key) } }, "Skip this")));
  }

  /** A link brought somebody's answers, and there are some here already. Never overwrite them. */
  static linkChoice(board) {
    const n = board.incoming.meaning.answers.length;
    const take = (choice) => ({ click: () => { board.takeLink(choice); history.replaceState(null, "", `#${board.word}`); } });
    return el("div", { class: "text" },
      el("p", { class: "done" }, "This link brings somebody's answers."),
      el("p", {}, `It has ${n} answer${n === 1 ? "" : "s"} about "${board.word}", and you have ${board.me.answers.length} of your own. Going together? Combine them: the page then says yes only where both of you do.`),
      el("div", { class: "answers" }, el("button", { type: "button", class: "button main", on: take("combine") }, "Combine with mine"), el("button", { type: "button", class: "button", on: take("use") }, "Use theirs instead"), el("button", { type: "button", class: "plain", on: take("keep") }, "Keep only mine")));
  }

  static putBack(board) {
    const old = board.before[board.word];
    return old ? el("p", { class: "small" }, old.how === "combine" ? "These are the answers of two people. A case is a yes only where both said yes. " : "These answers came from a link. ", el("button", { type: "button", class: "plain", on: { click: () => board.putBack() } }, "Put my own back")) : null;
  }

  static renderLimits(board) {
    const { space } = board;
    const rows = [{ name: "You", you: true, meaning: board.me }, ...board.voices];
    const head = el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Who"), ...space.parts.map((p) => el("th", { scope: "col" }, p.label))));
    const body = el("tbody", {}, ...rows.map((row) => el("tr", {}, el("th", { scope: "row" }, row.name), ...space.parts.map((part) => App.limitCell(board, row, part)))));
    $("limits").replaceChildren(el("caption", { class: "hidden-text" }, `The hardest case each one still calls ${board.word}`), head, body);
  }

  /** Where everybody stops in one part, as positions along its levels. */
  static stops(board, part) {
    const { space } = board;
    const at = (meaning) => part.values.map((v) => meaning.verdict(space.fill({ [part.id]: v })));
    const mine = at(board.me); const asked = board.me.bounds(part.id).asked;
    const you = asked ? mine.lastIndexOf(YES) : null;
    const refused = mine.indexOf(NO);
    const voices = board.voices.map((v) => { const list = at(v.meaning); return { name: v.name, stop: list.lastIndexOf(YES), silent: list.slice(1).every((x) => x === UNSAID || x === UNTESTED) }; });
    const spoken = voices.filter((v) => !v.silent);
    const furthest = Math.max(0, you ?? 0, ...spoken.map((v) => v.stop));
    return { you, refused, furthest, flags: part.values.map((_, i) => spoken.filter((v) => v.stop === i).map((v) => v.name)), silent: voices.filter((v) => v.silent).map((v) => v.name) };
  }

  /** One tape: it runs as far as anybody lets it, and turns to hazard stripes past your own stop. */
  static tape(board, part, { across = false, now = null } = {}) {
    const { space } = board;
    const s = App.stops(board, part);
    const reach = Math.max(s.furthest, now ?? 0);
    const strip = el("div", { class: "strip" }, ...part.values.map((value, i) => el("span", { class: [i > s.furthest ? "beyond" : "", s.refused >= 0 && i >= s.refused && i <= s.furthest ? "danger" : "", s.you !== null && i <= s.you ? "mine" : "", i === now ? "now" : "", i === s.furthest ? "end" : ""].join(" ").trim() }, el("b", {}, space.label(part.id, value)))));
    const flags = part.values.flatMap((_, i) => {
      const names = s.flags[i]; const you = s.you === i;
      if (!names.length && !you) return [];
      return [el("div", { class: `flag${s.refused >= 0 && i >= s.refused ? " past" : ""}`, style: `--at:${i + 1}` }, you ? el("strong", { class: "me" }, "You") : null, names.length ? el("span", {}, list(names)) : null)];
    });
    return el("div", { class: `tape ${across ? "across" : "down"}`, style: `--n:${part.values.length};--reach:${reach + 1}` },
      el("div", { class: "case-end" }, part.label), el("div", { class: "run" }, strip, ...flags),
      s.silent.length ? el("p", { class: "silent" }, `${s.silent.length === board.voices.length ? "Nobody here mentions it" : `${list(s.silent)} never mention${s.silent.length > 1 ? "" : "s"} it`}.`) : null);
  }

  static renderTapes(board) {
    const { space } = board;
    const q = board.question();
    const part = q ? space.part(space.harderParts(q.case)[0]) : space.part((board.breaks()[0] || { part: space.parts[0].id }).part);
    $("ground").replaceChildren(App.tape(board, part, { across: true, now: q ? part.values.indexOf(q.case[part.id]) : null }));
    $("tapes").replaceChildren(...space.parts.map((p) => App.tape(board, p)));
    $("tapes").style.setProperty("--parts", space.parts.length);
  }

  static limitCell(board, row, part) {
    const { space } = board;
    let lastYes = null; let unsaid = false; let clash = null; let gap = false; let untested = 0;
    for (const value of part.values) {
      const item = space.fill({ [part.id]: value });
      const verdict = row.meaning.verdict(item);
      const mine = board.me.verdict(item);
      if (verdict === YES) lastYes = value;
      if (verdict === UNSAID) unsaid = true;
      if (verdict === UNTESTED) untested += 1;
      if (!row.you && mine === NO && verdict === YES) clash ??= value;
      if (!row.you && mine === NO && verdict === UNSAID) gap = true;
    }
    const label = lastYes === null ? "" : space.label(part.id, lastYes);
    let words;
    if (row.you) words = untested === part.values.length - 1 ? "not asked yet" : lastYes === part.values[part.values.length - 1] ? `yes, even ${label}` : `yes to ${label}`;
    else if (unsaid) words = gap ? "never mentioned: ask" : "never mentioned";
    else if (clash !== null) words = `yes to ${label}, you say no`;
    else words = lastYes === part.values[part.values.length - 1] ? `yes, even ${label}` : `yes to ${label}`;
    return el("td", {}, words);
  }

  static renderBreaks(board) {
    const { space } = board;
    const breaks = board.breaks();
    const answered = board.me.answers.length;
    $("breaks-intro").textContent = !answered ? "Answer a few questions at the top. Each conflict shows up here, with a question that gets a useful answer."
      : breaks.length ? "Each picture is the mildest case where the word lets you down."
        : `So far nobody here says ${board.word} where you would say no.`;
    $("breaks").replaceChildren(...breaks.map((item) => {
      const words = space.describe(item.case);
      const said = item.kind === "silent" ? `Nobody here mentions the ${space.part(item.part).label.toLowerCase()}. You refuse ${words}.`
        : `${cap(list(item.who))} ${item.who.length > 1 ? "say" : "says"} ${board.word} for ${words}. You would not.`;
      return el("li", {}, drawing(space, item.case), el("div", { class: "what" },
        el("p", { class: "said" }, said),
        el("p", { class: "instead" }, `“${board.askInstead(item.part)}”`),
        ...item.later.map((l) => el("p", { class: "also" }, `${cap(l.who)} says it from ${space.describe(l.case)} on.`))));
    }));
    const note = board.note();
    $("note").replaceChildren(...(note ? [
      el("h3", {}, "Send your meaning, not the word"),
      el("p", {}, "For any email or chat, with or without an agent."),
      el("pre", {}, note),
      el("div", { class: "row" },
        el("button", { type: "button", class: "button main", on: { click: () => App.copy(note, "Message copied.") } }, "Copy the message"),
        el("button", { type: "button", class: "button", on: { click: () => App.copy(`${location.origin}${location.pathname}${board.shareHash()}`, "Link copied. Your answers are after the # sign.") } }, "Copy a link with my answers"),
        el("button", { type: "button", class: "button", on: { click: () => App.download("my-meaning.json", board.myDocument()) } }, "Download for an agent"),
        el("span", { class: "toast", id: "copy-note", role: "status" })),
    ] : []));
  }

  static async copy(text, done) {
    const say = (t) => { const n = $("copy-note"); if (n) n.textContent = t; };
    try { await navigator.clipboard.writeText(text); say(done); } catch { say("The browser did not allow copying. Select the text and copy it."); }
  }

  static download(name, data) {
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: "application/json" }));
    el("a", { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // ---- other sites ----

  /** Run one question to a site. Errors and progress belong to the site and the word. */
  static async run(id, job) {
    const at = `${id}:${App.page.word}`;
    if (App.busy[at]) return;
    App.busy[at] = true; App.errors[at] = ""; App.render();
    try {
      const result = await job();
      if (!result.ok) App.errors[at] = result.reason;
    } catch (error) { App.errors[at] = `No answer: ${error.message}`; }
    App.busy[at] = false; App.render();
  }

  static ask(id) { return App.run(id, () => App.page.askPartner(id)); }

  static surprise(id) { return App.run(id, () => App.page.surprisePartner(id)); }

  static async hold(partnerId, offerId) {
    const at = `${partnerId}:${App.page.word}`;
    App.errors[at] = "";
    try {
      const result = await App.page.hold(partnerId, offerId);
      if (!result.ok) App.errors[at] = result.reason;
    } catch (error) { App.errors[at] = error.message; }
    App.render();
  }

  static renderSites(board) {
    const here = board.partners.filter((p) => p.words.includes(board.word));
    $("site-list").replaceChildren(...here.map((p) => App.siteBox(board, p)), ...(here.length ? [] : [el("p", {}, "No demo business uses this word.")]));
  }

  static siteBox(board, p) {
    const view = board.partnerView(p);
    const state = board.partnerState[p.id];
    const at = `${p.id}:${board.word}`;
    const { space } = board;
    const box = el("article", { class: "site-box", "aria-label": p.name }, el("header", {}, el("h3", {}, p.name), el("a", { href: p.page, target: "_blank", rel: "noopener" }, "Open its own site")));
    if (!view.asked) {
      box.append(el("p", {}, `${p.what}. It calls every ${p.thing} below ${board.word}. Ask its code what that covers.`), el("div", { class: "row" }, el("button", { type: "button", class: "button main", disabled: App.busy[at], on: { click: () => App.ask(p.id) } }, App.busy[at] ? "Asking…" : `Ask ${p.name}`)));
    } else {
      const { audit, surprise } = state.words[board.word];
      box.append(el("p", {}, el("strong", {}, "It means: "), view.says));
      box.append(el("p", { class: "small" }, view.its_rule_in_numbers ? `Its rule in numbers: ${view.its_rule_in_numbers}.` : "Its rule sets no numbers.", view.promises_nothing_about.length ? ` It promises nothing about: ${list(view.promises_nothing_about)}.` : ""));
      const broken = audit.wrong.reduce((best, w) => (!best || space.harderParts(w.case).length < space.harderParts(best.case).length ? w : best), null);
      box.append(broken ? el("p", {}, el("strong", {}, "Its code breaks its promise. "), `Its published rule says ${App.verdictWord(broken.published)} to ${space.describe(broken.case)}. Its code said ${App.verdictWord(broken.answered)}. They disagree on ${audit.wrong.length} of ${audit.checked} test cases, so ask before you rely on the label.`)
        : audit.kept ? el("p", {}, `Its own code gave the same verdict as its published rule on all ${audit.checked} test cases.`)
          : el("p", {}, el("strong", {}, "Its code did not answer every question. "), `It left out ${audit.unanswered.length} of ${audit.asked} test cases, so nothing is confirmed.`));
      box.append(App.surpriseResult(board, p, surprise, App.busy[at]));
      if (view.changed_since_last_visit) box.append(el("p", {}, el("strong", {}, `It moved its line ${view.changed_since_last_visit.when}. `), view.changed_since_last_visit.cases.map((c) => `${cap(c.case)}: it said ${App.verdictWord(c.before)}, and now says ${App.verdictWord(c.now)}.`).join(" ")));
      box.append(App.offerTable(board, p, view));
    }
    if (view.held) box.append(App.heldBox(board, p, view.held, App.busy[at]));
    if (App.errors[at]) box.append(el("p", { role: "alert" }, App.errors[at]));
    return box;
  }

  static surpriseResult(board, p, s, busy) {
    const { space } = board;
    const again = (label) => el("button", { type: "button", class: "button", disabled: busy, on: { click: () => App.surprise(p.id) } }, busy ? "Checking…" : label);
    if (!s) return el("div", { class: "surprise" }, el("p", {}, "Everybody sends those same cases, so a site could learn them by heart. Your browser can draw new ones now."), again("Run a surprise check"));
    const lines = [];
    if (s.wrong.length) { const w = s.wrong[0]; lines.push(`It broke its published rule on ${s.wrong.length} of ${s.fresh} random cases. The mildest: ${space.describe(w.case)}. The rule says ${App.verdictWord(w.published)}, the code said ${App.verdictWord(w.answered)}.`); }
    if (s.changed.length) lines.push(`It changed its answer on ${s.changed.length} of ${s.echoes} repeated cases, such as ${space.describe(s.changed[0].case)}: first ${App.verdictWord(s.changed[0].before)}, then ${App.verdictWord(s.changed[0].now)}.`);
    if (s.order) lines.push(`It contradicts itself: ${App.verdictWord(s.order.hardVerdict)} to ${space.describe(s.order.hard)}, but ${App.verdictWord(s.order.easyVerdict)} to ${space.describe(s.order.easy)}, which is easier.`);
    if (s.unanswered.length) lines.push(`It left ${s.unanswered.length} cases without an answer.`);
    return el("div", { class: "surprise" }, el("p", {}, el("strong", {}, s.kept ? "It passed the surprise check. " : "It failed the surprise check. "), s.kept ? `On ${s.fresh} cases drawn at random by your browser its code kept to its rule, and ${s.echoes} earlier cases in another spelling got the same answers. At most ${Math.ceil(s.bound * 100)}% of cases like these could still break the rule (95% sure).` : lines.join(" ")), again("Draw new cases"));
  }

  /** A hold is a promise about numbers. Say what has moved on either side since. */
  static heldBox(board, p, held, busy) {
    const box = el("div", { class: "held" }, el("p", {}, `${held.offer} is held on your meaning. Reference ${held.reference}. ${held.to_measure.length ? `They will measure first: ${list(held.to_measure.map((m) => m.toLowerCase()))}.` : ""}`));
    if (!held.same_terms) box.append(el("p", {}, el("strong", {}, "Check this hold. "), `${p.name} confirmed other terms than the ones you sent.`));
    if (held.you_changed.length) box.append(el("p", {}, el("strong", {}, "You have changed your mind since. "), `${held.you_changed.map(cap).join(". ")}.`));
    if (held.they_changed.length) box.append(el("p", {}, el("strong", {}, "They have changed something since. "), `${held.they_changed.map(cap).join(". ")}.`));
    if (held.still === "no") box.append(el("p", {}, el("strong", {}, "It no longer fits what you mean. "), "Ask them for another one."));
    box.append(el("div", { class: "row" }, el("button", { type: "button", class: "button", disabled: busy, on: { click: () => App.ask(p.id) } }, busy ? "Checking…" : "Check it again before you go"), el("button", { type: "button", class: "plain", on: { click: () => board.dropHold(p.id) } }, "Remove this record")));
    return box;
  }

  static verdictWord(v) { return v === YES ? "yes" : v === NO ? "no" : "nothing"; }

  static offerTable(board, p, view) {
    const { space } = board;
    const answered = board.me.answers.length > 0;
    const words = { fits: "Every part fits", no: "Not for you", ask: "Ask first", unknown: "You have not said" };
    const body = view.offers.map((offer) => {
      const { facts } = board.partnerState[p.id].words[board.word].offers.find((o) => o.id === offer.id);
      const cells = space.parts.map((part, i) => {
        const fact = offer.facts[i];
        const bad = offer.fails.some((f) => f.startsWith(`${part.label}:`)) || (offer.fails_together.length > 0 && offer.fails_together.includes(space.words(part.id, facts[part.id])));
        return el("td", { class: bad ? "hit" : fact.value === "not measured" ? "blank" : "", data: { part: part.label } }, fact.value);
      });
      const open = offer.you_were_not_asked_about[0];
      const openPart = open && space.parts.find((x) => open.startsWith(`${x.label}:`));
      const action = el("td", { data: { part: "For you" } });
      if (!answered) action.append("Answer the questions first");
      else {
        action.append(el("span", { class: `verdict ${offer.verdict}` }, words[offer.verdict]));
        if (offer.verdict === "no") action.append(offer.fails.length ? offer.fails.join(", ") : `${cap(list(offer.fails_together))} together`);
        if (offer.verdict === "ask") action.append(`Nobody measured: ${list(offer.not_measured.map((m) => m.toLowerCase()))}. `);
        if (offer.cannot_be_right.length) action.append(el("span", { class: "also" }, `Cannot be right: ${offer.cannot_be_right.join(", ")}.`));
        if (offer.verdict !== "no" && offer.on_the_line.length) action.append(el("span", { class: "also" }, `On the line, ${offer.on_the_line.join("; ")}. Ask them to measure again.`));
        if (offer.verdict === "unknown") action.append(`${open}. `, App.quickAnswer(board, p, offer, openPart));
        if (["fits", "ask"].includes(offer.verdict)) action.append(el("div", {}, el("button", { type: "button", class: "button", on: { click: () => App.hold(p.id, offer.id) } }, "Hold it on my meaning")));
        if (offer.all_at_once === "not asked") action.append(el("span", { class: "also" }, "You said yes to each part, not yet to all of them together."), el("span", { class: "row" }, el("button", { type: "button", class: "plain", on: { click: () => board.answer(offer.case_key, YES) } }, "Fine together"), el("button", { type: "button", class: "plain", on: { click: () => board.answer(offer.case_key, NO) } }, "Not together")));
        if (offer.all_at_once === "yes" && board.space.harderParts(facts).length > 1) action.append(el("span", { class: "also" }, "Also all together."));
      }
      if (offer.label_breaks_their_rule) action.append(el("span", { class: "also" }, `They label it ${board.word}. Their own rule says no.`));
      return el("tr", {}, el("th", { scope: "row" }, offer.name), ...cells, action);
    });
    return el("table", { class: "facts" }, el("caption", { class: "hidden-text" }, `What ${p.name} calls ${board.word}, read by your meaning`), el("thead", {}, el("tr", {}, el("th", { scope: "col" }, cap(p.thing)), ...space.parts.map((part) => el("th", { scope: "col" }, part.label)), el("th", { scope: "col" }, "For you"))), el("tbody", {}, ...body));
  }

  /** The real room has something you were never asked about, so ask about exactly that value. */
  static quickAnswer(board, p, offer, part) {
    const { facts } = board.partnerState[p.id].words[board.word].offers.find((o) => o.id === offer.id);
    const key = board.space.key(board.space.fill({ [part.id]: facts[part.id] }));
    return el("span", { class: "row" }, el("button", { type: "button", class: "button", on: { click: () => board.answer(key, YES) } }, "Fine"), el("button", { type: "button", class: "button", on: { click: () => board.answer(key, NO) } }, "Not fine"));
  }

  // ---- questions to you ----

  static dialog(title, lines, yes, no) {
    return new Promise((resolve) => {
      const box = $("consent");
      const heading = el("h2", { id: "consent-title", tabindex: "-1", autofocus: true }, title);
      let answer = false;
      box.replaceChildren(heading, ...lines.map((t) => el("p", {}, t)), el("div", { class: "row" }, el("button", { type: "button", class: "button main", on: { click: () => { answer = true; box.close(); } } }, yes), el("button", { type: "button", class: "button", on: { click: () => box.close() } }, no)));
      box.addEventListener("close", () => resolve(answer), { once: true });
      box.showModal();
    });
  }

  static consent({ name, host, word, cases, surprise }) {
    if (surprise) return App.dialog(`Surprise check on ${name}?`, [`Your browser has just drawn ${cases} new cases for "${word}". This page will load ${name}'s files from ${host} again and run its code on them in a hidden frame.`, "It does not send your answers."], "Run it", "Don't run it");
    return App.dialog(`Contact ${name}?`, [`This page will load ${name}'s public files from ${host} and run its own code in a hidden frame.`, `It sends the word "${word}" and ${cases} made-up cases. It does not send your answers.`], "Ask them", "Don't ask");
  }

  static async confirmForget() {
    const n = App.page.me.answers.length;
    if (!n) return;
    if (await App.dialog("Clear your answers?", [`This removes ${n} answer${n === 1 ? "" : "s"} about "${App.page.word}" from this browser. It cannot be undone.`], "Clear them", "Keep them")) App.page.forget();
  }

  // ---- for site owners ----

  static renderMaker(board) {
    if (!App.chatShown) return;
    const { space } = board;
    const state = (App.maker[board.word] ||= { site: "Your site", limits: Object.fromEntries(space.parts.map((p) => [p.id, ""])) });
    const form = $("maker");
    if (form.dataset.word === board.word) return App.updateMaker(board);
    form.dataset.word = board.word;
    form.replaceChildren(el("fieldset", {}, el("legend", { class: "hidden-text" }, `What your site means by ${board.word}`),
      el("label", {}, "Your site's name", el("input", { type: "text", maxlength: "60", value: state.site, on: { input: (e) => { state.site = e.target.value; App.updateMaker(App.page); } } })),
      ...space.parts.map((part) => el("label", {}, `${part.label}: you still say ${board.word} up to`, App.makerSelect(part, state)))));
    return App.updateMaker(board);
  }

  static makerSelect(part, state) {
    const select = el("select", { on: { change: (e) => { state.limits[part.id] = e.target.value; App.updateMaker(App.page); } } }, el("option", { value: "" }, "we don't promise anything here"), ...part.levels.map((l) => el("option", { value: String(l.v) }, l.label)));
    select.value = state.limits[part.id];
    return select;
  }

  static makerDocument(board) {
    const { space } = board;
    const state = App.maker[board.word];
    const way = {};
    for (const part of space.parts) if (state.limits[part.id] !== "") way[part.id] = part.values.find((v) => String(v) === state.limits[part.id]);
    return { format: "meanings/0.1", site: state.site || "Your site", words: { [board.word]: { space: space.id, space_url: new URL(`../spaces/${board.word}.json`, import.meta.url).href, since: new Date().toISOString().slice(0, 10), says: App.sayRule(space, way), yes_when: [way] } } };
  }

  static sayRule(space, way) {
    const ids = Object.keys(way);
    if (!ids.length) return "No promise yet.";
    return `${cap(list(ids.map((id) => `${space.part(id).label.toLowerCase()} ${space.promise(id, way[id])}`)))}.`;
  }

  static updateMaker(board) {
    const { space } = board;
    const doc = App.makerDocument(board);
    $("maker-out").textContent = JSON.stringify(doc, null, 2);
    const way = doc.words[board.word].yes_when[0];
    const missing = space.parts.filter((p) => !(p.id in way)).map((p) => p.label.toLowerCase());
    if (missing.length === space.parts.length) { $("maker-check").textContent = "Set a line on the left. This tells you which rulebook would disagree with you first."; return; }
    const mine = new RuleMeaning(space, { yes_when: [way] });
    const clashes = space.data.rulebooks.map((book) => ({ book, hit: splits(space, mine, new RuleMeaning(space, book)).find((s) => s.a === YES && s.b === NO) })).filter((x) => x.hit);
    $("maker-check").textContent = `${clashes.length ? clashes.map(({ book, hit }) => `${cap(book.spoken)} would refuse ${space.describe(hit.case)}.`).join(" ") : "No rulebook above refuses a case you accept."}${missing.length ? ` You promise nothing about: ${list(missing)}.` : ""}`;
  }

  // ---- the page tests itself ----

  static testPage() {
    const out = $("self-check"); const button = $("self-check-run");
    button.disabled = true; out.textContent = "Testing…";
    setTimeout(() => {
      const seed = Math.floor(KIT.chance() * 1e9);
      const r = selfCheck(KIT, WORDS.map((w) => App.page.spaces[w].data), { rounds: 60, seed });
      const seen = r.breaks.filter((b) => b.noticed).length;
      out.replaceChildren(
        el("p", {}, el("strong", {}, r.wrong.length ? `${r.wrong.length} of ${r.count.toLocaleString("en")} checks failed. ` : `${r.count.toLocaleString("en")} checks, none wrong. `), `They used random rules, answers and rooms in ${(r.ms / 1000).toFixed(1)} seconds. Seed ${seed}.`),
        ...r.wrong.slice(0, 3).map((w) => el("p", {}, `${w.name}: ${w.detail}`)),
        el("p", {}, `Then the engine was broken in ${r.breaks.length} ways, and the checks noticed ${seen}:`),
        el("ul", { class: "plain-list" }, ...r.breaks.map((b) => el("li", {}, `${b.name}: ${b.noticed ? "noticed" : "missed"}`))));
      button.disabled = false; button.textContent = "Test it again";
    }, 30);
  }

  static saveMaker() { App.download("meanings.json", App.makerDocument(App.page)); $("maker-note").textContent = "Saved."; }
}

if (typeof window !== "undefined") App.ready = App.start();
