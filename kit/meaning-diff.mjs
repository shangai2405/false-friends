#!/usr/bin/env node
// Compare two meanings of a word and show the mildest case on which they part.
//
//   node meaning-diff.mjs <space.json> <a.json> <b.json> [--word accessible]
//
// a and b are meanings.json files, paths or https URLs, or the id of a rulebook inside the
// space file, such as "us". Exit code 0: same verdict everywhere. 1: they differ. 2: bad
// input. Put it in your build, so a changed line never ships unnoticed.
import { readFile } from "node:fs/promises";
import { Space, RuleMeaning, readMeaning, splits } from "./meaning-kit.js";

const args = process.argv.slice(2);
const at = args.indexOf("--word");
const wanted = at >= 0 ? args.splice(at, 2)[1] : null;
const load = async (place) => JSON.parse(/^https?:/.test(place) ? await (await fetch(place)).text() : await readFile(place, "utf8"));

try {
  if (args.length !== 3) throw new Error("Give a space file and two meanings. See the top of this file.");
  const space = new Space(await load(args[0]));
  const word = wanted || space.word;
  const read = async (place) => {
    const book = space.data.rulebooks?.find((r) => r.id === place);
    if (book) return { name: book.name, meaning: new RuleMeaning(space, book) };
    const doc = await load(place);
    const meaning = readMeaning(space, doc, word);
    if (!meaning) throw new Error(`${place} says nothing about "${word}".`);
    return { name: doc.site || place, meaning };
  };
  const [a, b] = [await read(args[1]), await read(args[2])];
  const found = splits(space, a.meaning, b.meaning);
  if (!found.length) console.log(`${a.name} and ${b.name} mean the same by "${word}", one part at a time.`);
  for (const s of found) console.log(`${space.part(s.part).label}: ${space.describe(s.case)}\n  ${a.name}: ${s.a}\n  ${b.name}: ${s.b}`);
  process.exitCode = found.length ? 1 : 0;
} catch (error) { console.error(error.message); process.exitCode = 2; }
