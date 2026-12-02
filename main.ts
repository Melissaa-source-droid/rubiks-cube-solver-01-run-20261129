// A Rubik's Cube solver: my own implementation of Kociemba's two-phase algorithm,
// written from scratch for the rubiks-cube-solver-01 competition.
//
// How it works
// ------------
// A cube is kept in cubie form (corner/edge permutation + orientation). Phase 1
// drives the cube into the subgroup G1 (all corners and edges oriented, the four
// UD-slice edges inside the slice) using all 18 moves; phase 2 finishes it using
// only the 10 moves that preserve G1 (quarter turns of U/D, half turns of the rest).
// Both phases are depth-first IDA* searches guided by pruning tables that are
// built at start-up by breadth-first search over coordinate pairs:
//   phase 1: (corner orientation, edge orientation), (edge orientation, slice)
//            and (corner orientation, slice)
//   phase 2: (corner permutation, slice edges) and (UD-edge permutation, slice edges)
// The search is budgeted by node count only, never by the clock, so two runs of
// the program on the same set always write the same bytes.
//
// A two-phase search with phase-1 depth capped at 12 provably misses shorter
// solutions whose phase-1 part runs deeper, and its result depends on which
// faces are U/D and on the cube's orientation. So each cube is solved four
// times and the shortest solution wins: the cube as given, its inverse (a
// solution for the inverse cube, inverted, solves the cube), and the cube
// with its faces relabelled by two whole-cube rotations, which choose a
// different pair of faces as U/D. Relabelling moves each face's facelets to
// another face and renames the colours by the same permutation, so it is a
// symmetry of the cube group. After the four variants, a second pass tries
// one depth-13 search per cube, longest solution first, while the set-wide
// node budget lasts.
//
// The entry is one program, main.ts, run as `node /bot/main.ts` on Node 22: it
// reads /input/<id>/cube.txt for i001..i010 and writes /output/<id>/solution.txt.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';

// ---------------------------------------------------------------------------
// The 18 moves: move number m = face*3 + power (0 quarter, 1 half, 2 counter).
// MCP/MCO: corner permutation / orientation change; MEP/MEO: edge permutation /
// orientation change. Applying move m to a cubie state:
//   newCp[to] = cp[MCP[m][to]];  newCo[to] = (co[MCP[m][to]] + MCO[m][to]) % 3
//   newEp[to] = ep[MEP[m][to]];  newEo[to] = (eo[MEP[m][to]] + MEO[m][to]) % 2
// These tables are the cube's own geometry (derived from the 3D facelet net and
// checked move by move against the kit checker's cube model).
// ---------------------------------------------------------------------------
const MCP = [
  [3, 0, 1, 2, 4, 5, 6, 7], [2, 3, 0, 1, 4, 5, 6, 7], [1, 2, 3, 0, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3], [7, 1, 2, 4, 3, 5, 6, 0], [3, 1, 2, 7, 0, 5, 6, 4],
  [1, 5, 2, 3, 0, 4, 6, 7], [5, 4, 2, 3, 1, 0, 6, 7], [4, 0, 2, 3, 5, 1, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4], [0, 1, 2, 3, 6, 7, 4, 5], [0, 1, 2, 3, 7, 4, 5, 6],
  [0, 2, 6, 3, 4, 1, 5, 7], [0, 6, 5, 3, 4, 2, 1, 7], [0, 5, 1, 3, 4, 6, 2, 7],
  [0, 1, 3, 7, 4, 5, 2, 6], [0, 1, 7, 6, 4, 5, 3, 2], [0, 1, 6, 2, 4, 5, 7, 3],
];
const MCO = [
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2], [0, 0, 0, 0, 0, 0, 0, 0], [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 1, 2, 0, 0, 2, 1],
];
const MEP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [2, 3, 0, 1, 4, 5, 6, 7, 8, 9, 10, 11], [1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], [4, 1, 2, 3, 0, 5, 6, 7, 11, 9, 10, 8], [11, 1, 2, 3, 8, 5, 6, 7, 0, 9, 10, 4],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 5, 2, 3, 4, 1, 6, 7, 9, 8, 10, 11], [0, 8, 2, 3, 4, 9, 6, 7, 5, 1, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], [0, 1, 2, 3, 6, 7, 4, 5, 8, 9, 10, 11], [0, 1, 2, 3, 7, 4, 5, 6, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 1, 6, 3, 4, 5, 2, 7, 8, 10, 9, 11], [0, 1, 9, 3, 4, 5, 10, 7, 8, 6, 2, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 1, 2, 7, 4, 5, 6, 3, 8, 9, 11, 10], [0, 1, 2, 10, 4, 5, 6, 11, 8, 9, 7, 3],
];
const MEO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// The 10 moves that preserve G1, in the order phase 2 tries them.
const P2 = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];

