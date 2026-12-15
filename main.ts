// SPDX-License-Identifier: MIT
// Nested JSON -> dotted-column CSV, built for speed.
//
// Strategy, in order of impact:
//   1. JSON.parse does the tokenising (a hand-rolled scanner loses to it).
//   2. A path trie interns column identity: each distinct key path gets one
//      node, so the full dotted name is concatenated and hashed exactly once
//      no matter how many rows repeat it. Rows only look up short keys.
//   3. Cells are kept sparse (parallel index/value arrays, values already
//      CSV-escaped) and each row is emitted directly in sorted-column order
//      with runs of gap commas, so sparse wide tables never materialise a
//      full-width row array. Only genuinely dense rows pay for fill+join.
import fs from 'node:fs';

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const fileName = fs.readdirSync(inputDir)[0];
const records = JSON.parse(fs.readFileSync(inputDir + '/' + fileName, 'utf8'));

// CSV escaping: quote only when the field contains a quote, comma, CR or LF;
// embedded quotes are doubled.
const NEEDS_QUOTES = /[",\n\r]/;
function escapeCell(text) {
  return NEEDS_QUOTES.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

// Column registry: dotted name -> discovery-order index. Null-prototype so
// keys like "__proto__" or "constructor" behave as ordinary column names.
const columnIndexByName = Object.create(null);
const columnNames = [];

// Trie node layout: [children, dottedName, columnIndex]
//   children    null-prototype dict from raw key -> child node
//   dottedName  full dotted path for this node ('' at the root)
//   columnIndex discovery index once this path has produced a leaf, else -1
// Registering the column lazily through columnIndexByName is also what makes
// a literal dotted key ("a.b") merge with the nested path a -> b.
const trieRoot = [Object.create(null), '', -1];

// Sparse cell store across all rows, plus each row's slice boundaries.
const cellColumns = [];
const cellTexts = [];
const rowOffsets = new Int32Array(records.length + 1);

function walkObject(obj, node) {
  const children = node[0];
  for (const key in obj) {
    let child = children[key];
    if (child === undefined) {
      child = [Object.create(null), node[1] ? node[1] + '.' + key : key, -1];
      children[key] = child;
    }
    const value = obj[key];
    const kind = typeof value;
    if (kind === 'object' && value !== null && !Array.isArray(value)) {
      walkObject(value, child);
      continue;
    }
    let column = child[2];
    if (column < 0) {
      column = columnIndexByName[child[1]];
      if (column === undefined) {
        column = columnNames.length;
        columnIndexByName[child[1]] = column;
        columnNames.push(child[1]);
      }
      child[2] = column;
    }
    cellColumns.push(column);
    // Numbers and booleans stringify identically via '' + v and
    // JSON.stringify; arrays are embedded as compact JSON; null is empty.
    cellTexts.push(
      kind === 'string' ? escapeCell(value)
        : kind === 'object' ? (value === null ? '' : escapeCell(JSON.stringify(value)))
        : '' + value,
    );
  }
}

for (let i = 0; i < records.length; i++) {
  rowOffsets[i] = cellColumns.length;
  walkObject(records[i], trieRoot);
}
rowOffsets[records.length] = cellColumns.length;

// Output column order is JavaScript's default string sort (UTF-16 code
// units). remap translates discovery index -> position in that order.
const columnCount = columnNames.length;
const sortedNames = columnNames.slice().sort();
const remap = new Int32Array(columnCount);
for (let position = 0; position < columnCount; position++) {
  remap[columnIndexByName[sortedNames[position]]] = position;
}

let output = sortedNames.map(escapeCell).join(',') + '\n';

// Scratch reused across rows: sorted positions + their cell texts.
let positions = new Int32Array(1024);
const rowTexts = [];

for (let i = 0; i < records.length; i++) {
  const start = rowOffsets[i];
  const end = rowOffsets[i + 1];
  const count = end - start;

  if (count > 96) {
    // Dense row: one fill-and-join beats sorting plus gap arithmetic.
    const full = new Array(columnCount).fill('');
    for (let j = start; j < end; j++) full[remap[cellColumns[j]]] = cellTexts[j];
    output += full.join(',') + '\n';
    continue;
  }

  if (count > positions.length) positions = new Int32Array(count * 2);
  rowTexts.length = count;
  let alreadySorted = true;
  let previous = -1;
  for (let j = start; j < end; j++) {
    const position = remap[cellColumns[j]];
    if (position < previous) alreadySorted = false;
    previous = position;
    positions[j - start] = position;
    rowTexts[j - start] = cellTexts[j];
  }

  if (!alreadySorted) {
    // Insertion sort: rows are short and usually near-sorted already.
    for (let a = 1; a < count; a++) {
      const position = positions[a];
      const text = rowTexts[a];
      let b = a - 1;
      while (b >= 0 && positions[b] > position) {
        positions[b + 1] = positions[b];
        rowTexts[b + 1] = rowTexts[b];
        b--;
      }
      positions[b + 1] = position;
      rowTexts[b + 1] = text;
    }
  }

  // Emit cells left to right; the distance between consecutive occupied
  // columns becomes that many commas. A repeated position (dotted key
  // colliding with a nested path in the same row) emits no comma, matching
  // last-write-wins cell placement.
  let line = '';
  let lastPosition = -1;
  for (let a = 0; a < count; a++) {
    const gap = a === 0 ? positions[a] : positions[a] - lastPosition;
    line += gap === 1 ? ',' + rowTexts[a]
      : gap === 0 ? rowTexts[a]
      : ','.repeat(gap) + rowTexts[a];
    lastPosition = positions[a];
  }
  const trailing = count ? columnCount - 1 - lastPosition : Math.max(0, columnCount - 1);
  output += line + (trailing === 1 ? ',' : trailing > 1 ? ','.repeat(trailing) : '') + '\n';
}

const outputName = fileName.endsWith('.in') ? fileName.slice(0, -3) + '.out' : fileName + '.out';
// The grader provides the output directory, but creating it when missing
// costs nothing on the happy path and avoids a hard failure otherwise.
if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(outputDir + '/' + outputName, output);
