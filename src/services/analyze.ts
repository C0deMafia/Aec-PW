import { buildActionCard, type BuildCardInput } from '../domain/actionCard.js';
import { DIRECTORY, type CountryCode } from '../domain/contacts.js';
import { matchesMagicBytes } from '../domain/fileSniff.js';
import {
  ModelOutputSchema,
  type ActionCard,
  type AnalyzeRequest,
  type LiveCheckResult,
  type ModelOutput,
} from '../domain/schema.js';
import { redactUnknownNumbers } from '../domain/guards.js';
import { runVerification } from '../domain/verify.js';
import { AppError, httpStatusOf } from '../errors.js';
import type { Logger } from '../logger.js';
import { cacheKey, type LruCache } from './cache.js';
import { ModelOutputError, type GeminiAnalyzer } from './gemini.js';
import { buildLiveCheckClaims, buildUserParts, type GeminiPart } from './prompt.js';
import { awaitSharedAnalysis, findSharedAnalysis, startSharedAnalysis } from './sharedAnalysis.js';

/** Collaborators injected into analyzeIntake. */
export interface AnalyzeDeps {
  analyzer: GeminiAnalyzer | undefined;
  cache: LruCache<ActionCard>;
  logger: Logger;
  /** Timeout for the structuring step (including retry) and, separately, for the live check. */
  timeoutMs: number;
  now?: () => number;
}

/** Action Card plus whether it came from the cache. */
export interface AnalyzeOutcome {
  card: ActionCard;
  cached: boolean;
}

/** Number of attempts for the structured call when the model returns unusable output. */
export const MAX_ATTEMPTS = 2;

/** HTTP statuses from Gemini that mean the service is misconfigured (bad key, unknown model), not busy. */
const CONFIG_ERROR_STATUSES = { badRequest: 400, unauthorized: 401, forbidden: 403, notFound: 404 } as const;
const CONFIG_ERROR_STATUS_SET: ReadonlySet<number> = new Set(Object.values(CONFIG_ERROR_STATUSES));

/** Maps a Gemini SDK error to a non-retryable configuration error or a retryable upstream error. */
function toUpstreamError(err: unknown): AppError {
  const status = httpStatusOf(err);
  return status !== undefined && CONFIG_ERROR_STATUS_SET.has(status)
    ? new AppError('AI_UNAVAILABLE')
    : new AppError('AI_UPSTREAM_ERROR');
}

/** Describes where the situation is, for the live check, using only coarse (about 1 km) coordinates. */
export function describePlace(countryName: string, location: AnalyzeRequest['location']): string {
  if (location === undefined) {
    return countryName;
  }
  return `${countryName}, near latitude ${location.lat.toFixed(2)}, longitude ${location.lng.toFixed(2)}`;
}

function isAbort(err: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'));
}

/** Rejects files whose bytes do not match their declared type. */
export function assertFilesMatchTypes(request: AnalyzeRequest): void {
  const bad = request.files.filter((f) => !matchesMagicBytes(f.mimeType, f.data)).map((f) => f.name);
  if (bad.length > 0) {
    throw new AppError(
      'VALIDATION_ERROR',
      'A file does not match its declared type.',
      bad.map((n) => `files: ${n}`),
    );
  }
}

async function structureWithRetry(
  analyzer: GeminiAnalyzer,
  parts: GeminiPart[],
  signal: AbortSignal,
  logger: Logger,
  requestId: string,
): Promise<ModelOutput> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const raw = await analyzer.structure(parts, signal);
      const parsed = ModelOutputSchema.safeParse(raw);
      if (parsed.success) {
        return parsed.data;
      }
      logger.warn('model output failed schema validation', { requestId, attempt, issues: parsed.error.issues.length });
    } catch (err) {
      if (isAbort(err, signal)) {
        throw new AppError('AI_TIMEOUT');
      }
      if (!(err instanceof ModelOutputError)) {
        logger.error('gemini request failed', { requestId, error: err instanceof Error ? err.message : 'unknown' });
        throw toUpstreamError(err);
      }
      logger.warn('model output was not JSON', { requestId, attempt });
    }
  }
  throw new AppError('AI_BAD_OUTPUT');
}