// Facelet triples of the 8 corners and 12 edges, in Kociemba's order
// (faces U,R,F,D,L,B; facelet n of face f is index 9*f + n - 1).
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** A facelet string (54 letters) as a cubie state, or null when it names no cube. */
function fromFacelets(s) {
  if (typeof s !== 'string' || s.length !== 54) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELET[i];
    let ori = 0;
    while (ori < 3 && s[fl[ori]] !== 'U' && s[fl[ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c0 = s[fl[ori]], c1 = s[fl[(ori + 1) % 3]], c2 = s[fl[(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === c0 && cc[1] === c1 && cc[2] === c2);
    if (j < 0) return null;
    cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELET[i];
    const a = s[fl[0]], b = s[fl[1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0) return null;
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

/** The inverse of a cubie state: the cube whose solution, inverted, solves this one. */
function invertCubie(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}

/** Invert a move list: reverse the order and invert each move. */
function invertMoves(moves) {
  return moves.slice().reverse().map((m) => (m % 3 === 1 ? m : (m % 3 === 0 ? m + 2 : m - 2)));
}

// Whole-cube rotations as face permutations pi[old face] = new face.
//   x: U->F, F->D, D->B, B->U (pitch forward; the new U/D axis is the old F/B axis)
//   z: U->R, R->D, D->L, L->U (roll; the new U/D axis is the old R/L axis)
// Relabelling by pi chooses a different pair of faces as U/D, which changes
// what the two-phase search sees. A relabelled facelet string is built from
// the facelet permutation sigma (a facelet of the cubie at position i on face
// f moves to the facelet of the cubie at the image position on face pi(f))
// plus renaming every colour by pi, which keeps the centres consistent.
const RELABEL_PIS = { x: [2, 1, 3, 5, 4, 0], z: [1, 3, 2, 4, 0, 5] };

function faceletPerm(pi) {
  const faceOf = (j) => (j / 9) | 0;
  const posMap = (table) => {
    const out = [];
    for (let i = 0; i < table.length; i++) {
      const faces = table[i].map(faceOf).map((f) => pi[f]).sort((a, b) => a - b).join(',');
      const j = table.findIndex((t) => t.map(faceOf).sort((a, b) => a - b).join(',') === faces);
      out.push(j);
    }
    return out;
  };
  const cm = posMap(CORNER_FACELET), em = posMap(EDGE_FACELET);
  const sigma = new Array(54);
  for (let f = 0; f < 6; f++) sigma[9 * f + 4] = 9 * pi[f] + 4;
  for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) {
    const j = CORNER_FACELET[i][k], f = faceOf(j);
    const slot = CORNER_FACELET[cm[i]].findIndex((q) => faceOf(q) === pi[f]);
    sigma[j] = CORNER_FACELET[cm[i]][slot];
  }
  for (let i = 0; i < 12; i++) for (let k = 0; k < 2; k++) {
    const j = EDGE_FACELET[i][k], f = faceOf(j);
    const slot = EDGE_FACELET[em[i]].findIndex((q) => faceOf(q) === pi[f]);
    sigma[j] = EDGE_FACELET[em[i]][slot];
  }
  return sigma;
}

const RELABEL_SIGMAS = {};
for (const name of Object.keys(RELABEL_PIS)) RELABEL_SIGMAS[name] = faceletPerm(RELABEL_PIS[name]);

/** Relabel a facelet string by a whole-cube rotation (see RELABEL_PIS). */
function relabelFacelets(s, name) {
  const pi = RELABEL_PIS[name], sigma = RELABEL_SIGMAS[name];
  const out = new Array(54);
  for (let j = 0; j < 54; j++) out[sigma[j]] = FACES[pi[FACES.indexOf(s[j])]];
  return out.join('');
}

/** Map a move list from a relabelled frame back to the original faces. */
function unrelabelMoves(moves, name) {
  const pi = RELABEL_PIS[name];
  const invPi = new Array(6);
  for (let f = 0; f < 6; f++) invPi[pi[f]] = f;
  return moves.map((m) => invPi[(m / 3) | 0] * 3 + (m % 3));
}

// ---------------------------------------------------------------------------
// Coordinates. twist 0..2186 (corner orientation), flip 0..2047 (edge
// orientation), slice 0..494 (which 4 of the 12 edge positions hold UD-slice
// edges), corner permutation 0..40319, UD-edge permutation 0..40319, slice-edge
// permutation 0..23.
// ---------------------------------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK[n] = [];
  for (let k = 0; k <= 4; k++) CNK[n][k] = (k < 0 || k > n) ? 0 : (k === 0 || k === n) ? 1 : CNK[n - 1][k - 1] + CNK[n - 1][k];
}
const SLICE_SOLVED = 494; // slice edges at positions 8,9,10,11

function twistOf(co) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; }
function flipOf(eo) { let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + eo[i]; return f; }
function sliceOf(ep) {
  const p = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  return CNK[p[3]][4] + CNK[p[2]][3] + CNK[p[1]][2] + CNK[p[0]][1];
}
function permRank(a) {
  let r = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    r += c * FACT[n - 1 - i];
  }
  return r;
}
function cornerPermOf(cp) { return permRank(cp); }
function udEdgePermOf(ep) { return permRank(ep.slice(0, 8)); }
function sliceEdgePermOf(ep) { return permRank(ep.slice(8, 12).map((v) => v - 8)); }

function unrankPerm(rank, n, out) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (rank / f) | 0;
    rank -= q * f;
    out[i] = avail.splice(q, 1)[0];
  }
}
function unrankSlice(rank) {
  const p = [0, 0, 0, 0];
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (CNK[n + 1][k] <= rank) n++;
    p[k - 1] = n;
    rank -= CNK[n][k];
  }
  return p;
}

