#!/usr/bin/env node
// Does your code still do what your meanings.json promises? Put this in your build:
//   node kit/meaning-audit.mjs spaces/gluten-free.json meanings.json js/house-rules.js
// The last file exports judge(word, item), which returns "yes", "no" or "unsaid". New
// random cases are drawn on every run, with values between the levels. Exit code 1 when
// the code and the promise differ. --seed 7 repeats a run.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Space, readMeaning, surpriseCases, auditAnswers, judgeSurprise } from "./meaning-kit.js";

const args = process.argv.slice(2);
const at = args.indexOf("--seed");
const seed = at >= 0 ? Number(args.splice(at, 2)[1]) : Math.floor(Math.random() * 1e9);
const [spaceFile, meaningFile, codeFile] = args;
if (!codeFile || !Number.isFinite(seed)) { console.error("Usage: meaning-audit.mjs <space.json> <meanings.json> <code.js> [--seed n]"); process.exit(2); }
let state = seed;
const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const json = async (file) => JSON.parse(await readFile(file, "utf8"));
const space = new Space(await json(spaceFile));
const rule = readMeaning(space, await json(meaningFile));
if (!rule) { console.error(`${meaningFile} has no meaning for "${space.word}".`); process.exit(2); }
const { judge } = await import(pathToFileURL(path.resolve(codeFile)).href);
const ask = (key) => ({ key, verdict: judge(space.word, space.fromKey(key)) });

const known = space.simpleCases().map((item) => space.key(item));
const first = known.map(ask);
const audit = auditAnswers(space, rule, first, known);
const cases = surpriseCases(space, { fresh: 400, echoes: 40, asked: known, random });
const surprise = judgeSurprise(space, rule, cases, cases.map((c) => ask(c.key)), first);

const wrong = [...audit.wrong, ...surprise.wrong];
for (const w of wrong.slice(0, 5)) console.log(`"${space.word}" for ${space.describe(w.case)}: you promise ${w.published}, your code says ${w.answered}.`);
if (surprise.changed.length) console.log(`Your code changed its answer on ${surprise.changed.length} repeated cases.`);
if (surprise.order) console.log(`Your code says ${surprise.order.hardVerdict} to ${space.describe(surprise.order.hard)} and ${surprise.order.easyVerdict} to ${space.describe(surprise.order.easy)}, which is easier.`);
const kept = audit.kept && surprise.kept;
console.log(kept ? `Your code keeps its promise on ${known.length} known and ${surprise.fresh} random cases.` : `Your code breaks its promise on ${wrong.length} of ${audit.checked + surprise.fresh} cases. Repeat with --seed ${seed}.`);
process.exit(kept ? 0 : 1);
