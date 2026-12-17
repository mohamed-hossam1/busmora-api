import { DBOS } from '@dbos-inc/dbos-sdk';
import { validatePayload } from '../platform/contracts/contracts.js';
import type { StubOutcomeRecorder } from './services/core/stub.service.js';

export function shouldRegisterStubWorkflows(nodeEnv: string): boolean {
  return nodeEnv !== 'production';
}

export function registerStubWorkflows(recorder: StubOutcomeRecorder) {
  const record = DBOS.registerWorkflow(
    async (input: unknown) => {
      validatePayload('dbos/platform.stub_record/input.json', input);
      return DBOS.runStep(() => recorder.record(input), {
        name: 'stub-record',
        retriesAllowed: true,
        maxAttempts: 3,
      });
    },
    { name: 'platform.stub_record', serialization: 'portable' },
  );

  return { record };
}