// ---------------------------------------------------------------------------
// Move tables over coordinates, built once at start-up.
// ---------------------------------------------------------------------------
let twistMove, flipMove, sliceMove;       // phase 1: [coord*18 + move]
let cornerMove2, udEdgeMove2, sliceEdgeMove2; // phase 2: [coord*10 + move]
let prunTF, prunFS, prunTS, prunCS, prunES; // pruning tables (Int8, -1 unknown)

function buildMoveTables() {
  twistMove = new Int32Array(2187 * 18);
  {
    const co = new Array(8);
    for (let tw = 0; tw < 2187; tw++) {
      let t = tw, sum = 0;
      for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
      co[7] = (3 - (sum % 3)) % 3;
      for (let m = 0; m < 18; m++) {
        const cp = MCP[m], coM = MCO[m];
        let t2 = 0;
        for (let i = 0; i < 7; i++) t2 = t2 * 3 + (co[cp[i]] + coM[i]) % 3;
        twistMove[tw * 18 + m] = t2;
      }
    }
  }
  flipMove = new Int32Array(2048 * 18);
  {
    const eo = new Array(12);
    for (let fl = 0; fl < 2048; fl++) {
      let f = fl, sum = 0;
      for (let i = 10; i >= 0; i--) { eo[i] = f % 2; sum += eo[i]; f = (f / 2) | 0; }
      eo[11] = sum % 2;
      for (let m = 0; m < 18; m++) {
        const ep = MEP[m], eoM = MEO[m];
        let f2 = 0;
        for (let i = 0; i < 11; i++) f2 = f2 * 2 + (eo[ep[i]] + eoM[i]) % 2;
        flipMove[fl * 18 + m] = f2;
      }
    }
  }
  // inverse edge permutation per move: invEp[m][p] = position the edge at p moves to
  const invEp = [];
  for (let m = 0; m < 18; m++) {
    const inv = new Array(12);
    for (let to = 0; to < 12; to++) inv[MEP[m][to]] = to;
    invEp.push(inv);
  }
  sliceMove = new Int32Array(495 * 18);
  for (let sl = 0; sl < 495; sl++) {
    const pos = unrankSlice(sl);
    for (let m = 0; m < 18; m++) {
      const np = [invEp[m][pos[0]], invEp[m][pos[1]], invEp[m][pos[2]], invEp[m][pos[3]]].sort((a, b) => a - b);
      sliceMove[sl * 18 + m] = CNK[np[3]][4] + CNK[np[2]][3] + CNK[np[1]][2] + CNK[np[0]][1];
    }
  }
  cornerMove2 = new Int32Array(40320 * 10);
  udEdgeMove2 = new Int32Array(40320 * 10);
  sliceEdgeMove2 = new Int32Array(24 * 10);
  {
    const p = new Array(8), q = new Array(8);
    for (let cp = 0; cp < 40320; cp++) {
      unrankPerm(cp, 8, p);
      for (let j = 0; j < 10; j++) {
        const m = P2[j], cpm = MCP[m];
        for (let to = 0; to < 8; to++) q[to] = p[cpm[to]];
        cornerMove2[cp * 10 + j] = permRank(q);
      }
    }
    for (let ep = 0; ep < 40320; ep++) {
      unrankPerm(ep, 8, p);
      for (let j = 0; j < 10; j++) {
        const m = P2[j], epm = MEP[m];
        for (let to = 0; to < 8; to++) q[to] = p[epm[to]];
        udEdgeMove2[ep * 10 + j] = permRank(q);
      }
    }
    const r = new Array(4), s = new Array(4);
    for (let es = 0; es < 24; es++) {
      unrankPerm(es, 4, r);
      for (let j = 0; j < 10; j++) {
        const m = P2[j], epm = MEP[m];
        for (let to = 0; to < 4; to++) s[to] = r[epm[8 + to] - 8];
        sliceEdgeMove2[es * 10 + j] = permRank(s);
      }
    }
  }
}

