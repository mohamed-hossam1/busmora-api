import { readFile, mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const contractPath = 'contracts/api/openapi.json';
const severityPath = resolve('contracts/api/severity-levels.txt');
const binary = process.env.OASDIFF_BIN || 'oasdiff';
const current = JSON.parse(await readFile(contractPath, 'utf8'));

function runDiff(basePath, revisionPath) {
  const result = spawnSync(
    binary,
    [
      'changelog',
      basePath,
      revisionPath,
      '--severity-levels',
      severityPath,
      '--fail-on',
      'ERR',
    ],
    { encoding: 'utf8' },
  );
  if (result.error) throw result.error;
  if (result.status === null) throw new Error('oasdiff did not exit normally');
  return result;
}

function expectFailure(result, field) {
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.status !== 1 || !output.includes(field)) {
    throw new Error(`Expected oasdiff to reject removal of ${field}:\n${output}`);
  }
  console.log(`Rejected incompatible change naming field ${field}.`);
  console.log(output.trim());
}

function unusedPropertyName(properties, prefix) {
  let name = prefix;
  while (Object.hasOwn(properties, name)) name += '_';
  return name;
}

const temporary = await mkdtemp(join(tmpdir(), 'busmora-contract-'));
const files = [];
async function writeTemporary(name, value) {
  const path = join(temporary, name);
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
  files.push(path);
  return path;
}

try {
  const requiredRemoval = structuredClone(current);
  const readySchema = requiredRemoval.components.schemas.ReadyHealthResponseDto;
  delete readySchema.properties.status;
  readySchema.required = readySchema.required.filter((field) => field !== 'status');
  expectFailure(
    runDiff(contractPath, await writeTemporary('removed.json', requiredRemoval)),
    'status',
  );

  const rename = structuredClone(current);
  const renamedSchema = rename.components.schemas.ReadyHealthResponseDto;
  const renamedField = unusedPropertyName(renamedSchema.properties, 'phase');
  renamedSchema.properties[renamedField] = renamedSchema.properties.status;
  delete renamedSchema.properties.status;
  renamedSchema.required = renamedSchema.required.map((field) =>
    field === 'status' ? renamedField : field,
  );
  expectFailure(runDiff(contractPath, await writeTemporary('renamed.json', rename)), 'status');

  const optionalAddition = structuredClone(current);
  const optionalProperties = optionalAddition.components.schemas.ReadyHealthResponseDto.properties;
  const optionalField = unusedPropertyName(optionalProperties, 'detail');
  optionalProperties[optionalField] = { type: 'string' };
  const optionalBasePath = await writeTemporary('optional-base.json', optionalAddition);
  expectFailure(runDiff(optionalBasePath, contractPath), optionalField);
  const addition = runDiff(
    contractPath,
    optionalBasePath,
  );
  if (addition.status !== 0) {
    throw new Error(`Optional field addition failed:\n${addition.stdout}\n${addition.stderr}`);
  }
  console.log('Accepted optional response field addition.');

  const baseRef = process.env.GITHUB_BASE_REF;
  if (baseRef) {
    const ref = `origin/${baseRef}`;
    const exists = spawnSync('git', ['rev-parse', '--verify', ref], {
      encoding: 'utf8',
    });
    if (exists.status !== 0) throw new Error(`Missing fetched base ref ${ref}`);
    const listed = spawnSync('git', ['ls-tree', '--name-only', ref, '--', contractPath], {
      encoding: 'utf8',
    });
    if (listed.error) throw listed.error;
    if (listed.status !== 0) throw new Error(`Cannot inspect ${ref}: ${listed.stderr}`);
    if (listed.stdout.trim() === contractPath) {
      const publishedObject = `${ref}:${contractPath}`;
      const base = spawnSync('git', ['show', publishedObject], {
        encoding: 'utf8',
      });
      if (base.status !== 0) throw new Error(`Cannot read ${publishedObject}: ${base.stderr}`);
      const basePath = await writeTemporary('published-base.json', JSON.parse(base.stdout));
      const compatibility = runDiff(basePath, contractPath);
      if (compatibility.status !== 0) {
        throw new Error(
          `Contract differs incompatibly from ${ref}:\n${compatibility.stdout}\n${compatibility.stderr}`,
        );
      }
      console.log(`Compatible with published contract on ${ref}.`);
    } else {
      console.log(`No published contract on ${ref}; this PR establishes the baseline.`);
    }
  }
} finally {
  for (const file of files) await unlink(file);
  await rmdir(temporary);
}
