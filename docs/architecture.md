# Architecture

Defend answers one question about a codebase: **which parts of this code does the author actually understand?**

It does that without trusting anyone's opinion, including an AI's. It changes the real code in a small way (a *mutation*), runs the real tests, and asks the author to predict what happens. The test run is the answer key.

## The core loop

```
 git history ──► pick a code unit ──► generate mutants ──► run tests on each mutant
                      ▲                                            │
                      │                                            ▼
              spaced repetition ◄── record result ◄── quiz the author on one mutant
                      │
                      ▼
            understanding coverage (defend status)
```

1. **Pick a unit.** A *unit* is one function or method. Defend prefers units that changed in recent commits, units that are due for review, and units never quizzed before.
2. **Generate mutants.** Small, realistic bugs: `>=` becomes `>`, `&&` becomes `||`, a `!` disappears, a call statement is removed, `a?.b` becomes `a.b`, and so on. Mutations are made on the syntax tree, not with find-and-replace, so they always land on real code.
3. **Run the tests on each mutant.** The file is changed on disk, the project's own test command runs, and the file is restored byte for byte. Each mutant ends up *killed* (some tests failed, and we know which) or *survived* (all tests still pass).
4. **Ask a question whose answer is known.** For example: "If line 12 changed from `>=` to `>`, which test fails?" The options are real test names. The correct answer came from step 3, so grading never involves guessing.
5. **Record and schedule.** Right answers move the unit up a Leitner box (review again in 1, 3, 7, 14, 30 days); wrong answers send it back. If the code changes later, the old proof no longer counts.
6. **Report coverage.** *Understanding coverage* is the share of code lines that sit in units the author has proven they understand, the way test coverage is the share of lines the tests run.

## Question types (v1)

| Type | What the author sees | Answer key |
|---|---|---|
| **Which test fails?** | the original line, the mutated line, and a list of real test names plus "no test fails" | the tests that actually failed on that mutant |
| **Spot the bug** | the mutated function with no hint, and four of its lines to choose from | the line Defend changed |

A survived mutant is a lesson of its own: the tests do not protect that line. Defend says so and shows the line.

## Modules

```
src/
  cli.ts              argument parsing and command dispatch
  commands/
    init.ts           detect the test runner, write defend.config.json, run a baseline
    quiz.ts           the interactive loop
    status.ts         understanding coverage per file
    mutants.ts        list or run every mutant in a file (mutation-testing report)
  core/
    parse.ts          source text to a Babel syntax tree
    units.ts          find functions and methods; hash their source
    mutate.ts         mutation operators; each mutant is a text edit (start, end, replacement)
    guard.ts          crash-safe apply and restore of a mutated file
    runner.ts         run the test command and read which tests failed
    reporters/        small adapters per test runner (node:test, vitest, jest)
    git.ts            changed files and line ranges from recent commits
    select.ts         choose the next unit and mutant to ask about
    question.ts       build a question from a mutant and its test outcome
    schedule.ts       Leitner boxes, due dates, mastery
    coverage.ts       understanding coverage
    state.ts          read and write .defend/state.json
    config.ts         defend.config.json
  ui/
    render.ts         code snippets with line numbers and diffs
examples/shop/        a tiny project with tests, used for demos and integration tests
```

`core/` has no terminal input or output, so every piece of it can be unit-tested. `commands/` and `ui/` are thin.

## Data

- `defend.config.json` (committed): test runner, test command, which files to include.
- `.defend/state.json` (not committed, it is personal): per-unit Leitner box, due date, code hash at the time of the last answer, and answer history.
- `.defend/inflight.json` (only while a mutant is on disk): which file is mutated and where its backup is.

## Safety

Defend edits source files, so it must never leave a mutant behind.

- Before writing a mutant, the original file is copied to `.defend/backup/` and `.defend/inflight.json` records it.
- The original is restored in a `finally` block, and on `SIGINT`/`SIGTERM`.
- Every command starts by checking for `inflight.json`; if a previous run crashed, the original is restored first.
- After restoring, the file's hash is compared with the original's.

## Test runners

| Runner | How failing tests are read |
|---|---|
| node:test | a small custom reporter shipped with Defend that prints one JSON line per test |
| vitest | `--reporter=json --outputFile` |
| jest | `--json --outputFile` |
| anything else | exit code only (killed or survived, without test names) |

## Out of scope for v1

- An AI grader for free-text "explain why" answers (planned, optional, off by default).
- A web dashboard with a heatmap of the codebase.
- A GitHub Action that asks a pull request's author three questions before merge.
- Languages other than JavaScript and TypeScript.
