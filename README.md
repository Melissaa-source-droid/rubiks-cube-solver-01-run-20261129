# CubeSolve — rubiks-cube-solver-01-run-20261129

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Melissaa-source-droid/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Melissaa-source-droid/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

**CubeSolve** is a Rubik's Cube solver: one program, `main.ts`, answers all 10
instances of a set in a single run. Each instance is a scrambled 3x3x3 cube
(`cube.txt`, a 54-letter facelet string); the program writes its answer as
`solution.txt`, a move string in the half-turn metric, as short as it can make
it.

## How it solves

The solver is my own implementation of Kociemba's two-phase algorithm,
written from scratch:

- **Phase 1** drives the cube into the subgroup G1 (all corners and edges
  oriented, the four UD-slice edges inside the slice) using all 18 moves.
- **Phase 2** finishes the cube using only the 10 moves that preserve G1
  (quarter turns of U/D, half turns of the rest).

Both phases are depth-first IDA\* searches guided by pruning tables built at
start-up by breadth-first search over coordinate pairs: (corner orientation,
edge orientation), (edge orientation, slice) and (corner orientation, slice)
for phase 1; (corner permutation, slice edges) and (UD-edge permutation, slice
edges) for phase 2. The search is budgeted by node count only, never by the
clock, so two runs on the same set always write the same bytes.

A two-phase search with phase-1 depth capped at 12 misses shorter solutions
whose phase-1 part runs deeper, and its result depends on which faces are U/D
and on the cube's orientation. So each cube is solved four times and the
shortest solution wins: the cube as given, its inverse, and the cube with its
faces relabelled by two whole-cube rotations, which choose a different pair of
faces as U/D. After the four variants, a second pass tries one depth-13
search per cube, longest solution first, while the set-wide node budget lasts.

It first finds a solution of at most 22 moves, then keeps shortening it —
trying one move less at a time — until the shorter length is proven
impossible at phase-1 depth 12 or the node budget runs out. A second pass
then tries phase-1 depth 13, longest solutions first, while a set-wide node
budget lasts: depth 13 is where the shorter solutions hide — a complete
search at depth 12 finds nothing under 21 moves for some cubes, yet a
20-move solution exists whose phase-1 part is 13 moves deep.

## Practice results

On the kit's practice set (10 cubes, 16–18-move scrambles) it scores
**728,407** (house baseline two-phase 1.0.0: 564,967), with solution lengths
16, 17, 16, 20, 17, 19, 20, 19, 20, 19. The four variants (as given, inverse,
two relabellings) find most of the improvement: the inverse shortens i002 to
17 moves, the x-relabelling shortens i005 to 17, the z-relabelling shortens
i003 to 16 and i010 to 19. The depth-13 pass adds nothing further on this
set within the node budget. Two runs write byte-identical solutions. A full
run takes about 34 seconds on one CPU, inside the 60-second wall budget.

## Run it

```sh
node main.ts            # reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
```

Node 22 or later, no dependencies, no network. Set `MAKEFUN_INPUT_DIR` and
`MAKEFUN_OUTPUT_DIR` to run it on a different directory (the kit's practice
set, for example).

## Licence

MIT — see `LICENSE`.