async function runLiveCheck(
  analyzer: GeminiAnalyzer,
  output: ModelOutput,
  context: { place: string; country: CountryCode; signal: AbortSignal },
  logger: Logger,
  requestId: string,
): Promise<LiveCheckResult> {
  if (output.domain === 'medical_emergency' || output.domain === 'medical_history') {
    return {
      status: 'skipped',
      note: 'Live web cross-check is not used for personal medical information.',
      sources: [],
    };
  }
  const claims = buildLiveCheckClaims(output);
  try {
    const result = await analyzer.liveCheck(claims, context.place, context.signal);
    // The note is model text too: it must never carry an unverified phone number.
    return { ...result, note: redactUnknownNumbers(result.note, context.country).text };
  } catch (err) {
    logger.warn('live check failed', {
      requestId,
      status: httpStatusOf(err),
      error: err instanceof Error ? `${err.name}: ${err.message}` : 'unknown',
      clientAborted: context.signal.aborted,
    });
    return { status: 'error', note: 'The live web cross-check is unavailable right now.', sources: [] };
  }
}

const SKIPPED_LIVE_CHECK: LiveCheckResult = {
  status: 'skipped',
  note: 'Live web cross-check was not requested.',
  sources: [],
};

/** A cached card re-labelled for this request, or `undefined` on a cache miss. */
function fromCache(
  cache: LruCache<ActionCard>,
  key: string,
  requestId: string,
  elapsedMs: () => number,
): ActionCard | undefined {
  const hit = cache.get(key);
  return hit === undefined
    ? undefined
    : { ...hit, meta: { ...hit.meta, requestId, cached: true, latencyMs: elapsedMs() } };
}

/** Fresh deadline per pipeline step; also cancelled once no client is waiting any more. */
function callSignalFactory(timeoutMs: number, cancel: AbortSignal): () => AbortSignal {
  return () => AbortSignal.any([cancel, AbortSignal.timeout(timeoutMs)]);
}

/** Runs the model pipeline for a cache miss. */
async function analyzeUncached(
  request: AnalyzeRequest,
  requestId: string,
  deps: AnalyzeDeps,
  elapsedMs: () => number,
  cancel: AbortSignal,
): Promise<ActionCard> {
  const analyzer = deps.analyzer;
  if (analyzer === undefined) {
    throw new AppError('AI_UNAVAILABLE');
  }

  const country = DIRECTORY[request.country];
  const callSignal = callSignalFactory(deps.timeoutMs, cancel);
  const parts = buildUserParts({
    text: request.text,
    files: request.files,
    language: request.language,
    countryName: country.name,
  });
  const output = await structureWithRetry(analyzer, parts, callSignal(), deps.logger, requestId);

  const liveCheck = request.liveCheck
    ? await runLiveCheck(
        analyzer,
        output,
        { place: describePlace(country.name, request.location), country: request.country, signal: callSignal() },
        deps.logger,
        requestId,
      )
    : SKIPPED_LIVE_CHECK;

  return verifiedCard(request, output, liveCheck, { requestId, model: analyzer.model, latencyMs: elapsedMs() });
}

function verifiedCard(
  request: AnalyzeRequest,
  output: ModelOutput,
  liveCheck: LiveCheckResult,
  meta: BuildCardInput['meta'],
): ActionCard {
  const verification = runVerification({
    output,
    userText: request.text ?? '',
    hasFiles: request.files.length > 0,
    country: request.country,
    language: request.language,
  });
  return buildActionCard({
    output,
    verification,
    country: request.country,
    outputLanguage: request.language,
    location: request.location,
    liveCheck,
    meta,
  });
}

/** Orchestrates an Intake, sharing identical cache misses until the pipeline settles. */
export async function analyzeIntake(
  request: AnalyzeRequest,
  requestId: string,
  deps: AnalyzeDeps,
  clientSignal?: AbortSignal,
): Promise<AnalyzeOutcome> {
  const now = deps.now ?? Date.now;
  const started = now();
  const elapsedMs = () => now() - started;
  assertFilesMatchTypes(request);
  const key = cacheKey(request);
  const cached = fromCache(deps.cache, key, requestId, elapsedMs);
  if (cached !== undefined) {
    return { card: cached, cached: true };
  }
  const existing = findSharedAnalysis(deps.cache, key);
  if (existing !== undefined) {
    const card = await awaitSharedAnalysis(existing, clientSignal);
    return { card: { ...card, meta: { ...card.meta, requestId, latencyMs: elapsedMs() } }, cached: false };
  }
  const shared = startSharedAnalysis({
    cache: deps.cache,
    key,
    run: (cancel) => analyzeUncached(request, requestId, deps, elapsedMs, cancel),
    cacheSuccessfulResult: (card) => {
      // A failed live check is transient: do not pin it in the cache for the whole TTL.
      if (card.liveCheck.status !== 'error') {
        deps.cache.set(key, card);
      }
    },
  });
  return { card: await awaitSharedAnalysis(shared, clientSignal), cached: false };
}
