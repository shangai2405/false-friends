// Café Sorrel's own rules for the labels on its menu, as its menu page applies them.
// One of them does not do what the published meanings.json promises: malt vinegar was
// added to a dressing, and the label code was changed without changing the promise.
// It is left in on purpose, to show that a caller's audit finds it.
export const SITE = {
  id: "cafe-sorrel",
  name: "Café Sorrel",
  offers: [
    { id: "chips", name: "Polenta chips", price: "$7", note: "Fried to order.", facts: { "gluten-free": { gluten: null, oats: "none", malt: "none", pan: "shared" }, vegetarian: { egg: "none", cheese: "none", gelatine: "none", fish: "none", stock: "none", grill: "own" } } },
    { id: "crumble", name: "Pear and oat crumble", price: "$8", note: "Baked each morning.", facts: { "gluten-free": { gluten: null, oats: "ordinary", malt: "none", pan: "own" }, vegetarian: { egg: "none", cheese: "none", gelatine: "none", fish: "none", stock: "none", grill: "own" } } },
    { id: "slaw", name: "Cabbage slaw", price: "$6", note: "With a malt vinegar dressing.", facts: { "gluten-free": { gluten: null, oats: "none", malt: "malt", pan: "own" }, vegetarian: { egg: "egg", cheese: "none", gelatine: "none", fish: "none", stock: "none", grill: "own" } } },
    { id: "noodles", name: "Rice noodles with tofu", price: "$13", note: "With lime and peanuts.", facts: { "gluten-free": { gluten: null, oats: "none", malt: "none", pan: "cleaned" }, vegetarian: { egg: "egg", cheese: "none", gelatine: "none", fish: "sauce", stock: "none", grill: "shared" } } },
    { id: "gratin", name: "Leek gratin", price: "$12", note: "With aged hard cheese.", facts: { "gluten-free": { gluten: null, oats: "none", malt: "none", pan: "own" }, vegetarian: { egg: "none", cheese: "rennet", gelatine: "none", fish: "none", stock: "none", grill: "own" } } },
  ],
};

/** yes, no or unsaid for one case. */
export function judge(word, dish) {
  if (word === "gluten-free") return dish.gluten > 0 ? "unsaid" : "yes";
  if (word === "vegetarian") return dish.gelatine === "gelatine" || dish.stock === "meat" ? "no" : "yes";
  return "unsaid";
}
