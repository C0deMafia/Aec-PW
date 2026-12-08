/** Request sharing: identical concurrent requests wait on one Gemini pipeline. */
import type { ActionCard } from '../domain/schema.js';
import { AppError } from '../errors.js';
import type { LruCache } from './cache.js';

/** One Gemini pipeline shared by identical concurrent requests. */
export interface SharedAnalysis {
  readonly card: Promise<ActionCard>;
  readonly cancel: AbortController;
  waiters: number;
}

/** Options for registering a cache-miss pipeline for concurrent callers. */
export interface StartSharedAnalysisOptions {
  cache: LruCache<ActionCard>;
  key: string;
  run: (cancel: AbortSignal) => Promise<ActionCard>;
  cacheSuccessfulResult: (card: ActionCard) => void;
}

/** In-flight work is scoped to the cache so separate service instances never share private cards. */
const IN_FLIGHT = new WeakMap<LruCache<ActionCard>, Map<string, SharedAnalysis>>();

function pendingAnalyses(cache: LruCache<ActionCard>): Map<string, SharedAnalysis> {
  let pending = IN_FLIGHT.get(cache);
  if (pending === undefined) {
    pending = new Map();
    IN_FLIGHT.set(cache, pending);
  }
  return pending;
}

/** In-flight work for a cache key, if an identical request is already running. */
export function findSharedAnalysis(cache: LruCache<ActionCard>, key: string): SharedAnalysis | undefined {
  return pendingAnalyses(cache).get(key);
}

/** A promise that rejects with AI_TIMEOUT once `signal` aborts (never settles without a signal). */
function whenAborted(signal: AbortSignal | undefined): { gone: Promise<never>; stopListening: () => void } {
  if (signal === undefined) {
    return { gone: new Promise<never>(() => undefined), stopListening: () => undefined };
  }
  let onAbort = (): void => undefined;
  const gone = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      reject(new AppError('AI_TIMEOUT'));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
  return {
    gone,
    stopListening: () => {
      signal.removeEventListener('abort', onAbort);
    },
  };
}

/** Waits for one client and cancels shared work only after the last waiter leaves. */
export async function awaitSharedAnalysis(
  shared: SharedAnalysis,
  clientSignal: AbortSignal | undefined,
): Promise<ActionCard> {
  shared.waiters += 1;
  const { gone, stopListening } = whenAborted(clientSignal);
  try {
    return await Promise.race([shared.card, gone]);
  } finally {
    stopListening();
    shared.waiters -= 1;
    if (shared.waiters === 0) {
      shared.cancel.abort();
    }
  }
}

/** Starts and registers work so identical requests can share its result. */
export function startSharedAnalysis(options: StartSharedAnalysisOptions): SharedAnalysis {
  const cancel = new AbortController();
  const shared: SharedAnalysis = {
    card: options.run(cancel.signal),
    cancel,
    waiters: 0,
  };
  const pending = pendingAnalyses(options.cache);
  pending.set(options.key, shared);
  void shared.card
    .then(
      (card) => {
        options.cacheSuccessfulResult(card);
      },
      () => undefined,
    )
    .finally(() => {
      if (pending.get(options.key) === shared) {
        pending.delete(options.key);
      }
    });
  return shared;
}
