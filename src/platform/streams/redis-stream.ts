import type { Redis } from 'ioredis';

export interface StreamFrame<TData = unknown> {
  id: string;
  event: string;
  data: TData;
}

export interface StreamReadResult<TData = unknown, TSnapshot = unknown> {
  frames: StreamFrame<TData>[];
  lastEntryId?: string;
  terminal: boolean;
  fallback: TSnapshot;
}

const READ_STREAM = `
  local start = ARGV[1] ~= '' and ('(' .. ARGV[1]) or '-'
  return {redis.call('XRANGE', KEYS[1], start, '+'), redis.call('HGETALL', KEYS[2]), redis.call('EXISTS', KEYS[1])}
`;

export function parseCursor(streamId: string, cursor?: string): number {
  if (!cursor) return -1;
  const prefix = `${streamId}.`;
  if (!cursor.startsWith(prefix) || !/^\d+$/.test(cursor.slice(prefix.length)))
    throw new Error('Invalid stream cursor');
  const sequence = Number(cursor.slice(prefix.length));
  if (!Number.isSafeInteger(sequence)) throw new Error('Invalid stream cursor');
  return sequence;
}

export function parseStreamSequence(
  streamId: string,
  lastEventId?: string,
  afterQuery?: string,
): number {
  let querySequence = -1;
  if (afterQuery !== undefined && afterQuery !== '') {
    if (/^\d+$/.test(afterQuery)) {
      const sequence = Number(afterQuery);
      if (!Number.isSafeInteger(sequence))
        throw new Error('Invalid stream cursor');
      querySequence = sequence;
    } else {
      querySequence = parseCursor(streamId, afterQuery);
    }
  }
  if (lastEventId !== undefined && lastEventId !== '') {
    return parseCursor(streamId, lastEventId);
  }
  return querySequence;
}

export function formatSseFrame(frame: StreamFrame): string {
  return `id: ${frame.id}\nevent: ${frame.event}\ndata: ${JSON.stringify(frame.data)}\n\n`;
}

function extractEventJson(fields: string[]): string {
  for (let i = 0; i < fields.length - 1; i += 2) {
    if (fields[i] === 'event') return fields[i + 1];
  }
  throw new Error('Missing event field in stream entry');
}

function isTerminalStatus(status: string | null | undefined): boolean {
  return status === 'completed' || status === 'failed';
}

export async function readRedisStreamFrames<
  TEvent extends { sequence: number; status?: string | null },
  TSnapshot extends { status: string },
>(
  redis: Redis,
  keys: { streamKey: string; stateKey: string },
  after: number,
  fallback: TSnapshot,
  adapters: {
    parseEvent: (rawJson: string) => TEvent;
    parseStateSnapshot: (state: Record<string, string>) => TSnapshot;
    validateSnapshot: (snapshot: TSnapshot) => TSnapshot;
    buildResetFrame: (args: {
      sequence: number;
      snapshot: TSnapshot;
    }) => StreamFrame<TEvent>;
    frameFromEvent: (event: TEvent) => StreamFrame<TEvent>;
  },
  options?: {
    lastEntryId?: string;
    refreshFallback?: () => Promise<TSnapshot | undefined>;
  },
): Promise<StreamReadResult<TEvent, TSnapshot>> {
  const lastEntryId = options?.lastEntryId;
  // Stream and snapshot are read atomically, so concurrent trimming cannot skip history.
  const [entries, rawState, streamExists] = (await redis.eval(
    READ_STREAM,
    2,
    keys.streamKey,
    keys.stateKey,
    lastEntryId ?? '',
  )) as [Array<[string, string[]]>, string[], number];
  const nextEntryId = entries.at(-1)?.[0] ?? lastEntryId;
  const state = Object.fromEntries(
    Array.from({ length: rawState.length / 2 }, (_, i) => [
      rawState[i * 2],
      rawState[i * 2 + 1],
    ]),
  );
  const events = entries.map(([, fields]) =>
    adapters.parseEvent(extractEventJson(fields)),
  );
  const first = events[0]?.sequence;
  const latest =
    events.at(-1)?.sequence ?? (state.sequence ? Number(state.sequence) : -1);
  const gap =
    first !== undefined &&
    (lastEntryId !== undefined
      ? first > after + 1
      : after < 0
        ? first > 0
        : first > after);
  const missing =
    after >= 0 &&
    (first === undefined
      ? streamExists === 0 || (state.run_id !== undefined && latest !== after)
      : latest < after);

  let currentFallback = fallback;
  const redisEmpty =
    first === undefined && streamExists === 0 && !state.run_id;
  if (
    (redisEmpty || gap || missing) &&
    !state.run_id &&
    options?.refreshFallback &&
    !isTerminalStatus(currentFallback.status)
  ) {
    currentFallback = (await options.refreshFallback()) ?? currentFallback;
  }
  const expiredAfterCompletion =
    redisEmpty && isTerminalStatus(currentFallback.status);

  if (gap || missing || expiredAfterCompletion) {
    const snapshot = state.run_id
      ? adapters.parseStateSnapshot(state)
      : adapters.validateSnapshot(currentFallback);
    return {
      frames: [
        adapters.buildResetFrame({
          sequence: Math.max(latest, 0),
          snapshot,
        }),
      ],
      lastEntryId: nextEntryId,
      terminal: isTerminalStatus(snapshot.status),
      fallback: currentFallback,
    };
  }
  const frames = events
    .filter((event) => event.sequence > after)
    .map(adapters.frameFromEvent);
  return {
    frames,
    lastEntryId: nextEntryId,
    terminal: frames.some((frame) => isTerminalStatus(frame.data.status)),
    fallback: currentFallback,
  };
}
