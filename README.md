[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/DLiiMaGaming/diff-speed-20261127/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/DLiiMaGaming/diff-speed-20261127/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# diff-speed-20261127

A faster drop-in for make.fun's makefun-diff 1.0.0: `solve.js` returns exactly
makefun-diff's patch for every `{old, new}` — same lines, same Myers greedy
search with deletion-before-insertion tie-break, same hunks — but finds the
edit script over one flat `Int32Array` of V history instead of one linked-list
path object per `(d, k)`, with lines compared as strings directly (no
interning table) and the patch assembled without per-line allocations.

Entry for the [make.fun bounty "Diff two texts faster, 27 November 2026"](https://make.fun/bounty/diff-speed-01-run-20261126).

## How it works

- **Exact Myers, flat V history:** the greedy search of makefun-diff 1.0.0 is
  replayed verbatim — same diagonals, same deletion-wins-ties rule, no edge
  pruning — but the furthest-x table is one flat `Int32Array` (row `d` at
  index `d*d`), reused across cases, so no path object is ever allocated.
- **Guard-free interior:** the two edge diagonals are handled outside the
  `k` loop; the interior carries its insertion candidate in a register
  (the deletion candidate for `k` is the previous iteration's insertion
  candidate) and runs with a single-bound snake.
- **Byte-level single-pass:** lines are split once and compared as strings;
  the patch is pushed as pieces and joined once, with no per-line string
  built along the way.

## Measured (local, same machine, dev methodology: 3 timed runs, net of the
null-entry median)

| set | entry cpu_us | house baseline cpu_us |
| --- | --- | --- |
| practice (4 cases, 4/4 identical) | 1,020,000 | 2,135,000 |
| second set, fresh seed (4 cases, 4/4 identical) | 1,478,000 | 2,531,000 |

Faster than makefun-diff 1.0.0 on both windows, so not a one-window
curve-fit.

## Layout

- `solve.js` — the entry: dependency-free ES module, `run(input)`.
- `main.ts` — the driver: reads `/input/cases.json`, answers each case with
  `run`, writes `/output/answers.json` (Node 22).
