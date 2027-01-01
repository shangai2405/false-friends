# False Friends

**Two honest AI agents can agree on a word and still let you down.** A hotel's agent says
"accessible". Yours hears "accessible". One meant a 12 cm step with a ramp on request. The
other meant no step at all. Nobody lied.

False Friends is an open agentic website that finds the exact case where two speakers stop
meaning the same thing, with *your* meaning as the measure. Then it gives you the question
to ask instead of the word.

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/), on
MVP Profile 0.3 of the [specification](https://github.com/cognizant-ai-labs/agentic-web).

## Try it

Live: **https://shangai2405.github.io/false-friends/**. No account and no AI key needed for anything but the chat.

1. Answer a few drawn cases: would a 1.5 cm lip at the door still be fine for you?
2. See where each rulebook, and each business, stops matching you.
3. Ask Larkhill House. The page runs the hotel's own code on 29 cases, checks that it does
   what the hotel's published rule says, and reads its three rooms by your meaning.
4. Run a surprise check. Your browser draws 60 new cases, so a site cannot have learned them.
5. Say whether all your limits are still fine in one room. If not, a few questions find the
   smallest set that fails together.
6. Hold a room on your meaning instead of on the word. The hotel confirms in its own window.
   Check the hold again before you go: the page says what moved since, on either side.
7. Switch to *gluten-free* and ask Café Sorrel. Its code no longer does what it promised, and
   the audit finds the case.

## The idea

A word such as "accessible" splits concrete cases into yes and no. Two speakers share a
meaning when they split them in the same place. So nothing here compares definitions. It
compares verdicts on cases, and looks for the mildest one where they differ.

Schoenegger, Carlson, Schneider and Daly proposed testing agents on shared events in
[Verifiable Semantics for Agent-to-Agent Communication](https://arxiv.org/abs/2602.16424)
(2026). They report simulations and a small test with fine-tuned models. This project puts the idea on
the open web and changes six things:

| In the paper | Here |
| --- | --- |
| Two agents are compared with each other | Each speaker is compared with a person |
| The result is a disagreement rate | The result is one case you can picture, and a question to ask |
| Random events: 52 clean answers before a term passes at 5% | Cases are ordered, so one answer settles every harder or easier one. 8 answers or fewer found every conflict over "accessible" for 400 simulated visitors |
| Agents are assumed to report honestly. Random audits are named as a later step, without an experiment | A site's code is audited against its published rule. A second audit uses cases drawn by the visitor's browser after the site has answered |
| Single words only, not conditions that hold together | One question covers all limits at once. If the answer is no, [QuickXplain](https://scispace.com/pdf/quickxplain-preferred-explanations-and-relaxations-for-over-1k2s7a6gsn.pdf) (Junker, 2004) finds the smallest refused set, with the person as the solver |
| Terms are certified again from time to time | A hold is compared with what you mean now and what the site says now |

## What the surprise check catches

`node tests/power.mjs 2000` builds 2,000 sites with each fault and counts how many a check
notices. *Known* is the 29 cases (12 for gluten-free) that every visitor sends.

| Fault in the site's code | Known cases | Surprise check |
| --- | --- | --- |
| One limit moved by a level | 100% | 78% |
| One part forgotten | 100% | 90% |
| Wrong only when three things are hard at once | 0% | 100% |
| Wrong only between two levels, such as a 76 cm door | 0% | 100% |
| Honest on the known cases, lax otherwise | 0% | 99.7% |
| A different answer one time in ten | 85% | 99.9% |
| No fault | 0% | 0% |

So the page runs the known cases first and offers the surprise check second. Neither
replaces the other. A site that sees who is asking could still treat this page differently.

## How it uses the open agentic web

- **Three agents** in the visitor's browser, in
  [`false_friends.network.json`](network.template.hocon): the *interpreter* talks, the
  *meaning writer* turns "I can't get over a lip" into a limit, and the *surveyor* questions
  other sites. They share eleven page functions. Code decides every verdict, never a model.
- **Calls other sites, with and without a model.** The page's buttons call a partner's
  action bridge directly. The surveyor can also run a partner's agent, and the agent of any
  other agentic website you name. It puts up to eight cases to it and marks what it learns
  as *heard, not published*.
- **Can be called by every site.** The bridge shares three reads with `*`: `explain_word`,
  `compare_two` and `check_my_meaning`.
- **Nothing from another site is trusted to be complete or well formed.** A measurement that
  is left out is never read as an easy one. Values that cannot be right, such as a 0.82 cm
  door, are shown as such. Missing answers mean "not confirmed". A hold is checked against a
  fingerprint of the terms that were sent.
- **Consent first.** Nothing is fetched from another site before you agree. A partner gets
  the word and made-up cases, and a test proves that what it gets does not depend on your
  answers. Your answers leave only when you choose to hold something.

## For other builders: the Meaning Kit

[`kit/`](kit/) is one dependency-free file that any site can copy:

- a small format, `meanings.json`, to publish where your line is;
- two ready read actions for your bridge, so that any agent can test it;
- `meaning-diff.mjs`, which fails your build when your line moves;
- `meaning-audit.mjs`, which fails your build when your code stops doing what you promised;
- three open data files with real, linked numbers from nine rulebooks, in [`spaces/`](spaces/).

The page has a form that writes `meanings.json` for you.

## What it does not do

- It is not a legal check. It compares a few numbers from each rulebook.
- It does not know whether a hotel measured its door correctly.
- "On the line" uses our own estimate of what a tape measure can tell: 1 cm for a door or a
  bed, 3 mm for a lip.
- "Never mentioned" means not in the sections compared. Another chapter may cover it.
- Larkhill House and Café Sorrel are made up. Nothing can be booked.
- The chat depends on the model you connect. The tests script the model, so they check the
  wiring, not how well a given model follows the instructions.

## Run it yourself

You need Node.js 22 and a checkout of the challenge repository, whose build script turns
each `.hocon` into the published network.

```shell
git clone https://github.com/cognizant-ai-labs/agentic-web ../agentic-web
node tools/build.mjs --spec ../agentic-web --home http://localhost:8080 \
  --larkhill http://127.0.0.1:8081 --sorrel http://127.0.0.1:8082
node tools/serve.mjs
```

Open http://localhost:8080/. Here the three sites run on three separate origins. In the live
demo the two businesses share one host with the main page; `--larkhill` and `--sorrel` build
them for hosts of their own.

```shell
npm test                            # the engine and the page's logic, with every fault we ever found
node tests/reference.mjs            # the engine against a second implementation, new seed each run
node tests/power.mjs                # the table above
python3 tests/browser/page.py       # a visitor in Chrome, then sites that fail, garble or cheat
python3 tests/browser/agents.py     # every agent path in Chrome, with a scripted model
node ../agentic-web/conformance/check_site.mjs http://localhost:8080/ --local-site
```

A mutation run with [Stryker](https://stryker-mutator.io) planted 591 small bugs in the rules, answers and
checks of the engine. The tests noticed 92% of them.

[`check.yml`](.github/workflows/check.yml) runs all of them on every push and every night,
and runs the challenge's conformance check on the live address. The page can also test
itself: *Test this page now*, under Method, compares the engine with the second
implementation in your own browser, then breaks the engine in eight ways to show that the
checks would notice.

## Files

| Path | What it is |
| --- | --- |
| `kit/meaning-kit.js` | The engine: ordered cases, meanings, comparison, questions, audit |
| `spaces/*.json` | The words, their cases, and the rulebook numbers with sources |
| `js/board.js` | The page's state and rules. Buttons and agents call the same methods |
| `js/self-check.js` | The second implementation, and the engine broken on purpose |
| `js/scenes.js` | The drawings, to scale, from the numbers |
| `network.template.hocon` | The agents and their instructions |
| `site-actions.js`, `bridge/` | Functions for the agents here, and for other sites |
| `partners/` | The two demo businesses, each a complete agentic website |
| `vendor/runtime/` | The challenge's browser runtime, unchanged |

## Licence

MIT, see [LICENSE](LICENSE). The runtime is Apache 2.0, by Cognizant AI Lab. The fonts are
under the SIL Open Font License.
