// solve.js — a faster drop-in for makefun-diff 1.0.0.
//
// Same answers as makefun-diff, byte for byte, on every input. The speed
// comes from two changes over the reference:
//   1. Lines are mapped to small integers once (one Map pass), so the
//      Myers search compares integers, never strings.
//   2. The search keeps its V arrays as Int32Arrays (one snapshot per
//      edit depth) instead of one linked-list path object per diagonal
//      per depth, and backtracks from the snapshots instead of walking
//      stored histories. No object is allocated inside the search loop.
//
// The rule itself is copied from the reference's header: common prefix,
// then common suffix of what is left; between them Myers's greedy search
// from the first lines, deletion winning a tie, never past either text's
// end, no edge pruning, every equal run followed as far as it goes; the
// first path to reach both ends is the script. The patch is built exactly
// as the reference builds it.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/**
 * The runs of the edit script of int arrays a into b: [{ kind, count }],
 * in order. Positions are consumed-line counts: X old lines and Y new
 * lines consumed, diagonal k = X - Y. Vs[d] is the Int32Array snapshot of
 * the furthest X reached on each diagonal after d edits and its snake,
 * indexed k + d; a stored value is X + 1, so 0 means that diagonal holds
 * no path at that depth and no fill pass is needed (a fresh Int32Array
 * starts zeroed). One small array per depth keeps the working set in
 * cache; a single flat array for all depths was tried and measured
 * slower.
 */
function editRunsInt(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  const Vs = [];
  // d = 0: the snake from (0, 0).
  const V0 = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) { x++; y++; }
  V0[0] = x + 1;
  Vs.push(V0);
  let D = -1;
  let K = 0;
  if (x >= n && y >= m) {
    D = 0;
  } else {
    outer:
    for (let d = 1; d <= n + m; d++) {
      const V = new Int32Array(2 * d + 1);
      Vs.push(V);
      const Vp = Vs[d - 1];
      const lo = d - 1;
      for (let k = -d; k <= d; k += 2) {
        // Deletion: from diagonal k - 1 at depth d - 1, one old line past it.
        let xDel = -1;
        const iDel = k - 1 + lo;
        if (iDel >= 0 && iDel < Vp.length) {
          const sd = Vp[iDel];
          if (sd !== 0) {
            const prev = sd - 1;
            if (prev < n) xDel = prev + 1;
          }
        }
        // Insertion: from diagonal k + 1 at depth d - 1, same old position.
        let xIns = -1;
        const iIns = k + 1 + lo;
        if (iIns >= 0 && iIns < Vp.length) {
          const si = Vp[iIns];
          if (si !== 0) {
            const prev = si - 1;
            if (prev - (k + 1) < m) xIns = prev;
          }
        }
        if (xDel < 0 && xIns < 0) continue;
        // Deletion wins the tie, exactly as the reference's >= does.
        let xx = xDel >= xIns ? xDel : xIns;
        let yy = xx - k;
        while (xx < n && yy < m && a[xx] === b[yy]) { xx++; yy++; }
        V[k + d] = xx + 1;
        if (xx >= n && yy >= m) { D = d; K = k; break outer; }
      }
    }
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack from (D, K). The snake at each depth is undone by COUNT,
  // not by re-checking equality: undoing by equality can re-pair lines
  // across an edit when the previous snake stopped at a text's end
  // instead of at an unequal pair, and that slides the edit to a
  // different (still shortest) script. The post-edit point at depth d
  // is recomputed from Vs[d - 1] exactly as the forward pass chose it.
  const ops = [];
  let xx = Vs[D][K + D] - 1;
  let k = K;
  let yy = xx - k;
  for (let d = D; d >= 1; d--) {
    const Vp = Vs[d - 1];
    const lo = d - 1;
    let xDel = -1;
    const iDel = k - 1 + lo;
    if (iDel >= 0 && iDel < Vp.length) {
      const sd = Vp[iDel];
      if (sd !== 0) {
        const prev = sd - 1;
        if (prev < n) xDel = prev + 1;
      }
    }
    let xIns = -1;
    const iIns = k + 1 + lo;
    if (iIns >= 0 && iIns < Vp.length) {
      const si = Vp[iIns];
      if (si !== 0) {
        const prev = si - 1;
        if (prev - (k + 1) < m) xIns = prev;
      }
    }
    const xEdit = xDel >= xIns ? xDel : xIns;
    const snakeLen = xx - xEdit;
    for (let t = 0; t < snakeLen; t++) { ops.push(KEEP); xx--; yy--; }
    if (xDel >= xIns) { ops.push(DELETE); xx--; k--; }
    else { ops.push(INSERT); yy--; k++; }
  }
  // The d = 0 snake started at (0, 0) and ended at xx.
  while (xx > 0) { ops.push(KEEP); xx--; yy--; }
  const runs = [];
  for (let i = ops.length - 1; i >= 0; i--) {
    const kind = ops[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count++;
    else runs.push({ kind, count: 1 });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** make.fun's own patch of input.old into input.new (the reference's rule). */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  // Map the middle lines to integers, once, so the search compares ints.
  const ids = new Map();
  const ai = new Int32Array(n - prefix - suffix);
  for (let i = 0; i < ai.length; i++) {
    const line = a[prefix + i];
    let id = ids.get(line);
    if (id === undefined) { id = ids.size; ids.set(line, id); }
    ai[i] = id;
  }
  const bi = new Int32Array(m - prefix - suffix);
  for (let i = 0; i < bi.length; i++) {
    const line = b[prefix + i];
    let id = ids.get(line);
    if (id === undefined) { id = ids.size; ids.set(line, id); }
    bi[i] = id;
  }
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRunsInt(ai, bi));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}
