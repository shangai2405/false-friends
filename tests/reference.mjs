// The engine against its independent reference, with a new seed on every run.
//   node tests/reference.mjs [rounds] [seed]
import { readFile } from "node:fs/promises";
import * as K from "../kit/meaning-kit.js";
import { runChecks } from "../js/self-check.js";

const rounds = Number(process.argv[2] || 200);
const seed = Number(process.argv[3] || Math.floor(Math.random() * 1e9));
const spaces = await Promise.all(["accessible", "gluten-free", "vegetarian"].map(async (w) => JSON.parse(await readFile(new URL(`../spaces/${w}.json`, import.meta.url), "utf8"))));
let count = 0;
for (let i = 0; i < 40; i += 1) {
  const r = runChecks(K, spaces, { rounds, seed: seed + i });
  count += r.count;
  if (r.wrong.length) { console.error(`seed ${seed + i}:`, r.wrong.slice(0, 5)); process.exit(1); }
}
console.log(`${count.toLocaleString("en")} checks, none wrong. Seed ${seed}.`);
