#!/usr/bin/env node
/** Dry smoke: catalog + detect. No ceremony, no wrap. */
import { LLMS, familyFromHelp, llmById } from './catalog.mjs';
import { detectAll } from './detect.mjs';

const ids = LLMS.map((l) => l.id);
if (new Set(ids).size !== ids.length) {
  console.error('FAIL duplicate catalog id');
  process.exit(1);
}
for (const id of ids) {
  if (!llmById(id)) {
    console.error('FAIL llmById', id);
    process.exit(1);
  }
}
if (llmById('codex')?.family !== 'codex-cli') {
  console.error('FAIL codex family', llmById('codex')?.family);
  process.exit(1);
}
if (familyFromHelp('Codex CLI\n\nUsage: codex [OPTIONS]\n  -a, --ask-for-approval <APPROVAL_POLICY>') !== 'codex-cli') {
  console.error('FAIL codex help family');
  process.exit(1);
}
if (familyFromHelp('--system-prompt-override TEXT\n--rules TEXT') !== 'grok-cli') {
  console.error('FAIL grok help family');
  process.exit(1);
}
if (familyFromHelp('--append-system-prompt-file FILE\n--permission-mode MODE') !== 'claude-code') {
  console.error('FAIL claude help family');
  process.exit(1);
}

const all = detectAll({ probe: false });
if (all.length !== ids.length) {
  console.error('FAIL detect count', all.length, ids.length);
  process.exit(1);
}

const found = all.filter((x) => x.found).map((x) => `${x.id}:${x.realBin}`);
console.log(
  JSON.stringify(
    {
      ok: true,
      catalog: ids,
      found,
      missing: all.filter((x) => !x.found).map((x) => x.id),
    },
    null,
    2,
  ),
);
