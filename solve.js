// Fast drop-in for makefun-diff 1.0.0 — byte-level single-pass Myers.
//
// Technique (winner recipe, CSV-reader-speed §12: byte-level single-pass,
// no excess allocation): the edit script is found with the exact Myers
// greedy search of makefun-diff 1.0.0 — same diagonals, same
// deletion-before-insertion tie-break, same no-pruning-at-the-edges rule —
// but over one flat Int32Array holding the whole V history (row d starts at
// index d*d), with the two edge diagonals handled outside the loop so the
// interior runs guard-free and carries its insertion candidate in a
// register. The script is rebuilt by backtracking that history, so the
// answer is makefun-diff's answer, bit for bit, only reached far faster.
// Lines are compared as strings directly (a split line is one string; no
// interning table, no per-line hashing).

/** Op codes for the edit script's runs. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** The V history buffer, reused across cases and grown by doubling when a
 *  case's edit distance needs more rows. Row d starts at index d*d and
 *  holds the furthest x reached on each diagonal k at depth d (local index
 *  k + d), or -1 where no path reaches. */
let vsBuf = new Int32Array(1 << 24);
let vsCap = 1 << 24;

/**
 * A text's lines, each with its "\n" (the last one without, when the text
 * does not end in one). The empty text has no lines; "\n" has one, an empty
 * line. Two lines are equal when they are the same code units, newline or
 * its absence included.
 */
function tokenize(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const lines = new Array(parts.length);
  for (let i = 0; i < last; i++) lines[i] = parts[i] + '\n';
  if (parts[last] !== '') lines[last] = parts[last];
  else lines.length = last;
  return lines;
}

/**
 * The edit script's runs for a (already prefix/suffix-trimmed) pair, as
 * [kind, count] pairs in order, kind one of KEEP/DELETE/INSERT.
 *
 * Faithful to makefun-diff's editRuns: for d = 0, 1, 2, ... and each
 * diagonal k = x - y from -d to d in steps of 2, the furthest point a path
 * of d edits reaches on k is one old line past the furthest (d-1)-point on
 * diagonal k - 1 (a deletion) or one new line past the furthest (d-1)-point
 * on diagonal k + 1 (an insertion), whichever lies further into the old
 * text, the deletion when both reach the same point; a move past the end of
 * either text is no candidate, no edge diagonal is pruned, and from that
 * point the path follows every run of lines equal in both as far as it
 * goes. The first path to reach both ends is the script.
 */
