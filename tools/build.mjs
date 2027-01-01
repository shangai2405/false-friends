// Builds the sites into dist/: the main site, and the two demo businesses, each complete.
//
//   node tools/build.mjs --home https://you.github.io/false-friends
//        [--larkhill https://...] [--sorrel https://...] [--spec ../agentic-web]
//
// Without --larkhill and --sorrel the demo businesses are built under the main site, in
// dist/partners/. --spec is a checkout of github.com/cognizant-ai-labs/agentic-web, whose
// build script turns each .hocon into the published network and writes the discovery files.
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1].replace(/\/$/, "") : fallback; };
const home = arg("home", "http://localhost:8080");
const urls = { "larkhill-house": arg("larkhill", `${home}/partners/larkhill-house`), "cafe-sorrel": arg("sorrel", `${home}/partners/cafe-sorrel`) };
const spec = path.resolve(arg("spec", path.join(root, "../ref/spec")));
const dist = path.join(root, "dist");
const read = (file) => readFile(path.join(root, file), "utf8");
const fill = (text, values) => Object.entries(values).reduce((t, [k, v]) => t.replaceAll(`{{${k}}}`, v), text);
const toolsOf = (network) => [...new Set(network.match(/"website_[a-z_]+"/g).map((t) => t.slice(9, -1)))];

async function manifest(out, name, front, description, queries, brand, tools, peers, mode, primary) {
  const doc = JSON.parse(await read("agent-manifest.template.json"));
  doc.brand = brand;
  Object.assign(doc.networks[0], { name, front_man: front, hocon: `./${name}.network.json`, description, sample_queries: queries });
  doc.allowed_peers = peers;
  if (mode === "closed") doc.peer_policy = { mode: "closed", deny_origins: [], note: "This site calls no other site." };
  Object.assign(doc.agent_mcp, { network: name, front_man: front });
  Object.assign(doc.linking.exports[0], { network: name, front_man: front, aliases: [name, front], url: name });
  doc.theme.primary = primary;
  doc.actions.agentTools = tools;
  await writeFile(path.join(out, "agent-manifest.json"), `${JSON.stringify(doc, null, 2)}\n`);
  await writeFile(path.join(out, "links.json"), `${JSON.stringify({ version: 1, networks: { [name]: {} } }, null, 2)}\n`);
}

function buildNetwork(out, name) {
  const run = spawnSync(process.execPath, [path.join(spec, "skills/agentify-website/scripts/build_network.mjs"), path.join(out, `${name}.hocon`), "--manifest", path.join(out, "agent-manifest.json")], { encoding: "utf8" });
  const notes = `${run.stdout}${run.stderr}`.split("\n").filter((l) => /ERROR|WARNING/.test(l));
  for (const n of notes) console.log(`  ${n}`);
  if (run.status !== 0) { console.error(run.stdout, run.stderr); process.exit(1); }
}

/** Every module a page loads, found by following its imports from the given files. */
async function modules(folder, entries) {
  const found = new Set(); const queue = entries.map((e) => path.join(folder, e));
  while (queue.length) {
    const file = queue.pop();
    if (found.has(file)) continue;
    let code;
    try { code = await readFile(file, "utf8"); } catch { continue; }
    found.add(file);
    for (const [, one, two] of code.matchAll(/(?:^|[\n;}])\s*(?:import|export)\s[^;"']*?from\s*["'](\.[^"']+)["']|(?:^|[\n;}])\s*import\s*["'](\.[^"']+)["']/g)) queue.push(path.resolve(path.dirname(file), one || two));
  }
  return [...found].map((file) => path.relative(folder, file).split(path.sep).join("/")).sort();
}

/**
 * Tell the browser about every file at once. Without this it learns of each file from the
 * one before it, and on a slow first visit the chat took 14 seconds to appear.
 */
async function preload(folder, entries, data) {
  const file = path.join(folder, "index.html"); const html = await readFile(file, "utf8");
  const links = [...(await modules(folder, entries)).map((m) => `<link rel="modulepreload" href="${m}">`), ...data.map((d) => `<link rel="preload" href="${d}" as="fetch" crossorigin>`)];
  if (!html.includes("</head>")) throw new Error("index.html has no head.");
  await writeFile(file, html.replace("</head>", `  ${links.join("\n  ")}\n</head>`));
}

const meta = async (file) => { const t = await readFile(file, "utf8"); const q = /"sample_queries": \[([\s\S]*?)\]\s*\n/.exec(t)[1]; return { description: /"description": "([^"]*)"/.exec(t)[1], queries: JSON.parse(`[${q}]`) }; };

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
const configs = [];
for (const id of Object.keys(urls)) configs.push(JSON.parse(await read(`partners/${id}/partner.config.json`)));