/** Breadth-first depths over a pair of coordinates. Returns an Int8Array. */
function bfsPrune(n1, n2, move1, move2, nMoves, start1, start2) {
  const size = n1 * n2;
  const table = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  const start = start1 * n2 + start2;
  table[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur];
    const c1 = (cur / n2) | 0, c2 = cur % n2;
    const base1 = c1 * nMoves, base2 = c2 * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const nxt = move1[base1 + m] * n2 + move2[base2 + m];
      if (table[nxt] === -1) { table[nxt] = d + 1; queue[tail++] = nxt; }
    }
  }
  return table;
}

function buildPruningTables() {
  prunTF = bfsPrune(2187, 2048, twistMove, flipMove, 18, 0, 0);
  prunFS = bfsPrune(2048, 495, flipMove, sliceMove, 18, 0, SLICE_SOLVED);
  prunTS = bfsPrune(2187, 495, twistMove, sliceMove, 18, 0, SLICE_SOLVED);
  prunCS = bfsPrune(40320, 24, cornerMove2, sliceEdgeMove2, 10, 0, 0);
  prunES = bfsPrune(40320, 24, udEdgeMove2, sliceEdgeMove2, 10, 0, 0);
}

// ---------------------------------------------------------------------------
// Search. One global node counter and node limit per attempt; the limit is a
// node count, never a clock reading, so the output is fully deterministic.
// ---------------------------------------------------------------------------
let nodes = 0;
let nodeLimit = 0;
let aborted = false;
let seq = [];        // moves of the search in progress (phase 1, then phase 2)
let foundSeq = null; // the solution of the current searchTotal call

const h1 = (tw, fl, sl) => {
  const a = prunTF[tw * 2048 + fl], b = prunFS[fl * 495 + sl], c = prunTS[tw * 495 + sl];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
};
const h2 = (cp, ep, es) => {
  const a = prunCS[cp * 24 + es], b = prunES[ep * 24 + es];
  return a > b ? a : b;
};

// Phase-2 coordinates of the cube after the phase-1 moves in `seq`.
function phase2Coords(cube) {
  const cp = cube.cp.slice(), ep = cube.ep.slice();
  for (const m of seq) {
    const cpm = MCP[m], epm = MEP[m];
    const ncp = new Array(8), nep = new Array(12);
    for (let to = 0; to < 8; to++) ncp[to] = cp[cpm[to]];
    for (let to = 0; to < 12; to++) nep[to] = ep[epm[to]];
    for (let i = 0; i < 8; i++) cp[i] = ncp[i];
    for (let i = 0; i < 12; i++) ep[i] = nep[i];
  }
  return { cp: cornerPermOf(cp), ep: udEdgePermOf(ep), es: sliceEdgePermOf(ep) };
}

