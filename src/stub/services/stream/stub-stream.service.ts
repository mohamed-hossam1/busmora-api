import { setTimeout } from 'node:timers/promises';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { CONFIG_KEYS } from '../../../platform/config/config.keys.js';
import {
  validatePayload,
  type StubRunSnapshot,
  type StubStreamEvent,
} from '../../../platform/contracts/contracts.js';
import {
  formatSseFrame,
  parseCursor,
  parseStreamSequence,
  readRedisStreamFrames,
  type StreamReadResult,
} from '../../../platform/streams/redis-stream.js';
import { StubRepository } from '../../stub.repository.js';

export { parseCursor, parseStreamSequence };

export async function readStubFrames(
  redis: Redis,
  workspaceId: string,
  runId: string,
  after: number,
  fallback: StubRunSnapshot,
  options?: {
    lastEntryId?: string;
    refreshFallback?: () => Promise<StubRunSnapshot | undefined>;
  },
): Promise<StreamReadResult<StubStreamEvent, StubRunSnapshot>> {
  return readRedisStreamFrames(
    redis,
    {
      streamKey: `${workspaceId}:stub:${runId}:stream`,
      stateKey: `${workspaceId}:stub:${runId}:state`,
    },
    after,
    fallback,
    {
      parseEvent(rawJson: string) {
        const event = validatePayload(
          'events/StubStreamEvent.json',
          JSON.parse(rawJson),
        );
        if (
          event.run_id !== runId ||
          event.event_id !== `${runId}.${event.sequence}`
        ) {
          throw new Error('Invalid stream identity');
        }
        return event;
      },
      parseStateSnapshot(state: Record<string, string>) {
        return validatePayload('events/StubRunSnapshot.json', {
          version: 'v1',
          run_id: state.run_id,
          status: state.status,
          result_summary: state.result_summary || null,
          error: state.error ? JSON.parse(state.error) : null,
        });
      },
      validateSnapshot(snapshot: StubRunSnapshot) {
        return validatePayload('events/StubRunSnapshot.json', snapshot);
      },
      buildResetFrame({ sequence, snapshot }) {
        const event = validatePayload('events/StubStreamEvent.json', {
          version: 'v1',
          event_id: `${runId}.${sequence}`,
          event: 'reset',
          run_id: runId,
          sequence,
          occurred_at: new Date().toISOString(),
          snapshot,
          status: snapshot.status,
          error: snapshot.error ?? null,
        });
        return { id: event.event_id, event: 'reset', data: event };
      },
      frameFromEvent(event: StubStreamEvent) {
        return { id: event.event_id, event: event.event, data: event };
      },
    },
    options,
  );
}

@Injectable()
export class StubStreamService implements OnModuleDestroy {
  private readonly logger = new Logger(StubStreamService.name);
  private readonly redis: Redis;

  constructor(
    @Inject(StubRepository) private readonly repository: StubRepository,
    @Inject(ConfigService) config: ConfigService,
    @Optional() redis?: Redis,
  ) {
    this.redis =
      redis ??
      new Redis(config.getOrThrow<string>(CONFIG_KEYS.REDIS_URL), {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 500,
        commandTimeout: 1000,
      });
    this.redis.on('error', (error: unknown) => {
      const name = error instanceof Error ? error.name : typeof error;
      this.logger.warn(`Stub stream Redis transport error (${name})`);
    });
  }

  async openStream(
    workspaceId: string,
    runId: string,
    cursor?: string,
    afterQuery?: string,
  ): Promise<(signal: AbortSignal) => AsyncGenerator<string>> {
    let sequence: number;
    try {
      sequence = parseStreamSequence(runId, cursor, afterQuery);
    } catch {
      throw new BadRequestException('Invalid stream cursor');
    }

    const loadSnapshot = async (): Promise<StubRunSnapshot | undefined> => {
      const run = await this.repository.get(workspaceId, runId);
      if (!run) return undefined;
      return {
        version: 'v1',
        run_id: run.id,
        status: run.status,
        result_summary: run.resultSummary,
        error: run.errorCode
          ? {
              version: 'v1',
              code: run.errorCode,
              message: run.errorMessage!,
              kind: run.errorKind as 'unknown' | 'terminal' | 'retryable',
            }
          : null,
      };
    };
    const initialFallback = await loadSnapshot();
    if (!initialFallback) throw new NotFoundException();

    const initial = await readStubFrames(
      this.redis,
      workspaceId,
      runId,
      sequence,
      initialFallback,
      { refreshFallback: loadSnapshot },
    );
    const redis = this.redis;
    return async function* (signal: AbortSignal): AsyncGenerator<string> {
      let { frames, lastEntryId, terminal, fallback } = initial;
      let heartbeatAt = 0;
      while (!signal.aborted) {
        for (const frame of frames) {
          yield formatSseFrame(frame);
          sequence = frame.data.sequence;
        }
        if (Date.now() - heartbeatAt > 15000) {
          yield ': heartbeat\n\n';
          heartbeatAt = Date.now();
        }
        if (terminal) {
          frames = [];
          await setTimeout(15000, undefined, { signal });
          continue;
        }
        await setTimeout(100, undefined, { signal });
        const next = await readStubFrames(
          redis,
          workspaceId,
          runId,
          sequence,
          fallback,
          { lastEntryId, refreshFallback: loadSnapshot },
        );
        frames = next.frames;
        lastEntryId = next.lastEntryId;
        terminal = next.terminal;
        fallback = next.fallback;
      }
    };
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }
}
