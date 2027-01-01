// The functions this site's own assistant can call. The same three are shared with other
// sites in bridge/bridge-actions.js.
import { meaningActions } from "./kit/meaning-kit.js";
import { offerAction, judge } from "./js/offers.js";

export async function registerActions(actions) {
  for (const action of await meaningActions(new URL("./meanings.json", import.meta.url), { judge, availability: "local-only", callerOrigins: [] })) actions.register(action);
  actions.register(offerAction);
}
