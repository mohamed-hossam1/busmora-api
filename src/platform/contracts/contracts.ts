import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { components } from './generated/ai-http.js';
import { schemas } from './generated/schemas.js';
import type { Payloads } from './generated/payloads.js';

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats.default(ajv);
const validators = new Map(
  Object.entries(schemas)
    .filter(
      ([name]) =>
        !name.endsWith('manifest.json') && !name.endsWith('openapi.json'),
    )
    .map(([name, schema]) => [name, ajv.compile(schema)]),
);
const openApiComponents = schemas['ai-http/openapi.json'].components;
const openApiValidators = new Map<string, ReturnType<typeof ajv.compile>>();

export function validatePayload<K extends keyof Payloads>(
  name: K,
  input: unknown,
): Payloads[K] {
  if (!validators.get(name)!(input))
    throw new Error(`Invalid cross-language payload: ${name}`);
  return input as Payloads[K];
}

export function validateOpenApiSchema<K extends keyof components['schemas']>(
  name: K,
  input: unknown,
): components['schemas'][K] {
  const key = String(name);
  let validate = openApiValidators.get(key);
  if (!validate) {
    const schema = openApiComponents.schemas[name];
    if (!schema) {
      throw new Error(`Unknown ai-http OpenAPI schema: ${key}`);
    }
    validate = ajv.compile({ ...schema, components: openApiComponents });
    openApiValidators.set(key, validate);
  }
  if (!validate(input)) {
    throw new Error(`Invalid ai-http OpenAPI schema: ${key}`);
  }
  return input as components['schemas'][K];
}

export type StubRunInput = Payloads['dbos/workers.stub_run/input.json'];
export type StubRecordInput = Payloads['dbos/platform.stub_record/input.json'];
export type StubRecordOutput =
  Payloads['dbos/platform.stub_record/output.json'];
export type StubStreamEvent = Payloads['events/StubStreamEvent.json'];
export type StubRunSnapshot = Payloads['events/StubRunSnapshot.json'];

export function workflowContract(name: string) {
  const contract = schemas['dbos/manifest.json'].workflows.find(
    (workflow) => workflow.name === name,
  );
  if (!contract) throw new Error(`Unknown workflow: ${name}`);
  return contract;
}
