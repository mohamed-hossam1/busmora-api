import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';

// The app is constructed for metadata inspection only. No HTTP listener or
// database lifecycle probe starts, and these values are never exported.
process.env.NODE_ENV = 'production';
process.env.PORT = '1';
process.env.FRONTEND_ORIGIN = 'https://contract.invalid';
process.env.DATABASE_URL = 'postgresql://contract:contract@127.0.0.1:1/contract';
process.env.DBOS_SYSTEM_DATABASE_URL =
  'postgresql://contract:contract@127.0.0.1:1/workflows';

const { AppModule } = await import('../dist/app.module.js');
const { configureHttp } = await import('../dist/platform/http/configure-http.js');
const { createPublicContract } = await import('../dist/platform/docs/swagger.js');

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right, 'en'))
        .map(([key, item]) => [key, sortKeys(item)]),
    );
  }
  return value;
}

const app = await NestFactory.create(AppModule, { logger: false });
let output;
try {
  configureHttp(app);
  output = `${JSON.stringify(sortKeys(createPublicContract(app)), null, 2)}\n`;
} finally {
  await app.close();
}

const target = resolve('contracts/api/openapi.json');
if (process.argv.includes('--check')) {
  const published = await readFile(target, 'utf8');
  if (published !== output) {
    console.error('contracts/api/openapi.json is stale; run npm run contract:generate');
    process.exitCode = 1;
  } else {
    console.log('Public OpenAPI contract is current.');
  }
} else {
  await writeFile(target, output);
  console.log(`Wrote ${target}`);
}
