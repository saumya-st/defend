# Design decisions

Short records of choices that shaped Defend, and why.

## 1. Grade by running code, not by asking a model

Any chatbot can explain code and judge an answer, but its judgement is an opinion and it can be confidently wrong. Defend's answer key is a real test run on a real mutant, so a grade is a fact. An AI grader may be added later for free-text answers, but the core never depends on one.

## 2. Mutation testing as the question generator

Mutation testing is an established way to measure test quality: inject a small bug, see whether the tests notice. Defend reuses the same machinery to measure a *person*: inject a small bug, see whether the author can predict what notices. Every mutant produces a question and an answer key for free.

## 3. Mutate the syntax tree, edit the text

Mutants are found by walking a Babel syntax tree, so `>=` inside a string or comment is never touched. The mutation itself is applied as a plain text edit at the node's position, so formatting, comments and line numbers stay exactly as the author wrote them. Line numbers matter because questions point at them.

## 4. Functions are the unit of understanding

Files are too coarse ("I understand cart.js" says little) and single lines are too fine. A function has a name the author recognises and a clear job, which makes it the natural thing to quiz and to colour on a coverage map.

## 5. Proof expires when code changes

Each answer stores a hash of the function's source. If the function changes, the old answer no longer proves anything about the new code, so the function counts as not yet understood until it is quizzed again.

## 6. Leitner boxes over SM-2

SM-2 (Anki's algorithm) tunes intervals per card with an ease factor. Leitner boxes use fixed intervals (1, 3, 7, 14, 30 days) and are easy to explain and reason about. With a handful of reviews per function, the extra precision of SM-2 would not show.

## 7. Restore files defensively

A tool that edits source files and leaves a bug behind would be worse than useless. Backups, an in-flight marker, signal handlers and a hash check after restore make that failure mode very hard to hit.

## 8. Plain Node, no build step to run locally

Node 24 runs TypeScript directly by stripping types, so `node src/cli.ts` works during development. `tsc` still type-checks everything and builds `dist/` for publishing.

## 9. Run only related tests for each mutant

Each mutant needs a full test run, and running a whole suite for every one is slow: about 5 seconds per mutant on Defend's own suite. Vitest (`related`) and Jest (`--findRelatedTests`) can run only the tests that import the changed file, which halved the time. node:test has no such option, but its runs are already fast.

## 10. Accept equivalent mutants instead of hiding them

Some changes cannot alter behaviour, for example `box ?? 0` becoming `box || 0` when `box` is always a number. These *equivalent mutants* survive every test. Detecting them in general is undecidable, so Defend does not try; in a quiz, "no test fails" is still the correct and useful answer, because it is true.
