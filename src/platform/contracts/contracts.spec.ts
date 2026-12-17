import { randomUUID } from 'node:crypto';
import { validateOpenApiSchema, validatePayload } from './contracts.js';

describe('Python contract boundary', () => {
  const input = {
    run_id: randomUUID(),
    workspace_id: randomUUID(),
    trace_id: 'trace',
  };
  it('accepts portable inputs and rejects invalid UUIDs and modes', () => {
    expect(validatePayload('dbos/workers.stub_run/input.json', input)).toEqual(
      input,
    );
    expect(() =>
      validatePayload('dbos/workers.stub_run/input.json', {
        ...input,
        run_id: 'bad',
      }),
    ).toThrow();
    expect(() =>
      validatePayload('dbos/workers.stub_run/input.json', {
        ...input,
        test_mode: 'publish',
      }),
    ).toThrow();
    expect(() =>
      validatePayload('dbos/workers.stub_run/input.json', {
        ...input,
        version: 'v2',
      }),
    ).toThrow();
  });
  it('rejects a failed record without a structured error', () => {
    expect(() =>
      validatePayload('dbos/platform.stub_record/input.json', {
        ...input,
        status: 'failed',
      }),
    ).toThrow();
  });
  it('requires error details on failed snapshots and failed stream reset events', () => {
    expect(() =>
      validatePayload('events/StubRunSnapshot.json', {
        run_id: input.run_id,
        status: 'failed',
      }),
    ).toThrow();

    const error = {
      version: 'v1' as const,
      code: 'stub.injected_failure',
      message: 'boom',
      kind: 'terminal' as const,
    };
    const failedSnapshot = {
      version: 'v1' as const,
      run_id: input.run_id,
      status: 'failed' as const,
      result_summary: null,
      error,
    };
    expect(() =>
      validatePayload('events/StubStreamEvent.json', {
        version: 'v1',
        event_id: `${input.run_id}.1`,
        event: 'reset',
        run_id: input.run_id,
        sequence: 1,
        occurred_at: new Date().toISOString(),
        status: 'failed',
        snapshot: failedSnapshot,
      }),
    ).toThrow();

    expect(
      validatePayload('events/StubStreamEvent.json', {
        version: 'v1',
        event_id: `${input.run_id}.1`,
        event: 'reset',
        run_id: input.run_id,
        sequence: 1,
        occurred_at: new Date().toISOString(),
        status: 'failed',
        error,
        snapshot: failedSnapshot,
      }).error,
    ).toEqual(error);

    expect(() =>
      validatePayload('events/StubRunSnapshot.json', {
        ...failedSnapshot,
        version: 'v2',
      }),
    ).toThrow();
  });

  it('validates ai-http OpenAPI component schemas via the shared Ajv validator', () => {
    const valid = {
      role: 'ai-http',
      service_version: '0.1.0',
      contracts_version: '0.1.0',
      trace_id: 'trace-1',
      workspace_id: input.workspace_id,
      user_id: randomUUID(),
    };
    expect(validateOpenApiSchema('StubPingResponse', valid)).toEqual(valid);
    expect(() =>
      validateOpenApiSchema('StubPingResponse', {
        ...valid,
        workspace_id: 'not-a-uuid',
      }),
    ).toThrow();
  });
});
