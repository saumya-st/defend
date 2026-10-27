# Defend

**Vibe code freely, but prove you understand it.**

Defend makes a small change to your code, runs your tests, and asks you what breaks. The test run is the answer key, so your grade is a fact, not a chatbot's opinion. Over time it builds an **understanding coverage** score for your codebase: the share of your code you have actually proven you understand.

```
◇  Question 1 of 3  src/cart.js · changed recently
│
│  13   export function applyCoupon(amount, coupon, today = new Date()) {
│  14     if (!coupon) return amount
│  15     if (coupon.expires < today) return amount
│  16 -   const off = Math.min((amount * coupon.percent) / 100, coupon.maxOff ?? Infinity)
│     +   const off = Math.min((amount * coupon.percent) / 100, coupon.maxOff || Infinity)
│  17     return Math.round(amount - off)
│  18   }
│
◆  In applyCoupon(), line 16: `??` changed to `||`. What happens when you run your tests?
│  ○ coupon takes a percentage off
│  ○ total adds shipping after the discount
│  ○ coupon discount is capped at maxOff
│  ● No test fails: this bug would slip through
└
◆  Right. No test caught this change.
   Every test still passes, so nothing in your tests checks this line.
   Add a test where the value is 0, "" or false: `??` keeps those, `||` replaces them.
```

## Why

AI writes a lot of our code now. It is easy to ship code that works without knowing *why* it works, and that shows the moment someone asks "what happens if this line changes?" in a code review or an interview.

Asking a chatbot to explain your code does not fix that: it explains, you nod, and nothing checks whether you understood. Defend checks. It uses **mutation testing**, an established way to measure how good tests are, and turns it around to measure the person instead.

## How it works

```
 git history ──► pick a function ──► make small changes ──► run your tests on each one
                      ▲                                             │
                      │                                             ▼
              spaced repetition ◄── record your answer ◄── ask you what breaks
                      │
                      ▼
            understanding coverage
```

1. **Pick a function.** Recently changed code first, then reviews that are due, then code you have never been asked about.
2. **Make a small change** (a *mutant*) by editing the syntax tree: `>=` becomes `>`, `&&` becomes `||`, a `!` disappears, a call is removed, `a?.b` becomes `a.b`. There are 13 kinds of change.
3. **Run your tests** on the changed code and record exactly which tests fail. Then put your file back, byte for byte.
4. **Ask you a question whose answer is already known**, and grade it against the test run.
5. **Schedule a review.** Right answers push the next review further out (1, 3, 7, 14, 30 days); wrong answers bring it back. If the function changes later, your old answer no longer counts.

### Questions

| Type | You see | You answer |
|---|---|---|
| **Which test fails?** | the change, highlighted | which of your real tests catches it, or that none does |
| **Spot the bug** | the changed function with no hint | which line now has the bug |

When no test catches a change, Defend says what kind of test would.

## Install

Defend needs Node.js 22.18 or newer.

```bash
git clone https://github.com/saumya-st/defend.git
cd defend
npm install
npm run build
npm link        # makes the `defend` command available everywhere
```

## Use

In the project you want to be quizzed on:

```bash
defend init                       # detect your test runner, write defend.config.json
defend quiz                       # answer 3 questions
defend quiz -n 5 src/cart.ts      # 5 questions about one file
defend status                     # your understanding coverage
defend mutants src/cart.ts --run  # mutation score for one file
```

`defend status` shows coverage per file and per function:

```
  Understanding coverage  ██████████░░░░░░░░░░ 50%
  14 of 28 lines in functions you have proven you understand

  ✓ 4 understood  ·  ~ 1 learning  ·  ! 0 changed since  ·  · 2 not asked yet

  src/cart.js   ██████░░░░  64.7%
                ✓ subtotal  ✓ shipping  ~ applyCoupon  ✓ total
  src/users.js  ███░░░░░░░  27.3%
                · displayName  ✓ canCheckout  · rememberLastOrder
```

`defend status --json` prints the same data for scripts and CI.

## Test runners

| Runner | Detected from | What Defend reads |
|---|---|---|
| node:test | `"test": "node --test"` | each test's name and assertion message, through a small built-in reporter |
| Vitest | `vitest` in dependencies | the JSON report; only tests related to the changed file run |
| Jest | `jest` in dependencies | the JSON report; only tests related to the changed file run |
| anything else | any other `test` script | pass or fail only, so questions are "spot the bug" |

Your tests must pass before a quiz, because they are the answer key.

## Safety

Defend edits your source files while it works, so it is careful to put them back:

- the original is backed up to `.defend/backup/` before any change, and an in-flight marker is written;
- the original is restored in a `finally` block and on Ctrl+C;
- if a run is ever killed hard, the next `defend` command restores the file first;
- after restoring, the file's hash is checked against the original.

Your progress lives in `.defend/state.json`, which `defend init` adds to `.gitignore`.

## Defend on Defend

Defend is tested with Defend. Running `defend mutants src/core/schedule.ts --run` on this repo first scored **85%**, and one survivor showed that no test covered the top review box. After adding that test, the score is **90%**. The remaining survivors are equivalent mutants, changes that cannot alter behaviour, such as `box ?? 0` becoming `box || 0` when `box` can only be a number.

## Project layout

```
src/core/       parsing, mutants, test runners, scheduling, coverage (no terminal I/O)
src/commands/   init, quiz, status, mutants
src/ui/         rendering for the terminal
examples/shop/  a small project used in demos and integration tests
docs/           architecture and design decisions
```

Read [docs/architecture.md](docs/architecture.md) for how the pieces fit, and [docs/decisions.md](docs/decisions.md) for why they are built this way.

## Development

```bash
npm test            # unit and integration tests
npm run typecheck
npm run lint
node src/cli.ts     # run from source; Node strips the TypeScript types
```

## Roadmap

- A web view with a heatmap of the codebase.
- A GitHub Action that asks a pull request's author a few questions before merge.
- Optional AI-graded "explain why" questions, kept separate from the test-graded core.
- Python support.

## License

[MIT](LICENSE)
