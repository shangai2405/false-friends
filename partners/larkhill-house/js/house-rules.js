// Larkhill House's own rule for the word "accessible", as its booking page applies it.
// It is ordinary site code. The published meanings.json is a promise about what it does,
// and other sites can test the one against the other.
export const SITE = {
  id: "larkhill-house",
  name: "Larkhill House",
  offers: [
    { id: "garden", name: "Garden Room", price: "$118 a night", note: "Ground floor, from the courtyard.", facts: { accessible: { lip: 0, door: 82, ramp: 5, bed: 56, shower: "level" } } },
    { id: "courtyard", name: "Courtyard Room", price: "$104 a night", note: "Through the front door.", facts: { accessible: { lip: 12, door: 76, ramp: 0, bed: 71, shower: "bath" } } },
    { id: "orchard", name: "Orchard Room", price: "$126 a night", note: "In the annexe, with a fixed ramp.", facts: { accessible: { lip: 1, door: 84, ramp: 8.3, bed: null, shower: "2cm" } } },
  ],
};

/** yes, no or unsaid for one case. */
export function judge(word, room) {
  if (word !== "accessible") return "unsaid";
  if (room.lip > 12 || room.door < 70 || room.ramp > 12.5) return "no";
  return room.bed > 48 ? "unsaid" : "yes";
}
