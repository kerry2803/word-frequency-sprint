// Top-10 word frequency. Node stdlib only.
// Reads /input/<id>.in -> writes /output/<id>.out for each .in file found;
// if there is no such file, reads stdin and writes stdout.
//
// Approach: single byte-scan over the input Buffer with a custom
// open-addressing hash table. No string is allocated per token: an entry
// stores the offset/length of the word's first occurrence in the buffer,
// its hash, and (for words of <=10 letters) the word packed base-32 into
// an exact integer (5 bits/letter, digits 1..26, so the packed value also
// determines the length). Token identity is therefore one integer compare
// for short words, and a byte compare against the first occurrence for
// longer words. Only the <=10 winning words are ever converted to strings.
import fs from 'node:fs';

// Guard: a non-Buffer input would silently corrupt byte offsets below.
function solve(buf) {
  if (!Buffer.isBuffer(buf)) throw new TypeError('solve expects a Buffer');
  const n = buf.length;
  if (n === 0) return '';

  // Start modest for cache locality; grow (rehash) at 70% load.
  let cap = 1024;
  while (cap < 32768 && cap * 64 < n) cap <<= 1;
  let mask = cap - 1;
  let growAt = (cap * 7) / 10;
  let hashes = new Uint32Array(cap);
  let starts = new Int32Array(cap);
  let lens = new Int32Array(cap);
  let packs = new Float64Array(cap);
  let counts = new Int32Array(cap); // 0 = empty slot
  let distinct = 0;

  const grow = () => {
    const oHashes = hashes, oStarts = starts, oLens = lens;
    const oPacks = packs, oCounts = counts, oCap = cap;
    cap <<= 1;
    mask = cap - 1;
    growAt = (cap * 7) / 10;
    hashes = new Uint32Array(cap);
    starts = new Int32Array(cap);
    lens = new Int32Array(cap);
    packs = new Float64Array(cap);
    counts = new Int32Array(cap);
    for (let j = 0; j < oCap; j++) {
      const c = oCounts[j];
      if (c === 0) continue;
      const h = oHashes[j];
      let idx = h & mask;
      while (counts[idx] !== 0) idx = (idx + 1) & mask;
      hashes[idx] = h;
      starts[idx] = oStarts[j];
      lens[idx] = oLens[j];
      packs[idx] = oPacks[j];
      counts[idx] = c;
    }
  };

  let i = 0;
  while (i < n) {
    let c = buf[i];
    if (c <= 32) { i++; continue; } // whitespace separates a-z words
    const start = i;
    let h = 2166136261 | 0; // FNV-1a offset basis
    let pack = 0;
    do {
      h = Math.imul(h ^ c, 16777619);
      pack = pack * 32 + (c - 96); // exact while len <= 10; unused beyond
      i++;
      if (i >= n) break;
      c = buf[i];
    } while (c > 32);
    const len = i - start;
    // Finalizer so the low bits (used for the slot) depend on every byte.
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
    const hu = (h ^ (h >>> 15)) >>> 0;

    let idx = hu & mask;
    for (;;) {
      const cnt = counts[idx];
      if (cnt === 0) {
        if (distinct + 1 > growAt) {
          grow();
          idx = hu & mask;
          while (counts[idx] !== 0) idx = (idx + 1) & mask;
        }
        hashes[idx] = hu;
        starts[idx] = start;
        lens[idx] = len;
        packs[idx] = pack;
        counts[idx] = 1;
        distinct++;
        break;
      }
      if (hashes[idx] === hu) {
        if (len <= 10) {
          // Length guard: a long word's overflowed pack must never alias a
          // short word's exact pack under a hash collision.
          if (lens[idx] === len && packs[idx] === pack) { counts[idx] = cnt + 1; break; }
        } else if (lens[idx] === len) {
          const s = starts[idx];
          let eq = true;
          for (let k = 0; k < len; k++) {
            if (buf[s + k] !== buf[start + k]) { eq = false; break; }
          }
          if (eq) { counts[idx] = cnt + 1; break; }
        }
      }
      idx = (idx + 1) & mask;
    }
  }

  if (distinct === 0) return '';

  // Lexicographic compare of the words stored at two table slots.
  const cmpWord = (a, b) => {
    const sa = starts[a], sb = starts[b];
    const la = lens[a], lb = lens[b];
    const m = la < lb ? la : lb;
    for (let k = 0; k < m; k++) {
      const d = buf[sa + k] - buf[sb + k];
      if (d !== 0) return d;
    }
    return la - lb;
  };

  // Keep the best <=10 slots, best first (count desc, word asc).
  const top = [];
  for (let idx = 0; idx < cap; idx++) {
    const cnt = counts[idx];
    if (cnt === 0) continue;
    if (top.length === 10) {
      const worst = top[9];
      const wc = counts[worst];
      if (cnt < wc) continue;
      if (cnt === wc && cmpWord(idx, worst) >= 0) continue;
    }
    let pos = top.length;
    while (pos > 0) {
      const prev = top[pos - 1];
      const pc = counts[prev];
      if (cnt > pc || (cnt === pc && cmpWord(idx, prev) < 0)) pos--;
      else break;
    }
    if (pos < 10) {
      top.splice(pos, 0, idx);
      if (top.length > 10) top.length = 10;
    }
  }

  let out = '';
  for (let j = 0; j < top.length; j++) {
    const idx = top[j];
    out += buf.toString('ascii', starts[idx], starts[idx] + lens[idx]);
    out += ' ' + counts[idx] + '\n';
  }
  return out;
}

let files = [];
try {
  files = fs.readdirSync('/input').filter((f) => f.endsWith('.in')).sort();
} catch {
  files = [];
}

if (files.length > 0) {
  fs.mkdirSync('/output', { recursive: true });
  for (const f of files) {
    const result = solve(fs.readFileSync('/input/' + f));
    fs.writeFileSync('/output/' + f.slice(0, -3) + '.out', result);
  }
} else {
  process.stdout.write(solve(fs.readFileSync(0)));
}
