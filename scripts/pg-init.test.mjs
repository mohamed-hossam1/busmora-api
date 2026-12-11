import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { assertLocalDatabaseUrl, ensureEnvironmentFile, extractDatabaseName } from './pg-init.mjs';

test('creates a missing env file from the example', () => {
  const directory = mkdtempSync(join(tmpdir(), 'busmora-pg-init-'));
  try {
    const example = join(directory, '.env.example');
    const env = join(directory, '.env');
    writeFileSync(example, 'DATABASE_URL=postgresql://localhost:5434/dev\nTEST_DATABASE_URL=postgresql://localhost:5435/test\n');

    ensureEnvironmentFile(env, example);

    assert.equal(readFileSync(env, 'utf8'), readFileSync(example, 'utf8'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('preserves existing env values and appends only missing database URLs', () => {
  const directory = mkdtempSync(join(tmpdir(), 'busmora-pg-init-'));
  try {
    const example = join(directory, '.env.example');
    const env = join(directory, '.env');
    writeFileSync(example, 'DATABASE_URL=postgresql://localhost:5434/dev\nTEST_DATABASE_URL=postgresql://localhost:5435/test\n');
    writeFileSync(env, 'DATABASE_URL=postgresql://localhost:5434/custom\nAPP_MODE=local\n');

    ensureEnvironmentFile(env, example);

    const content = readFileSync(env, 'utf8');
    assert.match(content, /DATABASE_URL=postgresql:\/\/localhost:5434\/custom/);
    assert.match(content, /TEST_DATABASE_URL=postgresql:\/\/localhost:5435\/test/);
    assert.equal(content.match(/^DATABASE_URL=/gm)?.length, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('refuses database URLs outside the local Compose ports', () => {
  assert.throws(
    () => assertLocalDatabaseUrl('DATABASE_URL', 'postgresql://db.example/dev', 5434),
    /must point to localhost/,
  );
});

test('extracts a valid PostgreSQL database name and rejects unsafe identifiers', () => {
  assert.equal(
    extractDatabaseName('DBOS_SYSTEM_DATABASE_URL', 'postgresql://localhost:5434/busmora_dbos'),
    'busmora_dbos',
  );
  assert.throws(
    () => extractDatabaseName('DBOS_SYSTEM_DATABASE_URL', 'postgresql://localhost:5434/bad-name;DROP'),
    /valid PostgreSQL identifier/,
  );
});