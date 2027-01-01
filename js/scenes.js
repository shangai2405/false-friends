// The drawings. Each one shows a single case to scale, from its number alone.
// Everything here is fixed SVG text plus numbers from our own space files.

const INK = "#000000";
const WALL = "#ffcb05";
const FLOOR = "#000000";
const YOU = "#0a35c9";
const SOFT = "#ffcb05";
const WOOD = "#ffffff";
const STOP = "#e0301e";

const line = (x1, y1, x2, y2, w = 2.5, c = INK) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
const rect = (x, y, w, h, f = "none", s = INK, sw = 2.5, r = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>`;
const circle = (x, y, r, f = "none", s = INK, sw = 2.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>`;
const path = (d, f = "none", s = INK, sw = 2.5) => `<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;
const text = (x, y, t, a = "middle", size = 15, c = INK, w = 600) => `<text x="${x}" y="${y}" text-anchor="${a}" font-size="${size}" font-weight="${w}" fill="${c}">${t}</text>`;

/** A number on a black tag, as on a tape measure's window. */
const tag = (x, y, t, a = "middle") => { const w = t.length * 9.4 + 16; const left = a === "middle" ? x - w / 2 : a === "end" ? x - w : x; return `<rect x="${left}" y="${y - 17}" width="${w}" height="24" fill="${INK}"/><text x="${left + w / 2}" y="${y}" text-anchor="middle" font-size="16" font-weight="700" fill="#ffffff">${t}</text>`; };
/** A dimension line with end ticks, across or up. */
const across = (x1, x2, y, label) => line(x1, y, x2, y, 3) + line(x1, y - 7, x1, y + 7, 3) + line(x2, y - 7, x2, y + 7, 3) + (label ? tag((x1 + x2) / 2, y - 10, label) : "");
const upright = (x, y1, y2, label, side = "start") => line(x, y1, x, y2, 3) + line(x - 7, y1, x + 7, y1, 3) + line(x - 7, y2, x + 7, y2, 3) + (label ? tag(side === "start" ? x + 12 : x - 12, (y1 + y2) / 2 + 5, label, side) : "");

/** A wheelchair user from the side. Seat 50 cm high, wheel 60 cm, k pixels per cm. */
function chairSide(x, y, k) {
  const c = (n) => n * k;
  return `<g>${circle(x + c(22), y - c(30), c(30), SOFT)}${circle(x + c(22), y - c(30), c(3.2), INK)}${circle(x + c(74), y - c(8), c(8), SOFT)}`
    + path(`M${x + c(2)} ${y - c(92)} L${x + c(10)} ${y - c(50)} L${x + c(56)} ${y - c(50)} L${x + c(74)} ${y - c(14)} M${x + c(74)} ${y - c(10)} L${x + c(88)} ${y - c(12)}`, "none", INK, 2.5)
    + path(`M${x + c(18)} ${y - c(58)} L${x + c(13)} ${y - c(104)}`, "none", YOU, c(13))
    + path(`M${x + c(20)} ${y - c(57)} L${x + c(60)} ${y - c(57)} L${x + c(78)} ${y - c(20)}`, "none", YOU, c(11))
    + path(`M${x + c(14)} ${y - c(98)} L${x + c(30)} ${y - c(72)} L${x + c(46)} ${y - c(66)}`, "none", INK, c(5))
    + `${circle(x + c(14), y - c(122), c(11), YOU, YOU, 0)}</g>`;
}

/** A wheelchair user from the front, 64 cm wide. */
function chairFront(x, y, k) {
  const c = (n) => n * k;
  return `<g>${rect(x - c(32), y - c(60), c(6), c(60), SOFT, INK, 2.2, c(3))}${rect(x + c(26), y - c(60), c(6), c(60), SOFT, INK, 2.2, c(3))}`
    + rect(x - c(22), y - c(52), c(44), c(7), INK, INK, 0, 2)
    + rect(x - c(17), y - c(104), c(34), c(50), YOU, YOU, 0, c(10))
    + rect(x - c(17), y - c(46), c(13), c(38), YOU, YOU, 0, c(4)) + rect(x + c(4), y - c(46), c(13), c(38), YOU, YOU, 0, c(4))
    + circle(x, y - c(122), c(11), YOU, YOU, 0) + line(x - c(18), y - c(5), x + c(18), y - c(5), 3) + "</g>";
}

const SCENES = {
  door(v) {
    const k = 1.28; const w = v * k; const x = 180 - w / 2; const top = 34; const base = 240;
    return rect(0, 0, 360, base, WALL, "none", 0) + rect(0, base, 360, 30, FLOOR, "none", 0)
      + rect(x, top, w, base - top, "#ffffff", INK, 3) + path(`M${x + w} ${top} l46 14 v${base - top - 2} l-46 -12 z`, WOOD, INK, 2)
      + circle(x + w + 38, 146, 3, INK) + chairFront(180, base, k) + across(x, x + w, 26, `${v} cm`);
  },
  lip(v) {
    const k = 6.6; const h = v * k; const y = 214; const wheel = 13 * k;
    const cx = 128 - (v >= 6 ? 6 : 0); const r = wheel / 2;
    const touch = Math.sqrt(Math.max(0, r * r - (r - Math.min(h, r)) ** 2));
    const x = cx + touch + (v === 0 ? 26 : 1);
    const ramp = v >= 10 ? path(`M${x - 118} ${y} L${x} ${y - h} L${x} ${y} z`, "none", INK, 2) + `<path d="M${x - 118} ${y} L${x} ${y - h}" stroke="${INK}" stroke-width="2" stroke-dasharray="6 6" fill="none"/>` : "";
    return rect(0, 0, 360, y, SOFT, "none", 0) + rect(0, y, 360, 56, FLOOR, "none", 0) + rect(x, y - h, 360 - x, h + 400, WOOD, "none", 0)
      + path(`M0 ${y} H${x} V${y - h} H360`, "none", INK, 3) + ramp
      + circle(cx, y - r, r, "#ffffff", INK, 7) + circle(cx, y - r, 7, INK) + path(`M${cx} ${y - r} L${cx - 20} ${y - r - 92} M${cx - 42} ${y - r - 92} H${cx + 70}`, "none", INK, 7)
      + (v ? line(x, y, 306, y, 1, "#ffffff") + upright(300, y - h, y, "") + tag(300, y - h - 16, `${v} cm`) : tag(262, y - 18, "level"))
      + text(cx, 30, "front wheel of the chair", "middle", 13, INK, 400);
  },
  ramp(v) {
    const k = 1.05; const run = 200 * k; const rise = run * (v / 100); const base = 226; const x = 46; const angle = -Math.atan(v / 100) * (180 / Math.PI);
    return rect(0, 0, 360, base, SOFT, "none", 0) + rect(0, base, 360, 44, FLOOR, "none", 0)
      + (v ? path(`M${x} ${base} L${x + run} ${base - rise} H360 V${base} z`, WOOD, INK, 2.5) : line(0, base, 360, base, 3))
      + `<g transform="translate(${x + 78} ${base - rise * (78 / run)}) rotate(${angle})">${chairSide(0, 0, k)}</g>`
      + (v ? upright(310, base - rise, base, "") + tag(304, base - rise - 16, `${Math.round(200 * v / 100)} cm up`) : tag(300, base - 16, "flat"))
      + (v ? text(x + run / 2, base + 29, "over 2 m", "middle", 14, "#ffffff") : "");
  },
  bed(v) {
    const k = 1.5; const base = 236; const h = v * k;
    return rect(0, 0, 360, base, SOFT, "none", 0) + rect(0, base, 360, 34, FLOOR, "none", 0) + line(0, base, 360, base, 3)
      + chairSide(18, base, k) + rect(196, base - h, 164, 34, "#ffffff", INK, 2.5, 8) + rect(196, base - h + 34, 164, Math.max(6, h - 46), WOOD, INK, 2.5)
      + line(206, base, 206, base - 12, 5) + line(350, base, 350, base - 12, 5) + rect(310, base - h - 15, 48, 17, "#ffffff", INK, 2, 7)
      + upright(182, base - h, base, "") + tag(262, base - h - 26, `${v} cm`);
  },
  shower(v) {
    const edge = { level: 0, "2cm": 2, "10cm": 10, bath: 55 }[v]; const k = 1.5; const base = 236; const h = edge * k;
    const drops = [0, 1, 2, 3].map((i) => `<path d="M${262 + i * 16} 74 v${v === "bath" ? 62 : 118}" stroke="${WOOD}" stroke-width="2.5" stroke-dasharray="3 9" stroke-linecap="round"/>`).join("");
    return rect(0, 0, 360, base, SOFT, "none", 0) + rect(0, base, 360, 34, FLOOR, "none", 0) + line(0, base, 360, base, 3)
      + chairSide(18, base, k) + path("M344 40 V60 M344 40 H286 V58 M262 62 H310", "none", INK, 4) + drops
      + (v === "bath" ? path(`M206 ${base - h} H352 L342 ${base - 8} H216 z`, "#ffffff", INK, 3) : h ? rect(206, base - h, 148, h, "#ffffff", INK, 2.5) : line(206, base, 354, base, 5, WOOD))
      + tag(280, 30, { level: "no edge", "2cm": "2 cm edge", "10cm": "10 cm tray", bath: "bath" }[v]);
  },
  ppm(v) {
    let dots = "";
    for (let i = 0; i < v; i += 1) { const a = i * 2.39996; const r = 7.6 * Math.sqrt(i + 0.6); dots += circle((150 + r * Math.cos(a)).toFixed(1), (148 + r * Math.sin(a)).toFixed(1), 2.9, STOP, "none", 0); }
    return rect(0, 0, 360, 270, SOFT, "none", 0) + circle(150, 148, 92, "#ffffff", INK, 3) + circle(150, 148, 82, "none", FLOOR, 2) + dots
      + tag(150, 34, v ? `${v} ppm` : "none found") + text(262, 128, "Each dot is", "start", 13, INK, 400) + text(262, 146, "one part in", "start", 13, INK, 400) + text(262, 164, "a million.", "start", 13, INK, 400);
  },
  oats(v) {
    const sack = (x, f, t, grains) => path(`M${x} 222 q-14 -66 8 -112 q32 -12 64 0 q22 46 8 112 z`, f, INK, 2.5) + path(`M${x + 8} 110 q32 14 64 0`) + text(x + 40, 178, t, "middle", 15) + grains;
    const grain = (x, y, c) => `<ellipse cx="${x}" cy="${y}" rx="6" ry="2.8" fill="${c}" stroke="${INK}" stroke-width="1" transform="rotate(-28 ${x} ${y})"/>`;
    const wheat = v === "ordinary" ? [[88, 140], [112, 150], [96, 200], [122, 196], [74, 196]].map(([x, y]) => grain(x, y, STOP)).join("") : "";
    const body = v === "none" ? `<g opacity=".35">${sack(140, "#ffffff", "oats", "")}</g>${line(122, 92, 238, 236, 5, YOU)}` : sack(58, "#ffffff", "oats", wheat) + (v === "pure" ? rect(176, 62, 12, 172, WOOD, INK, 2) : "") + sack(v === "pure" ? 224 : 156, WOOD, "wheat", "");
    return rect(0, 0, 360, 270, SOFT, "none", 0) + rect(0, 236, 360, 34, FLOOR, "none", 0) + body + tag(180, 36, { none: "no oats", pure: "kept apart from wheat", ordinary: "ordinary oats" }[v]);
  },
  malt(v) {
    return rect(0, 0, 360, 270, SOFT, "none", 0) + rect(0, 236, 360, 34, FLOOR, "none", 0) + path("M86 168 H238 Q232 236 196 236 H128 Q92 236 86 168 z", "#ffffff", INK, 3)
      + (v === "malt" ? path("M252 70 l34 20 l-30 52 q-8 10 -18 4 l-22 -13 q-9 -6 -4 -16 z", WOOD, INK, 2.5) + path("M222 128 Q196 128 176 166", "none", STOP, 5) + tag(286, 56, "barley malt") : tag(180, 128, "no malt"));
  },
  pan(v) {
    const chip = (x, y, a) => `<rect x="${x}" y="${y}" width="34" height="9" rx="2" fill="#ffffff" stroke="${INK}" stroke-width="2" transform="rotate(${a} ${x + 17} ${y + 4})"/>`;
    const nug = (x, y) => path(`M${x} ${y} q6 -14 20 -10 q16 -2 16 10 q-2 12 -18 11 q-16 1 -18 -11 z`, STOP, INK, 2);
    return rect(0, 0, 360, 270, SOFT, "none", 0) + rect(0, 226, 360, 44, FLOOR, "none", 0) + path("M70 132 H274 V198 Q274 226 246 226 H98 Q70 226 70 198 z", "#ffffff", INK, 3) + line(274, 146, 344, 130, 8)
      + rect(76, 156, 192, 64, WOOD, "none", 0, 18) + chip(96, 172, 18) + chip(132, 192, -14) + chip(170, 170, 26) + chip(92, 200, -8)
      + (v === "shared" ? nug(206, 178) + nug(146, 168) + nug(216, 204) : "") + (v === "cleaned" ? [[108, 120], [136, 104], [168, 116], [198, 100], [226, 118]].map(([x, y], i) => circle(x, y, 7 + (i % 3) * 3, "#ffffff", INK, 2)).join("") : "")
      + tag(180, 40, { own: "its own fryer", cleaned: "shared, then washed", shared: "same oil as breaded food" }[v]);
  },
};

/** A plate with one thing on it, for the vegetarian cases. */
function plate(caption, inner, struck) {
  return rect(0, 0, 360, 270, SOFT, "none", 0) + `<ellipse cx="180" cy="176" rx="132" ry="58" fill="#ffffff" stroke="${INK}" stroke-width="3"/><ellipse cx="180" cy="172" rx="92" ry="36" fill="${SOFT}" stroke="${FLOOR}" stroke-width="2"/>`
    + `<g${struck ? " opacity=\".3\"" : ""}>${inner}</g>${struck ? line(132, 108, 228, 206, 5, YOU) : ""}` + tag(180, 38, caption);
}
SCENES.egg = (v) => plate(v === "egg" ? "egg in the dish" : "no egg", `<path d="M116 168 q8 -36 46 -34 q22 -16 48 2 q36 2 32 34 q-6 32 -62 30 q-58 2 -64 -32 z" fill="#ffffff" stroke="${INK}" stroke-width="2.5"/>` + circle(182, 162, 19, "#f0b429", INK, 2.5), v === "none");
SCENES.cheese = (v) => plate(v === "rennet" ? "set with calf rennet" : "set without animal rennet", path("M116 176 L236 132 L248 176 V198 H116 z", "#f6d365", INK, 2.5) + line(116, 176, 248, 176) + circle(160, 187, 5, "#ffffff", INK, 2) + circle(212, 160, 6, "#ffffff", INK, 2) + (v === "rennet" ? path("M254 96 h20 v20 l10 24 q2 8 -6 8 h-28 q-8 0 -6 -8 l10 -24 z", STOP, INK, 2.5) : ""), false);
SCENES.gelatine = (v) => plate(v === "gelatine" ? "gelatine in the dessert" : "no gelatine", path("M128 190 q2 -58 26 -62 h52 q24 4 26 62 q-52 16 -104 0 z", "#f4b6c8", INK, 2.5) + path("M150 128 q30 -12 60 0", "none", INK, 2.5) + circle(180, 112, 8, STOP, INK, 2), v === "none");
SCENES.fish = (v) => plate(v === "sauce" ? "a spoon of fish sauce" : "no fish", path("M114 168 q40 -40 92 -8 l34 -20 v50 l-34 -18 q-52 32 -92 -4 z", WOOD, INK, 2.5) + circle(138, 162, 3.5, INK), v === "none");
SCENES.stock = (v) => plate(v === "meat" ? "chicken stock" : "vegetable stock", path("M110 142 H250 Q244 204 212 206 H148 Q116 204 110 142 z", "#ffffff", INK, 2.5) + `<ellipse cx="180" cy="142" rx="70" ry="15" fill="${v === "meat" ? "#f0b429" : "#a9c98b"}" stroke="${INK}" stroke-width="2.5"/>` + (v === "meat" ? path("M206 92 q20 -16 30 4 q2 16 -16 20 l-24 16 m10 -40 q-6 12 4 22", "#ffffff", INK, 2.5) : path("M178 124 q-4 -30 18 -38 q6 24 -18 38 m0 0 q-20 -8 -18 -28 q18 4 18 28", "#7fae5b", INK, 2)), false);
SCENES.grill = (v) => rect(0, 0, 360, 270, SOFT, "none", 0) + rect(0, 232, 360, 38, FLOOR, "none", 0) + path("M64 150 H296 L276 206 H84 z", INK, INK, 2) + [0, 1, 2, 3, 4, 5, 6, 7].map((i) => line(78 + i * 29, 146, 78 + i * 29, 150, 5)).join("") + line(100, 206, 90, 234, 5) + line(260, 206, 270, 234, 5)
  + `<ellipse cx="126" cy="136" rx="34" ry="11" fill="#a9c98b" stroke="${INK}" stroke-width="2.5"/>` + (v === "shared" ? path("M196 138 q-6 -24 24 -26 q40 -2 44 16 q2 16 -32 16 q-30 2 -36 -6 z", STOP, INK, 2.5) + circle(246, 126, 5, "#ffffff", INK, 2) : "") + tag(180, 40, v === "shared" ? "same grill as meat" : "a grill with no meat on it");

/**
 * Draw one case. It shows the part that is hardest; a case hard in several parts shows the
 * first, and the words beside it name the rest.
 */
export function drawCase(space, item, { part: wanted = "" } = {}) {
  const part = wanted ? space.part(wanted) : space.part(space.harderParts(item)[0] || space.parts[0].id);
  const draw = SCENES[part.scene];
  const level = part.values.reduce((a, b) => (space.hardness(part.id, item[part.id]) >= space.hardness(part.id, b) ? b : a), part.values[0]);
  const value = part.numeric ? item[part.id] : level;
  return `<svg viewBox="0 0 360 270" role="img" aria-label="Drawing: ${space.words(part.id, item[part.id])}" font-family="'Atkinson Hyperlegible Next', sans-serif">${draw(value)}</svg>`;
}
