import { GoogleGenAI } from '@google/genai';
import { modelOutputJsonSchema, type LiveCheckResult, type LiveCheckSource } from '../domain/schema.js';
import { truncate } from '../domain/text.js';
import { httpStatusOf } from '../errors.js';
import type { Logger } from '../logger.js';
import { buildLiveCheckPrompt, SYSTEM_INSTRUCTION, type GeminiPart } from './prompt.js';

/**
 * Abstraction over Gemini so routes and tests depend on behaviour, not on the
 * SDK. `createApp` receives an implementation; tests inject a fake.
 */
export interface GeminiAnalyzer {
  readonly model: string;
  /** Structured extraction call. Returns parsed JSON (validated by the caller). */
  structure(parts: GeminiPart[], signal: AbortSignal): Promise<unknown>;
  /** Google Search grounded cross-check of key claims. Never throws for model content issues. */
  liveCheck(claims: readonly string[], place: string, signal: AbortSignal): Promise<LiveCheckResult>;
}

/** Thrown when Gemini returns text that is not valid JSON. */
export class ModelOutputError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ModelOutputError';
  }
}

export const MAX_OUTPUT_TOKENS = 8192;
/**
 * Models that accept `thinkingBudget: 0`. Turning thinking off keeps a lite
 * model without dynamic thinking. Newer lite models reject a zero budget and
 * get no thinking configuration.
 */
const ZERO_THINKING_MODELS = /^gemini-(2\.5|3\.1)-/;

/** Thinking settings for a model: off where supported, otherwise the model default. */
export function thinkingConfigFor(model: string): { thinkingConfig?: { thinkingBudget: number } } {
  return ZERO_THINKING_MODELS.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {};
}

const STATUS_RE = /STATUS:\s*(CORROBORATED|CONTRADICTED|INCONCLUSIVE)/i;
const MAX_SOURCES = 5;

interface GroundingChunkLike {
  web?: { uri?: string; title?: string };
}

/** Keeps only http(s) URLs so the UI can never receive a `javascript:` link. */
export function safeHttpUrl(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
  } catch {
    // Not a parseable URL: never offer it as a source link.
    return undefined;
  }
}

/** Maximum length of the live-check explanation shown to the user. */
const MAX_NOTE_CHARS = 400;
/** Maximum length of a source title. */
const MAX_SOURCE_TITLE_CHARS = 120;

/** The source for one grounding chunk, or undefined when it has no usable http(s) URL. */
function sourceOf(chunk: GroundingChunkLike): LiveCheckSource | undefined {
  const url = safeHttpUrl(chunk.web?.uri);
  if (url === undefined) {
    return undefined;
  }
  return { title: truncate(chunk.web?.title ?? new URL(url).hostname, MAX_SOURCE_TITLE_CHARS), url };
}

/** De-duplicated http(s) sources from grounding metadata, at most {@link MAX_SOURCES}. */
function groundingSources(chunks: readonly GroundingChunkLike[] | undefined): LiveCheckSource[] {
  const sources: LiveCheckSource[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks ?? []) {
    const source = sourceOf(chunk);
    if (source === undefined || seen.has(source.url)) {
      continue;
    }
    seen.add(source.url);
    sources.push(source);
    if (sources.length >= MAX_SOURCES) {
      break;
    }
  }
  return sources;
}

/** Parses the grounded reply. Sources come only from grounding metadata, never from model text. */
export function parseLiveCheck(
  text: string | undefined,
  chunks: readonly GroundingChunkLike[] | undefined,
): LiveCheckResult {
  const body = (text ?? '').trim();
  const match = STATUS_RE.exec(body)?.[1];
  const sources = groundingSources(chunks);
  const claimedStatus = match === undefined ? 'inconclusive' : (match.toLowerCase() as LiveCheckResult['status']);
  const status = claimedStatus === 'corroborated' && sources.length === 0 ? 'inconclusive' : claimedStatus;
  const note = truncate(body.replace(STATUS_RE, '').trim(), MAX_NOTE_CHARS) || 'No explanation returned.';
  return { status, note, sources };
}

/** Parses the structured call text into JSON, tolerating a stray Markdown fence. */
export function parseModelJson(text: string | undefined): unknown {
  if (text === undefined || text.trim().length === 0) {
    throw new ModelOutputError('Empty model response');
  }
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned) as unknown;
  } catch (err) {
    if (err instanceof ModelOutputError) {
      throw err;
    }
    throw new ModelOutputError('Model response was not valid JSON', { cause: err });
  }
}

/** Gemini answers with these statuses when a model is overloaded or rate limited; another model may still work. */
const FAILOVER_STATUS_CODES = { tooManyRequests: 429, internalError: 500, unavailable: 503 } as const;
const FAILOVER_STATUSES: ReadonlySet<number> = new Set(Object.values(FAILOVER_STATUS_CODES));