// The main site.
for (const item of ["index.html", "favicon.svg", "site.js", "site-actions.js", "css", "js", "fonts", "kit", "spaces", "bridge", "LICENSE"]) await cp(path.join(root, item), path.join(dist, item), { recursive: true });
await cp(path.join(root, "vendor/runtime"), path.join(dist, "runtime"), { recursive: true });
await writeFile(path.join(dist, ".nojekyll"), "");
const partners = configs.map((c) => ({ id: c.id, name: c.name, what: c.what, thing: c.thing, words: c.words, page: `${urls[c.id]}/`, network: `${urls[c.id]}/${c.network}` }));
await writeFile(path.join(dist, "site.config.js"), `// Written by tools/build.mjs. The demo businesses this page can ask.\nexport const PARTNERS = ${JSON.stringify(partners, null, 2)};\n`);
const network = fill(await read("network.template.hocon"), { LARKHILL: partners[0].network, SORREL: partners[1].network });
await writeFile(path.join(dist, "false_friends.hocon"), network);
const main = await meta(path.join(dist, "false_friends.hocon"));
await manifest(dist, "false_friends", "interpreter", main.description, main.queries, "False Friends", [...toolsOf(network), "check_my_meaning"], [...new Set(partners.map((p) => new URL(p.network).origin))], "open", "#000000");
await preload(dist, ["js/app.js", "site.js", "site-actions.js", "runtime/index.js"], ["spaces/accessible.json", "spaces/gluten-free.json", "spaces/vegetarian.json", "agent-manifest.json", "false_friends.network.json"]);
console.log("false_friends");
buildNetwork(dist, "false_friends");

// Each demo business: a complete site of its own, ready for another origin.
for (const c of configs) {
  const out = path.join(dist, "partners", c.id);
  await mkdir(path.join(out, "js"), { recursive: true });
  await mkdir(path.join(out, "spaces"), { recursive: true });
  await mkdir(path.join(out, "fonts"), { recursive: true });
  for (const item of ["partner.js", "partner.css", "site.js", "site-actions.js", "bridge"]) await cp(path.join(root, "partners/shared", item), path.join(out, item), { recursive: true });
  await cp(path.join(root, "partners/shared/js-offers.js"), path.join(out, "js/offers.js"));
  await cp(path.join(root, "partners", c.id, "js/house-rules.js"), path.join(out, "js/house-rules.js"));
  await cp(path.join(root, "partners", c.id, "meanings.json"), path.join(out, "meanings.json"));
  await mkdir(path.join(out, "kit"), { recursive: true });
  await cp(path.join(root, "kit/meaning-kit.js"), path.join(out, "kit/meaning-kit.js"));
  for (const w of c.words) await cp(path.join(root, `spaces/${w}.json`), path.join(out, `spaces/${w}.json`));
  await cp(path.join(root, "fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2"), path.join(out, "fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2"));
  await cp(path.join(root, "fonts/Atkinson-OFL.txt"), path.join(out, "fonts/Atkinson-OFL.txt"));
  await cp(path.join(root, "vendor/runtime"), path.join(out, "runtime"), { recursive: true });
  await cp(path.join(root, "LICENSE"), path.join(out, "LICENSE"));
  await writeFile(path.join(out, ".nojekyll"), "");
  await writeFile(path.join(out, "theme.css"), `${c.css}\n`);
  await writeFile(path.join(out, "favicon.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="16" fill="${c.icon}"/><path d="M8 20 16 9l8 11v4H8z" fill="#fff"/></svg>\n`);
  await writeFile(path.join(out, "bridge/callers.js"), `// Written by tools/build.mjs. Only these sites may ask for a hold.\nexport const CALLERS = ${JSON.stringify([new URL(home).origin])};\n`);
  await writeFile(path.join(out, "index.html"), fill(await read("partners/shared/index.template.html"), { NAME: c.name, LINE: c.line, OFFERS: c.offers, HOME: `${home}/` }));
  const text = fill(await read("partners/shared/network.template.hocon"), { NAME: c.name, AGENT: c.agent, KIND: c.kind, THINGS: c.things, WORDS: c.words.map((w) => `\\"${w}\\"`).join(" and "), SAMPLES: c.samples.map((s) => JSON.stringify(s)).join(", ") }).replace(/"""[\s\S]*?"""/g, (t) => t.replaceAll('\\"', '"'));
  await writeFile(path.join(out, `${c.network}.hocon`), text);
  await manifest(out, c.network, c.agent, `Ask ${c.name} what it offers and what it means by its labels.`, c.samples, c.name, toolsOf(text), [], "closed", c.theme);
  await preload(out, ["partner.js", "site.js", "site-actions.js", "runtime/index.js"], ["meanings.json", ...c.words.map((w) => `spaces/${w}.json`), "agent-manifest.json", `${c.network}.network.json`]);
  console.log(c.network);
  buildNetwork(out, c.network);
}
console.log(`Built dist/ for ${home}`);