function editRuns(a, b, n, m) {
  const vs = vsBuf;
  // d = 0: the snake from (0, 0).
  let x = 0;
  while (x < n && x < m && a[x] === b[x]) x++;
  vs[0] = x;
  if (x >= n && x >= m) return n > 0 ? [[KEEP, n]] : [];

  let D = 0;
  let endK = 0;
  let done = false;
  for (let d = 1; !done; d++) {
    // Row d needs (d + 1) * (d + 1) entries in total.
    const need = (d + 1) * (d + 1);
    if (need > vsCap) {
      let ncap = vsCap;
      while (ncap < need) ncap *= 2;
      const nvs = new Int32Array(ncap);
      nvs.set(vsBuf);
      vsBuf = nvs;
      vsCap = ncap;
    }
    const v = vsBuf;
    const base = d * d;
    const prevBase = (d - 1) * (d - 1);
    const dm1 = d - 1;
    // k = -d: insertion only, from diagonal -d + 1 (flat index prevBase).
    {
      const k = -d;
      const vIns = v[prevBase];
      if (vIns !== -1 && vIns - k <= m) {
        let xx = vIns;
        const lim = n < m + k ? n : m + k;
        while (xx < lim && a[xx] === b[xx - k]) xx++;
        v[base] = xx;
        if (xx >= n && xx - k >= m) {
          D = d;
          endK = k;
          done = true;
        }
      } else {
        v[base] = -1;
      }
    }
    if (done) break;
    // Interior k = -d + 2 .. d - 2: both candidates. The deletion
    // candidate for this k is the previous iteration's insertion
    // candidate (both read diagonal k - 1 of row d - 1), so it is carried
    // in vDel and only the insertion candidate is read fresh (pi runs
    // over diagonal k + 1 of row d - 1).
    let vDel = v[prevBase];
    for (let k = -d + 2, wi = base + 2, pi = prevBase + 2; k <= d - 2; k += 2, wi += 2, pi += 2) {
      const vIns = v[pi];
      const canDel = vDel !== -1 && vDel < n;
      const canIns = vIns !== -1 && vIns - k <= m;
      let xx;
      if (canDel) {
        const xDel = vDel + 1;
        // Deletion wins the tie (xDel >= xIns), as makefun-diff does.
        xx = !canIns || xDel >= vIns ? xDel : vIns;
      } else if (canIns) {
        xx = vIns;
      } else {
        v[wi] = -1;
        vDel = vIns;
        continue;
      }
      const lim = n < m + k ? n : m + k;
      while (xx < lim && a[xx] === b[xx - k]) xx++;
      v[wi] = xx;
      if (xx >= n && xx - k >= m) {
        D = d;
        endK = k;
        done = true;
        break;
      }
      vDel = vIns;
    }
    if (done) break;
    // k = d: deletion only, from diagonal d - 1.
    {
      const k = d;
      const vDel2 = v[prevBase + (d - 1) + dm1];
      if (vDel2 !== -1 && vDel2 < n) {
        let xx = vDel2 + 1;
        const lim = n < m + k ? n : m + k;
        while (xx < lim && a[xx] === b[xx - k]) xx++;
        v[base + 2 * d] = xx;
        if (xx >= n && xx - k >= m) {
          D = d;
          endK = k;
          done = true;
        }
      } else {
        v[base + 2 * d] = -1;
      }
    }
  }

  // Backtrack the stored V history, rebuilding the script the forward
  // search took: at each depth the same predecessor choice the forward
  // pass made (deletion on a tie), then the snake that followed it.
  const v = vsBuf;
  const rev = [];
  let k = endK;
  x = n;
  for (let d = D; d >= 1; d--) {
    const prevBase = (d - 1) * (d - 1);
    const dm1 = d - 1;
    const vDel = k > -d ? v[prevBase + (k - 1) + dm1] : -1;
    const vIns = k < d ? v[prevBase + (k + 1) + dm1] : -1;
    const canDel = vDel !== -1 && vDel < n;
    const canIns = vIns !== -1 && vIns - k <= m;
    let xPrev;
    let kind;
    if (canDel && (!canIns || vDel + 1 >= vIns)) {
      xPrev = vDel + 1;
      kind = DELETE;
      k = k - 1;
    } else {
      xPrev = vIns;
      kind = INSERT;
      k = k + 1;
    }
    // The snake after this edit, in reverse order: keep first, then edit.
    if (x > xPrev) rev.push([KEEP, x - xPrev]);
    rev.push([kind, 1]);
    // Next depth's post-snake position is the predecessor path's own x
    // (its snake included): vDel for a deletion, vIns for an insertion —
    // not xPrev, the position just after this edit.
    x = kind === DELETE ? vDel : vIns;
  }
  // The d = 0 snake from (0, 0).
  if (x > 0) rev.push([KEEP, x]);

  // Reverse into forward order, merging runs of one kind (a zero-length
  // snake leaves two edits of the same kind adjacent, as makefun-diff's
  // addToPath merges them into one component).
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === r[0]) last[1] += r[1];
    else runs.push([r[0], r[1]]);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a
 *  line of its own when it had none — pushed as pieces, so no per-line
 *  string is allocated; the final join assembles them. */
function pushWritten(out, op, line) {
  if (line.endsWith('\n')) out.push(op, line);
  else out.push(op, line, '\n%\n');
}

/** make.fun's own patch of input.old into input.new, as makefun-diff 1.0.0
 *  returns it. */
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

  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  const mid = editRuns(a.slice(prefix, n - suffix), b.slice(prefix, m - suffix), n - prefix - suffix, m - prefix - suffix);
  for (const r of mid) runs.push(r);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    const kind = r[0];
    const count = r[1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) pushWritten(out, '=', a[at]);
      for (let i = 0; i < c.dels; i++) pushWritten(out, '-', a[c.o + i]);
      for (let i = 0; i < c.ins; i++) pushWritten(out, '+', b[c.p + i]);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) pushWritten(out, '=', a[at]);
  }
  return out.join('');
}