/** True when an SDK error means "try the next model" rather than "the request itself is wrong". */
export function isFailoverError(err: unknown): boolean {
  const status = httpStatusOf(err);
  return status !== undefined && FAILOVER_STATUSES.has(status);
}

/**
 * Every model but the last gets its own deadline, so one stuck in a slow queue
 * hands over to the next instead of consuming the whole request budget.
 */
function attemptSignalFor(signal: AbortSignal, isLast: boolean, attemptTimeoutMs: number | undefined): AbortSignal {
  return attemptTimeoutMs === undefined || isLast
    ? signal
    : AbortSignal.any([signal, AbortSignal.timeout(attemptTimeoutMs)]);
}

/** Logs a failed attempt and rethrows it unless the next model may still succeed. */
function handleAttemptError(
  err: unknown,
  model: string,
  signal: AbortSignal,
  attemptSignal: AbortSignal,
  logger: Logger | undefined,
): void {
  if (signal.aborted) {
    throw err;
  }
  const stalled = attemptSignal !== signal && attemptSignal.aborted;
  logger?.warn('Gemini model failover', { model, status: httpStatusOf(err), stalled });
  if (!stalled && !isFailoverError(err)) {
    throw err;
  }
}

/**
 * Calls `fn` with each model in order, moving to the next one only when the
 * current model returns HTTP 429, 500 or 503 and the request has not been aborted.
 */
export async function withModelFailover<T>(
  models: readonly string[],
  signal: AbortSignal,
  fn: (model: string, attemptSignal: AbortSignal) => Promise<T>,
  attemptTimeoutMs?: number,
  logger?: Logger,
): Promise<T> {
  let lastError: unknown = new Error('No Gemini model configured');
  for (const [i, model] of models.entries()) {
    const attemptSignal = attemptSignalFor(signal, i === models.length - 1, attemptTimeoutMs);
    try {
      return await fn(model, attemptSignal);
    } catch (err) {
      lastError = err;
      handleAttemptError(err, model, signal, attemptSignal, logger);
    }
  }
  throw lastError;
}

/** Per-model deadline before failing over to the next model. */
export const ATTEMPT_TIMEOUT_MS = 12_000;

/** Generation config for the structured (JSON) call. */
const structureConfig = (model: string, signal: AbortSignal) => ({
  systemInstruction: SYSTEM_INSTRUCTION,
  responseMimeType: 'application/json',
  responseJsonSchema: modelOutputJsonSchema,
  temperature: 0.2,
  // Bounded cost and latency: no thinking where supported, capped output (sourceText can be long).
  maxOutputTokens: MAX_OUTPUT_TOKENS,
  ...thinkingConfigFor(model),
  abortSignal: signal,
});

/** Generation config for the Google Search grounded call. */
const liveCheckConfig = (model: string, signal: AbortSignal) => ({
  tools: [{ googleSearch: {} }],
  temperature: 0,
  maxOutputTokens: 1024,
  ...thinkingConfigFor(model),
  abortSignal: signal,
});

/** `preferred` first (when given), then the remaining models in their original order. */
const withPreferred = (models: readonly string[], preferred: string | undefined): readonly string[] =>
  preferred === undefined ? models : [preferred, ...models.filter((m) => m !== preferred)];

/**
 * Production implementation backed by the Google Gen AI SDK (Gemini API).
 * `fallbackModels` are tried in order when the primary model is overloaded.
 */
export function createGeminiAnalyzer(options: {
  apiKey: string;
  model: string;
  fallbackModels?: readonly string[];
  /** Model tried first for Google Search grounding (free-tier grounding quota differs per model). */
  liveCheckModel?: string;
  logger?: Logger;
}): GeminiAnalyzer {
  // v1beta exposes systemInstruction, JSON-schema output and Google Search grounding for every key type.
  const ai = new GoogleGenAI({ apiKey: options.apiKey, apiVersion: 'v1beta' });
  const model = options.model;
  const models = [model, ...(options.fallbackModels ?? []).filter((m) => m !== model)];
  const liveModels = withPreferred(models, options.liveCheckModel);

  return {
    model,
    async structure(parts, signal) {
      const response = await withModelFailover(
        models,
        signal,
        (candidate, attemptSignal) =>
          ai.models.generateContent({
            model: candidate,
            contents: [{ role: 'user', parts }],
            config: structureConfig(candidate, attemptSignal),
          }),
        ATTEMPT_TIMEOUT_MS,
        options.logger,
      );
      return parseModelJson(response.text);
    },

    async liveCheck(claims, place, signal) {
      const response = await withModelFailover(
        liveModels,
        signal,
        (candidate, attemptSignal) =>
          ai.models.generateContent({
            model: candidate,
            contents: buildLiveCheckPrompt(claims, place),
            config: liveCheckConfig(candidate, attemptSignal),
          }),
        ATTEMPT_TIMEOUT_MS,
        options.logger,
      );
      return parseLiveCheck(response.text, response.candidates?.[0]?.groundingMetadata?.groundingChunks);
    },
  };
}
