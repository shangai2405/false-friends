// What this site offers, labelled by its own rule. The page, its assistant and other
// sites all read it from here.
import { Space, readMeaning } from "../kit/meaning-kit.js";
import { SITE, judge } from "./house-rules.js";

const read = async (path) => {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error(`Could not read ${path}.`);
  return response.json();
};

export const MEANINGS = await read("../meanings.json");
export const WORDS = Object.keys(MEANINGS.words);
export const SPACES = Object.fromEntries(await Promise.all(WORDS.map(async (word) => [word, new Space(await read(`../spaces/${word}.json`))])));

/** The label a guest sees: the site's rule on the parts it speaks about. */
function called(word, facts) {
  const space = SPACES[word];
  const rule = readMeaning(space, MEANINGS, word);
  const spoken = Object.fromEntries(space.parts.map((p) => [p.id, rule.limit(p.id) === null ? p.values[0] : facts[p.id]]));
  return judge(word, spoken) === "yes";
}

export function listOffers({ word }) {
  return { site: SITE.name, word, offers: SITE.offers.map((o) => ({ id: o.id, name: o.name, price: o.price, called: called(word, o.facts[word]), facts: o.facts[word] })), note: "null means nobody has measured or checked it." };
}

export const offerAction = {
  name: "list_offers",
  description: `List what ${SITE.name} offers, whether it uses a word for each, and the measured facts behind the label. null means not measured. Call it before answering about a room or dish.`,
  effect: "read",
  inputSchema: { type: "object", additionalProperties: false, required: ["word"], properties: { word: { type: "string", enum: WORDS, description: "The word to ask about." } } },
  execute: listOffers,
};

export { SITE, judge };
