// Starts the assistant on the browser runtime, and words the one question it must ask
// before something that cannot be undone. The page works without any of this.
import { App } from "./js/app.js";

const status = document.getElementById("assistant-status");
const base = new URL("./", import.meta.url).href;

/** Show what a hold would carry, in the visitor's words, before the agent's call runs. */
export async function review(items, fallback) {
  const own = items.filter((i) => i.origin === location.origin && i.action === "hold_on_my_meaning");
  if (!own.length) return fallback(items);
  if (items.length > 1) throw new Error("Nothing ran. A hold needs its own question, so ask for it on its own.");
  const check = App.page.checkHold(own[0].arguments.partner, own[0].arguments.offer);
  if (!check.ok) throw new Error(check.reason);
  const missing = check.judged.not_measured;
  return App.dialog(`Hold the ${check.offer.name} on your meaning?`, [
    `${check.partner.name} will get these limits: ${check.terms.map((t) => `${t.label.toLowerCase()} ${t.limit}`).join(", ")}.`,
    missing.length ? `Nobody has measured: ${missing.join(", ").toLowerCase()}. They will be asked to.` : "Everything you named has been measured.",
    ...(check.judged.all_at_once === "not asked" ? ["You said yes to each part of it, not yet to all of them together."] : []),
    ...(check.judged.on_the_line.length ? [`On the line, ${check.judged.on_the_line.join("; ")}.`] : []),
    `${check.partner.name}'s own window opens next, and you confirm there.`,
  ], "Open their window", "Don't hold it");
}

async function start() {
  try {
    // The chat does not wait for the page, and the page does not wait for the chat.
    const { boot } = await import("./runtime/index.js");
    const { engine } = await boot("#agent-app", { originUrl: base, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href });
    const fallback = engine.onActionConfirm;
    engine.onActionConfirm = (items) => review(items, fallback);
    const needsKey = !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
    status.textContent = needsKey ? "To chat, connect an AI provider in AI model settings. Everything above works without one." : "The assistant is connected to this page.";
  } catch (error) {
    status.textContent = "The assistant could not load. Everything above still works.";
    console.error("Assistant startup failed", error);
  }
  App.ready.then(App.chatSettled, App.chatSettled);
}
if (typeof window !== "undefined") await start();
