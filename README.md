# makefun-diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Albertard/makefun-diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Albertard/makefun-diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

Diff two texts faster: a faster drop-in for make.fun's own makefun-diff 1.0.0. `solve.js` answers exactly as makefun-diff does on every input, ~2.5x faster than the house baseline on the practice set.

## How it is faster

- Lines are mapped to small integers once (one `Map` pass), so the Myers search compares integers, never strings.
- The search keeps its V arrays as `Int32Array` snapshots (one per edit depth, stored as X+1 so 0 means "no path") instead of one linked-list path object per diagonal per depth, and backtracks from the snapshots instead of walking stored histories. No object is allocated inside the search loop.
- The snake at each depth is undone by count during backtracking, never by re-checking equality, so the script is byte-identical to the reference's even where equal lines sit next to an edit.

## Run it

```sh
MAKEFUN_INPUT_DIR=../kit/diff-speed-01-run-20261126-kit/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Verification

- Practice set: 4/4 answers byte-identical to `practice/reference/expected.json`.
- Fuzz: 610/610 small cases (including empty texts, missing trailing newlines, identical texts) byte-identical to the reference `makefun-diff` in the kit.
- Practice driver: ~1.0s for 4 cases vs ~2.5s for the house baseline on this machine (~2.5x).

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
