# Fastest Nested JSON Flattener to Dotted CSV

[![make.fun · u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/Arjuna2510/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/Arjuna2510/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

make.fun entry: `node main.ts` reads the only file in `/input`
(`MAKEFUN_INPUT_DIR` overrides) and writes the dotted-column CSV table to
`/output` (`MAKEFUN_OUTPUT_DIR` overrides), byte-exact per the brief.

Approach: `JSON.parse`, then a single recursive walk that interns each
distinct key path in a trie (so repeated rows never rebuild or re-hash a
full dotted column name; a dotted key and the same nested path merge when
the leaf column is first registered). Cells are stored sparse, in parallel
index/value arrays, already CSV-escaped. Columns are sorted once with
JavaScript's default string order; each row's cells are insertion-sorted by
sorted position (dense rows fall back to fill-and-join) and emitted as a
rope with gap commas, so no full-width row array is built for sparse rows.
