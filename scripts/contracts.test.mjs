import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('drift check fails on a deliberate upstream schema mismatch', async () => {
  const source = await mkdtemp(join(tmpdir(), 'busmora-contracts-'));
  try {
    await cp('contracts/busmora-ai', source, { recursive: true });
    const path = join(source, 'dbos/workers.stub_run/input.json');
    const schema = JSON.parse(await readFile(path, 'utf8'));
    schema.properties.trace_id.maxLength = 1;
    await writeFile(path, JSON.stringify(schema));
    const result = spawnSync(
      process.execPath,
      ['scripts/contracts.mjs', '--check', source],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Pinned contracts differ/);
  } finally {
    await rm(source, { recursive: true, force: true });
  }
});
