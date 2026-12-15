// Fastest Nested JSON Flattener to Dotted CSV
// JSON.parse + path-trie column interning + sparse per-row cells emitted in
// sorted-column order as a rope (gap commas), avoiding a full row array.
import fs from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = fs.readdirSync(inDir)[0];
const rows = JSON.parse(fs.readFileSync(inDir + '/' + name, 'utf8'));

const NEED = /[",\n\r]/;
const esc = s => NEED.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;

const colDict = Object.create(null); // column name -> discovery index
const colNames = [];
// Trie node: [children (null-prototype dict key -> node), full dotted name, column index or -1]
// A node is created once per distinct key path, so repeated rows never rebuild
// or re-hash a full dotted name; the name is only consulted when a path first
// yields a leaf (which also merges a dotted key with the same nested path).
const root = [Object.create(null), '', -1];
const cellIdx = []; // discovery column index per cell, row after row
const cellVal = []; // already-escaped CSV cell text per cell
const rowStarts = new Int32Array(rows.length + 1);

function walk(obj, node) {
  const kids = node[0];
  for (const k in obj) {
    let child = kids[k];
    if (child === undefined) {
      child = [Object.create(null), node[1] ? node[1] + '.' + k : k, -1];
      kids[k] = child;
    }
    const v = obj[k];
    const t = typeof v;
    if (t === 'object' && v !== null && !Array.isArray(v)) { walk(v, child); continue; }
    let idx = child[2];
    if (idx < 0) {
      idx = colDict[child[1]];
      if (idx === undefined) { idx = colNames.length; colDict[child[1]] = idx; colNames.push(child[1]); }
      child[2] = idx;
    }
    cellIdx.push(idx);
    // '' + v writes numbers exactly as JSON.stringify does, and true/false as-is.
    cellVal.push(t === 'string' ? esc(v)
      : t === 'object' ? (v === null ? '' : esc(JSON.stringify(v)))
      : '' + v);
  }
}
for (let i = 0; i < rows.length; i++) { rowStarts[i] = cellIdx.length; walk(rows[i], root); }
rowStarts[rows.length] = cellIdx.length;

const n = colNames.length;
const sorted = colNames.slice().sort(); // JS default order: UTF-16 code units
const remap = new Int32Array(n); // discovery index -> sorted position
for (let p = 0; p < n; p++) remap[colDict[sorted[p]]] = p;

let out = sorted.map(esc).join(',') + '\n';
let pos = new Int32Array(1024);
const vals = [];
for (let i = 0; i < rows.length; i++) {
  const s = rowStarts[i], e = rowStarts[i + 1], m = e - s;
  if (m > 96) { // dense row: fill-and-join beats insertion sort
    const arr = new Array(n).fill('');
    for (let j = s; j < e; j++) arr[remap[cellIdx[j]]] = cellVal[j];
    out += arr.join(',') + '\n';
    continue;
  }
  if (m > pos.length) pos = new Int32Array(m * 2);
  vals.length = 0;
  let ascending = true, last = -1;
  for (let j = s; j < e; j++) {
    const p = remap[cellIdx[j]];
    if (p < last) ascending = false;
    last = p;
    pos[j - s] = p;
    vals.push(cellVal[j]);
  }
  if (!ascending) {
    for (let a = 1; a < m; a++) {
      const p = pos[a], v = vals[a];
      let b = a - 1;
      while (b >= 0 && pos[b] > p) { pos[b + 1] = pos[b]; vals[b + 1] = vals[b]; b--; }
      pos[b + 1] = p; vals[b + 1] = v;
    }
  }
  let prev = -1, line = '';
  for (let a = 0; a < m; a++) {
    const gap = a === 0 ? pos[a] : pos[a] - prev;
    line += gap === 1 ? ',' + vals[a] : gap === 0 ? vals[a] : ','.repeat(gap) + vals[a];
    prev = pos[a];
  }
  const tail = m ? n - 1 - prev : Math.max(0, n - 1);
  out += line + (tail === 1 ? ',' : tail > 1 ? ','.repeat(tail) : '') + '\n';
}

const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
fs.writeFileSync(outDir + '/' + outName, out);
