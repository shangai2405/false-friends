// Draws the page from the same data other sites read.
import { MEANINGS, SPACES, WORDS, listOffers, SITE } from "./js/offers.js";
import { readMeaning } from "./kit/meaning-kit.js";

const el = (tag, text, className) => { const n = document.createElement(tag); if (text) n.textContent = text; if (className) n.className = className; return n; };

const offers = document.getElementById("offers");
const labels = Object.fromEntries(WORDS.map((word) => [word, listOffers({ word }).offers]));
SITE.offers.forEach((offer, i) => {
  const li = el("li");
  const text = el("div"); text.append(el("h3", offer.name), el("p", offer.note));
  const side = el("div", "", "side"); side.append(el("strong", offer.price));
  for (const word of WORDS) if (labels[word][i].called) side.append(el("span", word, "label"));
  li.append(text, side); offers.append(li);
});
const means = document.getElementById("means");
for (const word of WORDS) {
  const space = SPACES[word]; const rule = readMeaning(space, MEANINGS, word); const entry = MEANINGS.words[word];
  const box = el("div"); box.append(el("h3", `When we say "${word}"`), el("p", entry.says));
  const ul = el("ul");
  for (const part of space.parts) { const limit = rule.limit(part.id); ul.append(el("li", limit === null ? `${part.label}: we promise nothing` : `${part.label}: ${space.promise(part.id, limit)}`)); }
  box.append(ul); means.append(box);
}
document.body.dataset.ready = "yes";
