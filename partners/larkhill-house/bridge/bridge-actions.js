// What this site shares with other agentic websites: three reads for everybody, and one
// change, a hold on the visitor's meaning, for the sites in callers.js.
import { meaningActions } from "../kit/meaning-kit.js";
import { offerAction, judge } from "../js/offers.js";
import { holdAction } from "./hold-window.js";

export async function registerActions(actions) {
  for (const action of await meaningActions(new URL("../meanings.json", import.meta.url), { judge })) actions.register(action);
  actions.register({ ...offerAction, availability: "bridge", callerOrigins: ["*"] });
  actions.register(holdAction());
}