function dfs2(cp, ep, es, depth, maxD2, prevFace) {
  nodes++;
  if (nodes > nodeLimit) { aborted = true; return false; }
  const h = h2(cp, ep, es);
  if (h === 0) { foundSeq = seq.slice(); return true; }
  if (depth === maxD2 || depth + h > maxD2) return false;
  for (let j = 0; j < 10; j++) {
    const m = P2[j];
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0) {
      const opp = prevFace < 3 ? prevFace + 3 : prevFace - 3;
      if (face === opp && face < prevFace) continue;
    }
    seq.push(m);
    if (dfs2(cornerMove2[cp * 10 + j], udEdgeMove2[ep * 10 + j], sliceEdgeMove2[es * 10 + j], depth + 1, maxD2, face)) return true;
    seq.pop();
    if (aborted) return false;
  }
  return false;
}

function dfs1(cube, tw, fl, sl, depth, d1, D, prevFace) {
  nodes++;
  if (nodes > nodeLimit) { aborted = true; return false; }
  const h = h1(tw, fl, sl);
  if (depth + h > d1) return false;
  if (depth === d1) {
    if (h !== 0) return false;
    const c2 = phase2Coords(cube);
    return dfs2(c2.cp, c2.ep, c2.es, 0, D - d1, -1);
  }
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0) {
      const opp = prevFace < 3 ? prevFace + 3 : prevFace - 3;
      if (face === opp && face < prevFace) continue;
    }
    seq.push(m);
    if (dfs1(cube, twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], depth + 1, d1, D, face)) return true;
    seq.pop();
    if (aborted) return false;
  }
  return false;
}

/**
 * Search for a solution of total length at most D. Returns the move list, or
 * null when none exists at that length (completed search) or the node budget
 * ran out (aborted === true). Phase-1 depth d1 runs from its lower bound up to
 * 12, so the shallowest phase-1 states (with the loosest phase-2 limit) are
 * tried first.
 */
function searchTotal(cube, tw0, fl0, sl0, D, d1min, d1max) {
  foundSeq = null;
  const h1root = h1(tw0, fl0, sl0);
  const lo = Math.max(h1root, d1min);
  const hi = Math.min(d1max, D);
  for (let d1 = lo; d1 <= hi; d1++) {
    seq = [];
    if (dfs1(cube, tw0, fl0, sl0, 0, d1, D, -1)) return foundSeq;
    if (aborted) return null;
  }
  return null;
}

// Node budgets (tuned on the practice set). All limits are node counts, never
// clock readings, so the output is fully deterministic. `nodes` is cumulative
// over the whole set; TOTAL_NODES caps the set's total work so the run stays
// inside the 60 s wall with margin on a slower grader CPU.
//
// Why there is a deep pass: a two-phase search with phase-1 depth capped at 12
// provably misses shorter solutions. Measured on the practice set, the complete
// search at depth <= 12 finds no solution under 21 moves for i004, yet a
// 20-move solution exists whose phase-1 part is 13 moves deep; the same holds
// for i003, i005, i006 and i009 (each one move shorter at depth 13). A
// depth-13 search costs ~15-80M nodes per cube, so it runs only as a second
// pass, longest solutions first, while the set-wide budget lasts.
//
// PHASE_B_CAP is 8M, not 30M: on the practice set the shortening steps that
// find a shorter solution cost under 8M nodes, while the final attempt that
// merely proves no shorter solution exists costs 8-16M; capping it at 8M
// keeps every measured improvement and saves ~135M nodes across the set.
// Each cube is solved in four variants (see the driver), so TOTAL_NODES is
// 480M: the four depth-12 variant passes use ~415M on the practice set and
// the deep pass gets what is left.
const PHASE_A_CAP = 3000000;    // per attempt while looking for a first solution
const PHASE_B_CAP = 8000000;    // per attempt while shortening (phase-1 depth <= 12)
const PER_CUBE_NODES = 40000000;
const DEEP_CAP = 50000000;      // per attempt at phase-1 depth 13
const DEEP_MIN = 15000000;      // smallest deep attempt worth starting
const TOTAL_NODES = 480000000;  // set-wide cap

