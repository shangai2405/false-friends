# Meaning Kit

Say what your site means by a word, so that another site's agent can check it before its
visitor relies on it. One file, no dependencies, MIT licence. Copy this folder.

## 1. Publish your line

Make `meanings.json` on the [False Friends page](../index.html#owners), or by hand:

```json
{
  "format": "meanings/0.1",
  "site": "Larkhill House",
  "words": {
    "accessible": {
      "space": "accessible@1",
      "space_url": "./spaces/accessible.json",
      "since": "2026-12-20",
      "says": "One sentence a person can read.",
      "yes_when": [{ "lip": 1, "door": 80, "shower": "2cm" }],
      "previous": { "until": "2026-12-19", "yes_when": [{ "lip": 2, "door": 75 }] }
    }
  }
}
```

- `space` names the cases the word is about. The ready ones are in [`spaces/`](../spaces/).
- `yes_when` gives, for each part, the hardest case you still say yes to. Each object in the
  list is one way to pass.
- A part you leave out is *unsaid*. A caller sees that you promise nothing there. That is
  better than a promise you cannot keep.
- `previous` is optional. With it, callers can tell their visitors what changed, and when.

## 2. Let other agents ask

In your site's `bridge/bridge-actions.js` (the reference runtime's action bridge):

```js
import { meaningActions } from "../kit/meaning-kit.js";
export async function registerActions(actions) {
  for (const action of await meaningActions(new URL("../meanings.json", import.meta.url))) actions.register(action);
}
```

This shares two reads: `get_meaning` and `judge_cases`. List both in `actions.agentTools` in
your `agent-manifest.json`, and as `website_get_meaning` and `website_judge_cases` in the
`tools` of your front agent.

Pass the function your own pages use, and callers test your code instead of your promise:

```js
meaningActions(url, { judge: (word, item) => (roomIsAccessible(item) ? "yes" : "no") });
```

## 3. Keep it honest in your build

```shell
node kit/meaning-diff.mjs spaces/accessible.json meanings.json us
node kit/meaning-diff.mjs spaces/accessible.json meanings.json https://partner.example/meanings.json
```

It prints the mildest case on which the two part, and exits with 1 when there is one.

Your code can also drift from your promise. This draws 400 new random cases on every run and
exits with 1 when the two differ:

```shell
node kit/meaning-audit.mjs spaces/gluten-free.json meanings.json js/house-rules.js
```

The last file exports `judge(word, item)`, the function you pass to `meaningActions`.

## Use the engine yourself

```js
import { Space, RuleMeaning, AnswerMeaning, compare, splits, nextQuestion } from "./meaning-kit.js";
```

| Function | What it gives |
| --- | --- |
| `splits(space, a, b)` | For each part, the mildest case on which two meanings differ |
| `compare(space, listener, speaker)` | Every case in the space: clashes, missed chances, gaps, and the mildest of each |
| `nextQuestion(space, listener, speakers)` | The case whose answer settles most of what the speakers disagree on |
| `probes(space, speakers, 8)` | Cases to put to a site that publishes nothing |
| `together(space, listener)` | Whether all limits are fine at once, or the smallest set that is refused |
| `auditAnswers(space, rule, answers, asked)` | Where a site's code does not do what its rule says, and what it left out |
| `surpriseCases(space, { asked })` | Random cases a site cannot have learned |
| `judgeSurprise(space, rule, cases, answers, before)` | Broken promises, changed answers and self-contradictions. The last two need no rule |
| `readFacts(space, facts)` | Measurements from a stranger: missing stays missing, nonsense is named |
| `AnswerMeaning.both(a, b)` | What two people both accept |
| `fingerprint(rule)` | SHA-256 of a meaning, to notice a change |
| `wilsonUpper(conflicts, compared)` | The certification bound of [arXiv 2602.16424](https://arxiv.org/abs/2602.16424) |

## Add a word

A space is a JSON file: the parts of a case, each with levels from easiest to hardest. The
one rule is that nobody accepts a harder level after refusing an easier one. If that is not
true for your word, split the part in two. Start from
[`spaces/gluten-free.json`](../spaces/gluten-free.json).