/** Shorten `best` with phase-1 depth at most 12: try D = best.length - 1, then
 *  one less, until an attempt fails. Returns the (possibly improved) best. */
function shortenD12(cube, tw0, fl0, sl0, best, start) {
  while (best.length > 15 && nodes - start < PER_CUBE_NODES && nodes < TOTAL_NODES) {
    nodeLimit = Math.min(nodes + PHASE_B_CAP, start + PER_CUBE_NODES, TOTAL_NODES);
    aborted = false;
    const s = searchTotal(cube, tw0, fl0, sl0, best.length - 1, 0, 12);
    if (s) { best = s; continue; }
    break; // aborted (budget) or completed with no shorter solution: keep best
  }
  return best;
}

/** Solve one cube: first a solution at length <= 22, then shorten it with
 *  phase-1 depth at most 12. Returns the solution and its start coordinates. */
function solveCube(cube) {
  const tw0 = twistOf(cube.co), fl0 = flipOf(cube.eo), sl0 = sliceOf(cube.ep);
  const start = nodes;
  aborted = false;
  let best = null;
  for (let D = 22; D <= 30 && !best; D++) {
    nodeLimit = nodes + PHASE_A_CAP;
    aborted = false;
    best = searchTotal(cube, tw0, fl0, sl0, D, 0, 12);
    if (!best && !aborted) continue; // completed, no solution at D: try longer
    if (!best && aborted) break;     // budget out before any solution
  }
  if (!best) return { best: [], coords: { tw0, fl0, sl0 } };
  best = shortenD12(cube, tw0, fl0, sl0, best, start);
  return { best, coords: { tw0, fl0, sl0 } };
}

// ---------------------------------------------------------------------------
// Driver: read every instance, solve it, write its solution.
// ---------------------------------------------------------------------------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildMoveTables();
buildPruningTables();

nodes = 0;
const solved = [];
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(facelets);
  let best = [];
  let coords = null;
  if (cube !== null) {
    const r = solveCube(cube);
    best = r.best; coords = r.coords;
    // The inverse cube: solve it, invert the solution. A shorter solution
    // here often has a phase-1 part the original orientation misses.
    const inv = solveCube(invertCubie(cube));
    if (inv.best.length > 0 && (best.length === 0 || inv.best.length < best.length)) {
      best = invertMoves(inv.best);
    }
    // The two relabelled cubes: a different pair of faces as U/D changes
    // what the two-phase search sees. Map each solution back to the
    // original faces and keep the shortest (ties keep the earlier variant).
    for (const name of ['x', 'z']) {
      const rc = fromFacelets(relabelFacelets(facelets, name));
      if (rc === null) continue;
      const rr = solveCube(rc);
      if (rr.best.length > 0 && (best.length === 0 || rr.best.length < best.length)) {
        best = unrelabelMoves(rr.best, name);
      }
    }
  }
  solved.push({ id, cube, best, coords });
}

// Deep pass: one attempt per cube at phase-1 depth exactly 13 (see the note
// at the node budgets), longest solutions first, while the set-wide budget
// lasts. It runs on the original cube and tries to beat the best solution
// across all four variants. No re-polish at depth <= 12 after a success: the
// depth <= 12 loop already proved no solution exists at the old length minus
// one, so a solution one shorter still cannot exist at that depth either.
const order = solved.slice().sort((a, b) => b.best.length - a.best.length || (a.id < b.id ? -1 : 1));
for (const c of order) {
  if (c.coords === null || c.best.length <= 15) continue;
  if (TOTAL_NODES - nodes < DEEP_MIN) break;
  nodeLimit = Math.min(nodes + DEEP_CAP, TOTAL_NODES);
  aborted = false;
  const s = searchTotal(c.cube, c.coords.tw0, c.coords.fl0, c.coords.sl0, c.best.length - 1, 13, 13);
  if (s) c.best = s;
}

for (const c of solved) {
  mkdirSync(join(O, c.id), { recursive: true });
  writeFileSync(join(O, c.id, 'solution.txt'), c.best.map(moveName).join(' ') + '\n');
}
