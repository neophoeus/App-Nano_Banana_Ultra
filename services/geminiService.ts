import {
    GenerateOptions,
    GenerateResponse,
    ImageReceivedResult,
    OptimizationMode,
    QueuedBatchJobStats,
    ResultPart,
    ResultImagePart,
    VideoUploadApiResponse,
    type PromptThinkingLevel,
} from '../types';
import {
    attachGenerationFailure,
    getGenerationFailure,
    normalizeGenerationFailureInfo,
} from '../utils/generationFailure';
import {
    isLiveProgressFanOutEligibleRequest,
    isLiveProgressEligibleRequest,
    isNb3StudioStreamEligible,
    LiveProgressStreamTruthSummary,
} from '../utils/liveProgressCapabilities';
import {
    DEBUG_TERMINAL_REQUEST_ID_HEADER,
    createDebugTerminalCorrelationId,
    emitDebugTerminalEvent,
    summarizeDebugTerminalPayload,
    type DebugTerminalSource,
} from '../utils/debugTerminalEvents';
import { normalizeOptimizationMode, resolveEffectiveGenerationThinking } from '../utils/optimizationMode';
import { buildStyleAwareImagePrompt } from '../utils/stylePromptBuilder';
import { Language } from '../utils/translations';

const jsonHeaders = {
    'Content-Type': 'application/json',
};

type DebugRequestContext<TResponse = unknown> = {
    source: DebugTerminalSource;
    route?: string;
    endpoint?: string;
    method?: string;
    operation: string;
    phase?: string;
    correlationId?: string;
    requestLabel?: string;
    requestSummary?: string;
    requestPayload?: unknown;
    responseLabel?: string;
    responseSummary?: string | ((payload: TResponse) => string | undefined);
    responsePayload?: unknown | ((payload: TResponse) => unknown);
    errorLabel?: string;
};

type ImageGenerateRequestBody = {
    prompt: string;
    model: GenerateOptions['model'];
    aspectRatio: GenerateOptions['aspectRatio'];
    imageSize: GenerateOptions['imageSize'] | undefined;
    editingInput: GenerateOptions['editingInput'];
    sourceImageInput: GenerateOptions['sourceImageInput'];
    objectImageInputs: GenerateOptions['objectImageInputs'];
    characterImageInputs: GenerateOptions['characterImageInputs'];
    styleImageInputs?: GenerateOptions['styleImageInputs'];
    videoInput?: GenerateOptions['videoInput'];
    videoMimeType?: GenerateOptions['videoMimeType'];
    outputFormat: GenerateOptions['outputFormat'];
    temperature: GenerateOptions['temperature'];
    thinkingLevel: GenerateOptions['thinkingLevel'];
    includeThoughts: GenerateOptions['includeThoughts'];
    googleSearch: GenerateOptions['googleSearch'];
    imageSearch: GenerateOptions['imageSearch'];
    executionMode: GenerateOptions['executionMode'];
    conversationContext: GenerateOptions['conversationContext'];
    optimizationMode?: OptimizationMode;
    nb3StudioRequest?: GenerateOptions['nb3StudioRequest'];
};

function isAbortLikeError(error: unknown): boolean {
    return (
        (error instanceof DOMException && error.name === 'AbortError') ||
        (error instanceof Error && error.message === 'ABORTED')
    );
}

const resolveRequestPath = (input: RequestInfo | URL): string => {
    if (typeof input === 'string') {
        return input;
    }

    if (input instanceof URL) {
        return input.toString();
    }

    return input.url;
};

const buildHeaderRecord = (headers?: HeadersInit): Record<string, string> => {
    if (!headers) {
        return {};
    }

    if (headers instanceof Headers) {
        return Object.fromEntries(headers.entries());
    }

    if (Array.isArray(headers)) {
        return Object.fromEntries(headers);
    }

    return { ...headers };
};

const withDebugRequestHeaders = (headers: HeadersInit | undefined, correlationId: string): Record<string, string> => ({
    ...buildHeaderRecord(headers),
    [DEBUG_TERMINAL_REQUEST_ID_HEADER]: correlationId,
});

const buildDebugResponseSummary = (response: {
    imageUrl?: string;
    text?: string;
    thoughts?: string;
    resultParts?: ResultPart[];
    failure?: GenerateResponse['failure'];
}): string =>
    [
        response.imageUrl ? 'image' : null,
        response.text ? 'text' : null,
        response.thoughts ? 'thoughts' : null,
        response.resultParts?.length ? `${response.resultParts.length} part(s)` : null,
        response.failure?.code ? `failure:${response.failure.code}` : null,
    ]
        .filter(Boolean)
        .join(' | ') || 'no output content';

const buildTextResponseSummary = (text?: string | null): string => {
    const trimmed = text?.trim();
    return trimmed ? `${trimmed.length} chars` : 'empty text';
};

const buildErrorSummary = (error: unknown): string => {
    const normalizedError = error instanceof Error ? error : new Error(String(error));
    const failure = getGenerationFailure(normalizedError);

    return failure ? `${normalizedError.message} (${failure.code})` : normalizedError.message;
};

const emitServiceDebugEvent = ({
    kind,
    label,
    context,
    summary,
    payload,
    status,
    durationMs,
    sessionId,
    batchSessionId,
    slotIndex,
    jobName,
}: {
    kind: 'request' | 'response' | 'error' | 'stream' | 'retry' | 'log';
    label: string;
    context: DebugRequestContext<any> & { source: DebugTerminalSource; operation: string };
    summary?: string;
    payload?: unknown;
    status?: number;
    durationMs?: number;
    sessionId?: string;
    batchSessionId?: string;
    slotIndex?: number;
    jobName?: string;
}) => {
    const route = context.route || context.endpoint;
    emitDebugTerminalEvent({
        kind,
        label,
        source: context.source,
        route,
        endpoint: context.endpoint || route,
        method: context.method || 'GET',
        operation: context.operation,
        phase: context.phase,
        correlationId: context.correlationId,
        status,
        durationMs,
        sessionId,
        batchSessionId,
        slotIndex,
        jobName,
        summary,
        payload,
    });
};

const buildImageGenerateRequestBody = (options: GenerateOptions, finalPrompt: string): ImageGenerateRequestBody => {
    const effectiveThinking = resolveEffectiveGenerationThinking({
        model: options.model,
        thinkingLevel: options.thinkingLevel,
        includeThoughts: options.includeThoughts,
        optimizationMode: options.optimizationMode,
    });

    return {
        prompt: finalPrompt,
        model: options.model,
        aspectRatio: options.aspectRatio,
        imageSize: options.model === 'gemini-2.5-flash-image' ? undefined : options.imageSize,
        editingInput: options.editingInput,
        sourceImageInput: options.sourceImageInput,
        objectImageInputs: options.objectImageInputs,
        characterImageInputs: options.characterImageInputs,
        styleImageInputs: options.styleImageInputs,
        videoInput: options.videoInput,
        videoMimeType: options.videoMimeType,
        outputFormat: options.outputFormat,
        temperature: options.temperature,
        thinkingLevel: effectiveThinking.thinkingLevel,
        includeThoughts: effectiveThinking.includeThoughts,
        googleSearch: options.googleSearch,
        imageSearch: options.imageSearch,
        executionMode: options.executionMode,
        conversationContext: options.conversationContext,
        optimizationMode: normalizeOptimizationMode(options.optimizationMode),
        ...(options.nb3StudioRequest ? { nb3StudioRequest: options.nb3StudioRequest } : {}),
    };
};

const buildGenerateRequestSummary = (requestBody: ImageGenerateRequestBody, imgIndex: number): string =>
    `Image #${imgIndex} | ${requestBody.model} | ${requestBody.executionMode || 'single-turn'} | ${requestBody.outputFormat || 'images-only'}`;

const buildStreamPartSummary = (part: ResultPart): string =>
    part.kind === 'thought-text' || part.kind === 'output-text'
        ? `${part.kind} #${part.sequence + 1}`
        : `${part.kind} #${part.sequence + 1} (${(part as ResultImagePart).mimeType})`;

const buildBatchJobSummary = (job: RemoteQueuedBatchJob): string =>
    [job.state, job.model, job.hasImportablePayload ? 'importable' : null].filter(Boolean).join(' | ');

const buildQueuedBatchImportSummary = (payload: { results: QueuedBatchImportResult[] }): string => {
    const successCount = payload.results.filter((result) => result.status === 'success').length;
    const failureCount = payload.results.length - successCount;
    return `${payload.results.length} result(s) | ${successCount} success | ${failureCount} failure`;
};

async function fetchJson<T>(
    input: RequestInfo | URL,
    init?: RequestInit,
    debugContext?: DebugRequestContext<T>,
): Promise<T> {
    const route = debugContext?.route || resolveRequestPath(input);
    const method = debugContext?.method || init?.method || 'GET';
    const correlationId = debugContext?.correlationId || createDebugTerminalCorrelationId('req');
    const startTime = Date.now();
    let response: Response;

    if (debugContext) {
        emitServiceDebugEvent({
            kind: 'request',
            label: debugContext.requestLabel || `${debugContext.operation} request`,
            context: {
                ...debugContext,
                route,
                endpoint: debugContext.endpoint || route,
                method,
                correlationId,
            },
            summary: debugContext.requestSummary,
            payload: debugContext.requestPayload,
        });
    }

    try {
        response = await fetch(input, {
            ...init,
            headers: withDebugRequestHeaders(init?.headers, correlationId),
        });
    } catch (error) {
        if (isAbortLikeError(error)) {
            if (debugContext) {
                emitServiceDebugEvent({
                    kind: 'log',
                    label: debugContext.errorLabel || `${debugContext.operation} aborted`,
                    context: {
                        ...debugContext,
                        route,
                        endpoint: debugContext.endpoint || route,
                        method,
                        correlationId,
                        phase: 'abort',
                    },
                    summary: 'Request aborted',
                    durationMs: Date.now() - startTime,
                    payload: { reason: 'ABORTED' },
                });
            }
            throw new Error('ABORTED');
        }

        if (debugContext) {
            emitServiceDebugEvent({
                kind: 'error',
                label: debugContext.errorLabel || `${debugContext.operation} failed`,
                context: {
                    ...debugContext,
                    route,
                    endpoint: debugContext.endpoint || route,
                    method,
                    correlationId,
                },
                summary: buildErrorSummary(error),
                durationMs: Date.now() - startTime,
                payload: { error },
            });
        }
        throw error;
    }

    const payload = await response.json().catch(() => null);

    if (!response.ok) {
        const errorMessage =
            payload && typeof payload.error === 'string'
                ? payload.error
                : `Request failed with status ${response.status}`;
        const requestError = new Error(errorMessage) as Error & {
            status?: number;
        };
        requestError.name = 'ApiRequestError';
        requestError.status = response.status;

        const failure = normalizeGenerationFailureInfo(payload?.failure);
        if (debugContext) {
            emitServiceDebugEvent({
                kind: 'error',
                label: debugContext.errorLabel || `${debugContext.operation} failed`,
                context: {
                    ...debugContext,
                    route,
                    endpoint: debugContext.endpoint || route,
                    method,
                    correlationId,
                },
                summary: buildErrorSummary(
                    failure ? attachGenerationFailure(new Error(requestError.message), failure) : requestError,
                ),
                status: response.status,
                durationMs: Date.now() - startTime,
                payload: {
                    error: requestError,
                    failure,
                    responsePayload: payload,
                },
            });
        }
        if (failure) {
            throw attachGenerationFailure(requestError, failure);
        }

        throw requestError;
    }

    if (debugContext) {
        emitServiceDebugEvent({
            kind: 'response',
            label: debugContext.responseLabel || `${debugContext.operation} response`,
            context: {
                ...debugContext,
                route,
                endpoint: debugContext.endpoint || route,
                method,
                correlationId,
            },
            status: response.status,
            durationMs: Date.now() - startTime,
            summary:
                typeof debugContext.responseSummary === 'function'
                    ? debugContext.responseSummary(payload as T)
                    : debugContext.responseSummary,
            payload:
                typeof debugContext.responsePayload === 'function'
                    ? debugContext.responsePayload(payload as T)
                    : (debugContext.responsePayload ?? payload),
        });
    }

    return payload as T;
}

async function fetchNdjson<T>(
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    onEvent: (event: T) => void,
    debugContext?: DebugRequestContext,
): Promise<void> {
    const route = debugContext?.route || resolveRequestPath(input);
    const method = debugContext?.method || init?.method || 'GET';
    const correlationId = debugContext?.correlationId || createDebugTerminalCorrelationId('stream');
    const startTime = Date.now();
    let response: Response;

    if (debugContext) {
        emitServiceDebugEvent({
            kind: 'request',
            label: debugContext.requestLabel || `${debugContext.operation} request`,
            context: {
                ...debugContext,
                route,
                endpoint: debugContext.endpoint || route,
                method,
                correlationId,
            },
            summary: debugContext.requestSummary,
            payload: debugContext.requestPayload,
        });
    }

    try {
        response = await fetch(input, {
            ...init,
            headers: withDebugRequestHeaders(init?.headers, correlationId),
        });
    } catch (error) {
        if (isAbortLikeError(error)) {
            if (debugContext) {
                emitServiceDebugEvent({
                    kind: 'log',
                    label: debugContext.errorLabel || `${debugContext.operation} aborted`,
                    context: {
                        ...debugContext,
                        route,
                        endpoint: debugContext.endpoint || route,
                        method,
                        correlationId,
                        phase: 'abort',
                    },
                    summary: 'Request aborted',
                    durationMs: Date.now() - startTime,
                    payload: { reason: 'ABORTED' },
                });
            }
            throw new Error('ABORTED');
        }

        if (debugContext) {
            emitServiceDebugEvent({
                kind: 'error',
                label: debugContext.errorLabel || `${debugContext.operation} failed`,
                context: {
                    ...debugContext,
                    route,
                    endpoint: debugContext.endpoint || route,
                    method,
                    correlationId,
                },
                summary: buildErrorSummary(error),
                durationMs: Date.now() - startTime,
                payload: { error },
            });
        }
        throw error;
    }

    if (!response.ok) {
        const payload = await response.json().catch(() => null);
        const errorMessage =
            payload && typeof payload.error === 'string'
                ? payload.error
                : `Request failed with status ${response.status}`;
        const requestError = new Error(errorMessage) as Error & {
            status?: number;
        };
        requestError.name = 'ApiRequestError';
        requestError.status = response.status;

        const failure = normalizeGenerationFailureInfo(payload?.failure);
        if (debugContext) {
            emitServiceDebugEvent({
                kind: 'error',
                label: debugContext.errorLabel || `${debugContext.operation} failed`,
                context: {
                    ...debugContext,
                    route,
                    endpoint: debugContext.endpoint || route,
                    method,
                    correlationId,
                },
                summary: buildErrorSummary(
                    failure ? attachGenerationFailure(new Error(requestError.message), failure) : requestError,
                ),
                status: response.status,
                durationMs: Date.now() - startTime,
                payload: {
                    error: requestError,
                    failure,
                    responsePayload: payload,
                },
            });
        }
        if (failure) {
            throw attachGenerationFailure(requestError, failure);
        }

        throw requestError;
    }

    if (!response.body) {
        throw new Error('Streaming response body was unavailable.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }

            buffer += decoder.decode(value, { stream: true });

            while (true) {
                const newlineIndex = buffer.indexOf('\n');
                if (newlineIndex < 0) {
                    break;
                }

                const line = buffer.slice(0, newlineIndex).trim();
                buffer = buffer.slice(newlineIndex + 1);

                if (!line) {
                    continue;
                }

                onEvent(JSON.parse(line) as T);
            }
        }

        const trailing = `${buffer}${decoder.decode()}`.trim();
        if (trailing) {
            onEvent(JSON.parse(trailing) as T);
        }
    } catch (error) {
        if (isAbortLikeError(error)) {
            if (debugContext) {
                emitServiceDebugEvent({
                    kind: 'log',
                    label: debugContext.errorLabel || `${debugContext.operation} aborted`,
                    context: {
                        ...debugContext,
                        route,
                        endpoint: debugContext.endpoint || route,
                        method,
                        correlationId,
                        phase: 'abort',
                    },
                    summary: 'Request aborted',
                    durationMs: Date.now() - startTime,
                    payload: { reason: 'ABORTED' },
                });
            }
            throw new Error('ABORTED');
        }

        if (debugContext) {
            emitServiceDebugEvent({
                kind: 'error',
                label: debugContext.errorLabel || `${debugContext.operation} failed`,
                context: {
                    ...debugContext,
                    route,
                    endpoint: debugContext.endpoint || route,
                    method,
                    correlationId,
                    phase: 'parse',
                },
                summary: buildErrorSummary(error),
                status: response.status,
                durationMs: Date.now() - startTime,
                payload: { error },
            });
        }
        throw error;
    }
}

type StreamRouteStartEvent = {
    type: 'start';
    sessionId: string;
};

type StreamRouteResultPartEvent = {
    type: 'result-part';
    sessionId: string;
    part: ResultPart;
};

type StreamRouteCompleteEvent = {
    type: 'complete';
    sessionId: string;
    response: GenerateResponse;
    summary: LiveProgressStreamTruthSummary;
};

type StreamRouteFailureEvent = {
    type: 'failure';
    sessionId: string;
    error: string;
    failure?: GenerateResponse['failure'];
    response?: GenerateResponse;
    summary: LiveProgressStreamTruthSummary;
};

type StreamRouteEvent =
    | StreamRouteStartEvent
    | StreamRouteResultPartEvent
    | StreamRouteCompleteEvent
    | StreamRouteFailureEvent;

export type GenerationLiveProgressEvent =
    | {
          type: 'start';
          sessionId: string;
          slotIndex?: number;
          batchSessionId?: string;
      }
    | {
          type: 'result-part';
          sessionId: string;
          part: ResultPart;
          slotIndex?: number;
          batchSessionId?: string;
      }
    | {
          type: 'summary';
          sessionId: string;
          summary: LiveProgressStreamTruthSummary;
          slotIndex?: number;
          batchSessionId?: string;
      };

type GenerationLiveProgressEventContext = {
    slotIndex?: number;
    batchSessionId?: string;
};

type LiveProgressClientAccumulator = {
    resultParts: ResultPart[];
    summary: LiveProgressStreamTruthSummary | null;
};

type StreamGenerationResponse = {
    response: GenerateResponse;
    didReceiveStreamEvent: boolean;
};

type GenerationResultPartialResponse = Pick<
    GenerateResponse,
    'text' | 'thoughts' | 'resultParts' | 'metadata' | 'grounding' | 'sessionHints' | 'conversation'
>;

type InitialBatchAttemptOutcome = {
    result: GenerationResult;
    needsRecovery: boolean;
};

const buildResultPartIdentityKey = (part: ResultPart) =>
    part.kind === 'thought-text' || part.kind === 'output-text'
        ? `${part.kind}:${part.sequence}:${part.text}`
        : `${part.kind}:${part.sequence}:${(part as ResultImagePart).mimeType}:${(part as ResultImagePart).imageUrl}`;

const mergeResultPartCollections = (
    baseParts: ResultPart[] | undefined,
    accumulatedParts: ResultPart[],
): ResultPart[] | undefined => {
    if (!baseParts?.length && accumulatedParts.length === 0) {
        return undefined;
    }

    const mergedParts = [...(baseParts || [])];
    const seenKeys = new Set(mergedParts.map(buildResultPartIdentityKey));

    accumulatedParts.forEach((part) => {
        const identityKey = buildResultPartIdentityKey(part);
        if (seenKeys.has(identityKey)) {
            return;
        }

        seenKeys.add(identityKey);
        mergedParts.push(part);
    });

    return mergedParts.sort((left, right) => left.sequence - right.sequence);
};

const buildResultPartTextSummary = (
    resultParts: ResultPart[] | undefined,
    kind: Extract<ResultPart['kind'], 'thought-text' | 'output-text'>,
): string | undefined => {
    const summary = (resultParts || [])
        .map((part) => (part.kind === kind ? part.text.trim() : ''))
        .filter(Boolean)
        .join('\n\n');

    return summary || undefined;
};

const mergeAccumulatedStreamPartialResponse = <
    T extends GenerateResponse | GenerationResultPartialResponse | undefined,
>(
    partialResponse: T,
    accumulator: LiveProgressClientAccumulator,
): T => {
    if (accumulator.summary?.orderingStable !== true || accumulator.resultParts.length === 0) {
        return partialResponse;
    }

    const mergedResultParts = mergeResultPartCollections(partialResponse?.resultParts, accumulator.resultParts);
    if (!mergedResultParts?.length) {
        return partialResponse;
    }

    return {
        ...(partialResponse || {}),
        text: partialResponse?.text ?? buildResultPartTextSummary(mergedResultParts, 'output-text'),
        thoughts: partialResponse?.thoughts ?? buildResultPartTextSummary(mergedResultParts, 'thought-text'),
        resultParts: mergedResultParts,
    } as T;
};

const buildLiveProgressEvent = (
    event: GenerationLiveProgressEvent,
    context?: GenerationLiveProgressEventContext,
): GenerationLiveProgressEvent => {
    if (typeof context?.slotIndex !== 'number' && !context?.batchSessionId) {
        return event;
    }

    return {
        ...event,
        ...(typeof context?.slotIndex === 'number' ? { slotIndex: context.slotIndex } : {}),
        ...(context?.batchSessionId ? { batchSessionId: context.batchSessionId } : {}),
    };
};

const delayWithAbort = async (delayMs: number, abortSignal?: AbortSignal): Promise<void> => {
    if (delayMs <= 0) {
        return;
    }

    await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
            clearTimeout(timer);
            reject(new Error('ABORTED'));
        };
        const timer = setTimeout(() => {
            if (abortSignal) {
                abortSignal.removeEventListener('abort', onAbort);
            }
            resolve();
        }, delayMs);

        if (abortSignal) {
            if (abortSignal.aborted) {
                clearTimeout(timer);
                reject(new Error('ABORTED'));
                return;
            }

            abortSignal.addEventListener('abort', onAbort, { once: true });
        }
    });
};

const shouldUseLiveProgressStream = (options: GenerateOptions, batchSize: number): boolean => {
    const effectiveThinking = resolveEffectiveGenerationThinking({
        model: options.model,
        thinkingLevel: options.thinkingLevel,
        includeThoughts: options.includeThoughts,
        optimizationMode: options.optimizationMode,
    });
    if (options.nb3StudioRequest) {
        return isNb3StudioStreamEligible({
            model: options.model,
            task: options.nb3StudioRequest.task,
            includeThoughts: effectiveThinking.includeThoughts,
            batchSize,
        });
    }
    return isLiveProgressEligibleRequest({
        model: options.model,
        executionMode: options.executionMode || 'single-turn',
        outputFormat: options.outputFormat || 'images-only',
        thinkingLevel: effectiveThinking.thinkingLevel,
        includeThoughts: effectiveThinking.includeThoughts,
        batchSize,
    });
};

const shouldUseLiveProgressFanOut = (options: GenerateOptions, batchSize: number): boolean => {
    if (options.nb3StudioRequest) {
        return false;
    }
    const effectiveThinking = resolveEffectiveGenerationThinking({
        model: options.model,
        thinkingLevel: options.thinkingLevel,
        includeThoughts: options.includeThoughts,
        optimizationMode: options.optimizationMode,
    });
    return (
        options.executionMode === 'interactive-batch-variants' &&
        isLiveProgressFanOutEligibleRequest({
            model: options.model,
            executionMode: options.executionMode,
            outputFormat: options.outputFormat || 'images-only',
            thinkingLevel: effectiveThinking.thinkingLevel,
            includeThoughts: effectiveThinking.includeThoughts,
            batchSize,
        })
    );
};

const isRetryableImageAbsenceFailure = (failure?: GenerateResponse['failure']): boolean =>
    failure?.code === 'no-image-data' || failure?.code === 'text-only';

const isRetryableImageAbsenceMessage = (message?: string): boolean => {
    const normalizedMessage = message?.toLowerCase() || '';
    return normalizedMessage.includes('no image data') || normalizedMessage.includes('text-only');
};

const shouldAttemptImageAbsenceRecovery = (result: GenerationResult): boolean =>
    result.status === 'failed' &&
    (isRetryableImageAbsenceFailure(result.failure) || isRetryableImageAbsenceMessage(result.error));

const buildSuccessGenerationResult = (
    slotIndex: number,
    response: GenerateResponse,
    receivedResult?: ImageReceivedResult,
): GenerationResult => ({
    slotIndex,
    status: 'success',
    url: response.imageUrl,
    displayUrl: receivedResult?.displayUrl || response.imageUrl,
    savedFilename: receivedResult?.savedFilename,
    text: response.text,
    thoughts: response.thoughts,
    resultParts: response.resultParts,
    metadata: response.metadata,
    grounding: response.grounding,
    sessionHints: response.sessionHints,
    conversation: response.conversation,
});

const buildFailedGenerationResult = (
    slotIndex: number,
    error: unknown,
    partialResponse?: GenerationResultPartialResponse,
): GenerationResult => {
    const normalizedError = error instanceof Error ? error : new Error(String(error));
    const failure = getGenerationFailure(normalizedError);
    const carriedPartialResponse =
        partialResponse ||
        ((normalizedError as Error & { partialResponse?: GenerationResultPartialResponse }).partialResponse ??
            undefined);

    return {
        slotIndex,
        status: 'failed',
        error: normalizedError.message,
        failure: failure || undefined,
        text: carriedPartialResponse?.text,
        thoughts: carriedPartialResponse?.thoughts,
        resultParts: carriedPartialResponse?.resultParts,
        metadata: carriedPartialResponse?.metadata,
        grounding: carriedPartialResponse?.grounding,
        sessionHints: carriedPartialResponse?.sessionHints,
        conversation: carriedPartialResponse?.conversation,
    };
};

const mergeRecoveredFailureResult = (
    initialResult: GenerationResult,
    recoveryResult: GenerationResult,
): GenerationResult => ({
    ...recoveryResult,
    slotIndex: initialResult.slotIndex,
    error: recoveryResult.error || initialResult.error,
    failure: recoveryResult.failure || initialResult.failure,
    text: recoveryResult.text ?? initialResult.text,
    thoughts: recoveryResult.thoughts ?? initialResult.thoughts,
    resultParts:
        recoveryResult.resultParts && recoveryResult.resultParts.length > 0
            ? recoveryResult.resultParts
            : initialResult.resultParts,
    metadata: recoveryResult.metadata ?? initialResult.metadata,
    grounding: recoveryResult.grounding ?? initialResult.grounding,
    sessionHints: recoveryResult.sessionHints ?? initialResult.sessionHints,
    conversation: recoveryResult.conversation ?? initialResult.conversation,
});

const executeBlockingImageAttempt = async (
    options: GenerateOptions,
    slotIndex: number,
    onImageReceived:
        | ((
              url: string,
              slotIndex: number,
          ) => Promise<ImageReceivedResult | undefined> | ImageReceivedResult | undefined)
        | undefined,
    onLog?: (msg: string) => void,
    abortSignal?: AbortSignal,
): Promise<GenerationResult> => {
    const correlationId = createDebugTerminalCorrelationId('image');

    try {
        const response = await generateSingleImage(options, slotIndex + 1, onLog, abortSignal, correlationId);
        if (!response.imageUrl) {
            throw new Error('Model returned no image data.');
        }

        const receivedResult = onImageReceived ? await onImageReceived(response.imageUrl, slotIndex) : undefined;
        return buildSuccessGenerationResult(slotIndex, response, receivedResult);
    } catch (error) {
        if (error instanceof Error && error.message === 'ABORTED') {
            return {
                slotIndex,
                status: 'failed',
                error: 'Generation cancelled',
            };
        }

        return buildFailedGenerationResult(slotIndex, error);
    }
};

const executeBlockingImageAttemptWithTransientRetry = async (
    options: GenerateOptions,
    slotIndex: number,
    onImageReceived:
        | ((
              url: string,
              slotIndex: number,
          ) => Promise<ImageReceivedResult | undefined> | ImageReceivedResult | undefined)
        | undefined,
    onLog?: (msg: string) => void,
    abortSignal?: AbortSignal,
): Promise<GenerationResult> => {
    const correlationId = createDebugTerminalCorrelationId('image');

    try {
        const response = await retryOperation(
            () => generateSingleImage(options, slotIndex + 1, onLog, abortSignal, correlationId),
            3,
            1500,
            {
                backoffMultiplier: 2,
                maxDelay: 8000,
                abortSignal,
                onLog,
                correlationId,
                route: '/api/images/generate',
                source: 'generation',
                operation: `Image #${slotIndex + 1}: blocking generation`,
            },
        );

        if (!response.imageUrl) {
            throw new Error('Model returned no image data.');
        }

        const receivedResult = onImageReceived ? await onImageReceived(response.imageUrl, slotIndex) : undefined;
        return buildSuccessGenerationResult(slotIndex, response, receivedResult);
    } catch (error) {
        if (error instanceof Error && error.message === 'ABORTED') {
            return {
                slotIndex,
                status: 'failed',
                error: 'Generation cancelled',
            };
        }

        return buildFailedGenerationResult(slotIndex, error);
    }
};

// Helper to ensure we get the key
export const checkApiKey = async (): Promise<boolean> => {
    try {
        const payload = await fetchJson<{ hasApiKey: boolean }>('/api/runtime-config', undefined, {
            source: 'runtime',
            route: '/api/runtime-config',
            method: 'GET',
            operation: 'Runtime config',
            requestLabel: 'Runtime config request',
            requestSummary: 'Check API key availability',
            responseLabel: 'Runtime config response',
            responseSummary: (result: { hasApiKey: boolean }) =>
                result.hasApiKey ? 'API key available' : 'API key missing',
            responsePayload: (result: { hasApiKey: boolean }) => ({ hasApiKey: result.hasApiKey }),
            errorLabel: 'Runtime config request failed',
        });
        return payload.hasApiKey;
    } catch {
        return false;
    }
};

const generateSingleImageStream = async (
    options: GenerateOptions,
    imgIndex: number = 1,
    onLog?: (msg: string) => void,
    abortSignal?: AbortSignal,
    onLiveProgressEvent?: (event: GenerationLiveProgressEvent) => void,
    eventContext?: GenerationLiveProgressEventContext,
    correlationId?: string,
): Promise<StreamGenerationResponse> => {
    const finalPrompt =
        options.nb3StudioRequest?.task === 'upscale' ? '' : buildStyleAwareImagePrompt(options);
    const requestBody = buildImageGenerateRequestBody(options, finalPrompt);
    const resolvedCorrelationId = correlationId || createDebugTerminalCorrelationId('stream');
    const streamStartTime = Date.now();
    let finalResponse: GenerateResponse | null = null;
    let streamFailure: StreamRouteFailureEvent | null = null;
    let didReceiveStreamEvent = false;
    const streamAccumulator: LiveProgressClientAccumulator = {
        resultParts: [],
        summary: null,
    };

    try {
        onLog?.(`Image #${imgIndex}: Opening live progress stream...`);

        if (abortSignal?.aborted) {
            throw new Error('ABORTED');
        }

        await fetchNdjson<StreamRouteEvent>(
            '/api/images/generate-stream',
            {
                method: 'POST',
                headers: jsonHeaders,
                signal: abortSignal,
                body: JSON.stringify(requestBody),
            },
            (event) => {
                didReceiveStreamEvent = true;

                if (event.type === 'start') {
                    emitServiceDebugEvent({
                        kind: 'stream',
                        label: `Image #${imgIndex}: Stream opened`,
                        context: {
                            source: 'generation',
                            operation: 'Image stream',
                            route: '/api/images/generate-stream',
                            method: 'POST',
                            phase: 'start',
                            correlationId: resolvedCorrelationId,
                        },
                        summary: event.sessionId,
                        sessionId: event.sessionId,
                        batchSessionId: eventContext?.batchSessionId,
                        slotIndex: eventContext?.slotIndex,
                        payload: { event },
                    });
                    onLiveProgressEvent?.(
                        buildLiveProgressEvent(
                            {
                                type: 'start',
                                sessionId: event.sessionId,
                            },
                            eventContext,
                        ),
                    );
                    return;
                }

                if (event.type === 'result-part') {
                    const identityKey = buildResultPartIdentityKey(event.part);
                    const alreadyTracked = streamAccumulator.resultParts.some(
                        (part) => buildResultPartIdentityKey(part) === identityKey,
                    );

                    if (!alreadyTracked) {
                        streamAccumulator.resultParts = [...streamAccumulator.resultParts, event.part].sort(
                            (left, right) => left.sequence - right.sequence,
                        );
                    }

                    emitServiceDebugEvent({
                        kind: 'stream',
                        label: `Image #${imgIndex}: Stream part`,
                        context: {
                            source: 'generation',
                            operation: 'Image stream',
                            route: '/api/images/generate-stream',
                            method: 'POST',
                            phase: 'result-part',
                            correlationId: resolvedCorrelationId,
                        },
                        summary: buildStreamPartSummary(event.part),
                        sessionId: event.sessionId,
                        batchSessionId: eventContext?.batchSessionId,
                        slotIndex: eventContext?.slotIndex,
                        payload: { part: event.part, accumulatedResultParts: streamAccumulator.resultParts.length },
                    });

                    onLiveProgressEvent?.(
                        buildLiveProgressEvent(
                            {
                                type: 'result-part',
                                sessionId: event.sessionId,
                                part: event.part,
                            },
                            eventContext,
                        ),
                    );
                    return;
                }

                if (event.type === 'complete') {
                    streamAccumulator.summary = event.summary;
                    finalResponse = mergeAccumulatedStreamPartialResponse(event.response, streamAccumulator);
                    emitServiceDebugEvent({
                        kind: 'stream',
                        label: `Image #${imgIndex}: Stream complete`,
                        context: {
                            source: 'generation',
                            operation: 'Image stream',
                            route: '/api/images/generate-stream',
                            method: 'POST',
                            phase: 'complete',
                            correlationId: resolvedCorrelationId,
                        },
                        summary: event.summary.truthfulnessOutcome,
                        sessionId: event.sessionId,
                        batchSessionId: eventContext?.batchSessionId,
                        slotIndex: eventContext?.slotIndex,
                        payload: { summary: event.summary },
                    });
                    onLiveProgressEvent?.(
                        buildLiveProgressEvent(
                            {
                                type: 'summary',
                                sessionId: event.sessionId,
                                summary: event.summary,
                            },
                            eventContext,
                        ),
                    );
                    return;
                }

                streamAccumulator.summary = event.summary;
                streamFailure = {
                    ...event,
                    response: mergeAccumulatedStreamPartialResponse(event.response, streamAccumulator),
                };
                emitServiceDebugEvent({
                    kind: 'error',
                    label: `Image #${imgIndex}: Stream failure event`,
                    context: {
                        source: 'generation',
                        operation: 'Image stream',
                        route: '/api/images/generate-stream',
                        method: 'POST',
                        phase: 'failure',
                        correlationId: resolvedCorrelationId,
                    },
                    summary: event.error,
                    sessionId: event.sessionId,
                    batchSessionId: eventContext?.batchSessionId,
                    slotIndex: eventContext?.slotIndex,
                    payload: {
                        error: event.error,
                        failure: event.failure,
                        response: streamFailure.response,
                        summary: event.summary,
                    },
                });
                onLiveProgressEvent?.(
                    buildLiveProgressEvent(
                        {
                            type: 'summary',
                            sessionId: event.sessionId,
                            summary: event.summary,
                        },
                        eventContext,
                    ),
                );
            },
            {
                source: 'generation',
                route: '/api/images/generate-stream',
                method: 'POST',
                operation: 'Image stream',
                correlationId: resolvedCorrelationId,
                requestLabel: `Image #${imgIndex}: Stream request`,
                requestSummary: buildGenerateRequestSummary(requestBody, imgIndex),
                requestPayload: requestBody,
                errorLabel: `Image #${imgIndex}: Stream request failed`,
            },
        );
    } catch (error) {
        if (isAbortLikeError(error)) {
            throw new Error('ABORTED');
        }

        const streamError = error as Error & { didReceiveStreamEvent?: boolean; partialResponse?: GenerateResponse };
        streamError.didReceiveStreamEvent = didReceiveStreamEvent;
        streamError.partialResponse = mergeAccumulatedStreamPartialResponse(
            streamError.partialResponse,
            streamAccumulator,
        );
        emitServiceDebugEvent({
            kind: 'error',
            label: `Image #${imgIndex}: Stream failed`,
            context: {
                source: 'generation',
                operation: 'Image stream',
                route: '/api/images/generate-stream',
                method: 'POST',
                phase: 'exception',
                correlationId: resolvedCorrelationId,
            },
            summary: buildErrorSummary(streamError),
            durationMs: Date.now() - streamStartTime,
            batchSessionId: eventContext?.batchSessionId,
            slotIndex: eventContext?.slotIndex,
            payload: {
                error: streamError,
                partialResponse: streamError.partialResponse,
                didReceiveStreamEvent,
            },
        });
        throw streamError;
    }

    const failurePayload = streamFailure as StreamRouteFailureEvent | null;
    if (failurePayload) {
        const requestError = new Error(failurePayload.error) as Error & {
            didReceiveStreamEvent?: boolean;
            partialResponse?: GenerateResponse;
        };
        requestError.didReceiveStreamEvent = didReceiveStreamEvent;
        requestError.partialResponse = failurePayload.response;

        if (failurePayload.failure) {
            throw attachGenerationFailure(requestError, failurePayload.failure);
        }

        throw requestError;
    }

    if (!finalResponse) {
        const requestError = new Error('Streaming response completed without a final payload.') as Error & {
            didReceiveStreamEvent?: boolean;
        };
        requestError.didReceiveStreamEvent = didReceiveStreamEvent;
        emitServiceDebugEvent({
            kind: 'error',
            label: `Image #${imgIndex}: Stream completed without payload`,
            context: {
                source: 'generation',
                operation: 'Image stream',
                route: '/api/images/generate-stream',
                method: 'POST',
                phase: 'final-payload',
                correlationId: resolvedCorrelationId,
            },
            summary: requestError.message,
            durationMs: Date.now() - streamStartTime,
            batchSessionId: eventContext?.batchSessionId,
            slotIndex: eventContext?.slotIndex,
        });
        throw requestError;
    }

    onLog?.(`Image #${imgIndex}: Success.`);

    emitServiceDebugEvent({
        kind: 'response',
        label: `Image #${imgIndex}: Stream response`,
        context: {
            source: 'generation',
            operation: 'Image stream',
            route: '/api/images/generate-stream',
            method: 'POST',
            phase: 'final-response',
            correlationId: resolvedCorrelationId,
        },
        durationMs: Date.now() - streamStartTime,
        summary: buildDebugResponseSummary(finalResponse),
        batchSessionId: eventContext?.batchSessionId,
        slotIndex: eventContext?.slotIndex,
        payload: finalResponse,
    });

    return {
        response: finalResponse,
        didReceiveStreamEvent,
    };
};

const executeInteractiveStreamSlot = async (
    options: GenerateOptions,
    slotIndex: number,
    onImageReceived:
        | ((
              url: string,
              slotIndex: number,
          ) => Promise<ImageReceivedResult | undefined> | ImageReceivedResult | undefined)
        | undefined,
    onLog?: (msg: string) => void,
    abortSignal?: AbortSignal,
    onLiveProgressEvent?: (event: GenerationLiveProgressEvent) => void,
    eventContext?: GenerationLiveProgressEventContext,
): Promise<GenerationResult> => {
    const correlationId = createDebugTerminalCorrelationId('stream');

    try {
        const streamed = await generateSingleImageStream(
            options,
            slotIndex + 1,
            onLog,
            abortSignal,
            onLiveProgressEvent,
            eventContext,
            correlationId,
        );

        if (!streamed.response.imageUrl) {
            throw new Error('Model returned no image data.');
        }

        const receivedResult = onImageReceived
            ? await onImageReceived(streamed.response.imageUrl, slotIndex)
            : undefined;
        return buildSuccessGenerationResult(slotIndex, streamed.response, receivedResult);
    } catch (error: any) {
        if (error.message === 'ABORTED') {
            return {
                slotIndex,
                status: 'failed',
                error: 'Generation cancelled',
            };
        }

        if (!error.didReceiveStreamEvent) {
            onLog?.(`Image #${slotIndex + 1}: Live progress stream unavailable, falling back to blocking request.`);

            const blockingFallbackResult = await executeBlockingImageAttemptWithTransientRetry(
                options,
                slotIndex,
                onImageReceived,
                onLog,
                abortSignal,
            );

            if (shouldAttemptImageAbsenceRecovery(blockingFallbackResult)) {
                onLog?.(`Image #${slotIndex + 1}: Blocking request returned no final image. Retrying once.`);
                const recoveredResult = await executeBlockingImageAttempt(
                    options,
                    slotIndex,
                    onImageReceived,
                    onLog,
                    abortSignal,
                );
                return recoveredResult.status === 'success'
                    ? recoveredResult
                    : mergeRecoveredFailureResult(blockingFallbackResult, recoveredResult);
            }

            return blockingFallbackResult;
        }

        const streamedFailureResult = buildFailedGenerationResult(slotIndex, error);

        if (shouldAttemptImageAbsenceRecovery(streamedFailureResult)) {
            onLog?.(
                `Image #${slotIndex + 1}: Live progress returned no final image. Retrying once with blocking request.`,
            );
            const recoveredResult = await executeBlockingImageAttempt(
                options,
                slotIndex,
                onImageReceived,
                onLog,
                abortSignal,
            );
            return recoveredResult.status === 'success'
                ? recoveredResult
                : mergeRecoveredFailureResult(streamedFailureResult, recoveredResult);
        }

        return streamedFailureResult;
    }
};
export const promptForApiKey = async (): Promise<void> => {
    window.alert('Missing GEMINI_API_KEY. Add it to .env.local and restart the dev server.');
};

// --- Text Utilities (Prompt Engineering) ---

export type PromptToolFallbackReason = 'none' | 'model-fallback' | 'tier-fallback';

export type PromptToolExecutionMeta = {
    optimizationMode: OptimizationMode;
    model: string;
    effectiveTier: 'free' | 'paid';
    requestedTier: 'free' | 'paid';
    isFallback: boolean;
    fallbackReason: PromptToolFallbackReason;
};

let lastPromptToolExecutionMeta: PromptToolExecutionMeta | null = null;

let activePromptToolAbortController: AbortController | null = null;

export const abortActivePromptTools = (): void => {
    if (activePromptToolAbortController) {
        activePromptToolAbortController.abort();
        activePromptToolAbortController = null;
    }
    lastPromptToolExecutionMeta = null;
};

const createPromptToolAbortSignal = (externalSignal?: AbortSignal): AbortSignal => {
    if (activePromptToolAbortController) {
        activePromptToolAbortController.abort();
    }
    const controller = new AbortController();
    activePromptToolAbortController = controller;
    if (externalSignal) {
        if (externalSignal.aborted) {
            controller.abort();
        } else {
            externalSignal.addEventListener('abort', () => controller.abort(), { once: true });
        }
    }
    return controller.signal;
};

export const setLastPromptToolExecutionMeta = (meta: PromptToolExecutionMeta | null): void => {
    lastPromptToolExecutionMeta = meta;
};

export const consumeLastPromptToolExecutionMeta = (): PromptToolExecutionMeta | null => {
    const meta = lastPromptToolExecutionMeta;
    lastPromptToolExecutionMeta = null;
    return meta;
};

export const enhancePromptWithGemini = async (
    currentPrompt: string,
    lang: Language,
    thinkingLevel: PromptThinkingLevel = 'minimal',
    optimizationMode?: OptimizationMode,
    abortSignal?: AbortSignal,
): Promise<string> => {
    const testOverride = getBrowserOnlyTestGeminiServiceOverrides()?.enhancePromptWithGemini;
    if (testOverride) {
        return await testOverride(currentPrompt, lang, thinkingLevel, optimizationMode);
    }

    const effectiveAbortSignal = createPromptToolAbortSignal(abortSignal);
    const correlationId = createDebugTerminalCorrelationId('prompt');
    const requestPayload = {
        currentPrompt,
        lang,
        thinkingLevel,
        optimizationMode: normalizeOptimizationMode(optimizationMode),
    };
    const response = await retryOperation(
        () =>
            fetchJson<{ text: string; executionMeta?: PromptToolExecutionMeta }>(
                '/api/prompt/enhance',
                {
                    method: 'POST',
                    headers: jsonHeaders,
                    signal: effectiveAbortSignal,
                    body: JSON.stringify(requestPayload),
                },
                {
                    source: 'prompt-tools',
                    route: '/api/prompt/enhance',
                    method: 'POST',
                    operation: 'Prompt enhancer',
                    correlationId,
                    requestLabel: 'Prompt enhancer request',
                    requestSummary: `Prompt enhancer (${lang})`,
                    requestPayload,
                    responseLabel: 'Prompt enhancer response',
                    responseSummary: (result: { text: string; executionMeta?: PromptToolExecutionMeta }) =>
                        buildTextResponseSummary(result.text),
                    responsePayload: (result: { text: string; executionMeta?: PromptToolExecutionMeta }) => ({
                        text: result.text,
                        executionMeta: result.executionMeta,
                    }),
                    errorLabel: 'Prompt enhancer failed',
                },
            ),
        2,
        1500,
        {
            backoffMultiplier: 2,
            maxDelay: 8000,
            abortSignal: effectiveAbortSignal,
            correlationId,
            route: '/api/prompt/enhance',
            source: 'prompt-tools',
            operation: 'Prompt enhancer',
        },
    );

    if (response.executionMeta) {
        setLastPromptToolExecutionMeta(response.executionMeta);
        if (response.executionMeta.isFallback) {
            emitServiceDebugEvent({
                kind: 'log',
                label: `Prompt enhancer fallback (${response.executionMeta.fallbackReason})`,
                context: {
                    source: 'prompt-tools',
                    operation: 'Prompt enhancer',
                    route: '/api/prompt/enhance',
                    method: 'POST',
                    phase: 'runtime',
                    correlationId,
                },
                summary: `Switched to ${response.executionMeta.model} (${response.executionMeta.effectiveTier}) due to ${response.executionMeta.fallbackReason}`,
                payload: { executionMeta: response.executionMeta },
            });
        }
    } else {
        setLastPromptToolExecutionMeta(null);
    }

    const promptText = response.text?.trim();
    if (!promptText) {
        emitServiceDebugEvent({
            kind: 'error',
            label: 'Prompt enhancer returned empty text',
            context: {
                source: 'prompt-tools',
                operation: 'Prompt enhancer',
                route: '/api/prompt/enhance',
                method: 'POST',
                phase: 'validation',
                correlationId,
            },
            summary: 'Prompt enhancement returned empty text.',
            payload: { response },
        });
        throw new Error('Prompt enhancement returned empty text.');
    }

    return promptText;
};

export const generateRandomPrompt = async (
    lang: Language,
    thinkingLevel: PromptThinkingLevel = 'minimal',
    optimizationMode?: OptimizationMode,
    abortSignal?: AbortSignal,
): Promise<string> => {
    const testOverride = getBrowserOnlyTestGeminiServiceOverrides()?.generateRandomPrompt;
    if (testOverride) {
        return await testOverride(lang, thinkingLevel, optimizationMode);
    }

    const effectiveAbortSignal = createPromptToolAbortSignal(abortSignal);
    const correlationId = createDebugTerminalCorrelationId('prompt');
    const requestPayload = {
        lang,
        thinkingLevel,
        optimizationMode: normalizeOptimizationMode(optimizationMode),
    };
    const response = await retryOperation(
        () =>
            fetchJson<{ text: string; executionMeta?: PromptToolExecutionMeta }>(
                '/api/prompt/random',
                {
                    method: 'POST',
                    headers: jsonHeaders,
                    signal: effectiveAbortSignal,
                    body: JSON.stringify(requestPayload),
                },
                {
                    source: 'prompt-tools',
                    route: '/api/prompt/random',
                    method: 'POST',
                    operation: 'Random prompt',
                    correlationId,
                    requestLabel: 'Random prompt request',
                    requestSummary: `Random prompt (${lang})`,
                    requestPayload,
                    responseLabel: 'Random prompt response',
                    responseSummary: (result: { text: string; executionMeta?: PromptToolExecutionMeta }) =>
                        buildTextResponseSummary(result.text),
                    responsePayload: (result: { text: string; executionMeta?: PromptToolExecutionMeta }) => ({
                        text: result.text,
                        executionMeta: result.executionMeta,
                    }),
                    errorLabel: 'Random prompt failed',
                },
            ),
        2,
        1500,
        {
            backoffMultiplier: 2,
            maxDelay: 8000,
            abortSignal: effectiveAbortSignal,
            correlationId,
            route: '/api/prompt/random',
            source: 'prompt-tools',
            operation: 'Random prompt',
        },
    );

    if (response.executionMeta) {
        setLastPromptToolExecutionMeta(response.executionMeta);
        if (response.executionMeta.isFallback) {
            emitServiceDebugEvent({
                kind: 'log',
                label: `Random prompt fallback (${response.executionMeta.fallbackReason})`,
                context: {
                    source: 'prompt-tools',
                    operation: 'Random prompt',
                    route: '/api/prompt/random',
                    method: 'POST',
                    phase: 'runtime',
                    correlationId,
                },
                summary: `Switched to ${response.executionMeta.model} (${response.executionMeta.effectiveTier}) due to ${response.executionMeta.fallbackReason}`,
                payload: { executionMeta: response.executionMeta },
            });
        }
    } else {
        setLastPromptToolExecutionMeta(null);
    }

    const promptText = response.text?.trim();
    if (!promptText) {
        emitServiceDebugEvent({
            kind: 'error',
            label: 'Random prompt returned empty text',
            context: {
                source: 'prompt-tools',
                operation: 'Random prompt',
                route: '/api/prompt/random',
                method: 'POST',
                phase: 'validation',
                correlationId,
            },
            summary: 'Random prompt generation returned empty text.',
            payload: { response },
        });
        throw new Error('Random prompt generation returned empty text.');
    }

    return promptText;
};

export const generatePromptFromImage = async (
    imageDataUrl: string,
    lang: Language,
    thinkingLevel: PromptThinkingLevel = 'minimal',
    optimizationMode?: OptimizationMode,
    abortSignal?: AbortSignal,
): Promise<string> => {
    const testOverride = getBrowserOnlyTestGeminiServiceOverrides()?.generatePromptFromImage;
    if (testOverride) {
        return await testOverride(imageDataUrl, lang, thinkingLevel, optimizationMode);
    }

    const effectiveAbortSignal = createPromptToolAbortSignal(abortSignal);
    const correlationId = createDebugTerminalCorrelationId('prompt');
    const requestPayload = {
        imageDataUrl,
        lang,
        thinkingLevel,
        optimizationMode: normalizeOptimizationMode(optimizationMode),
    };
    const response = await retryOperation(
        () =>
            fetchJson<{ text: string; executionMeta?: PromptToolExecutionMeta }>(
                '/api/prompt/image-to-prompt',
                {
                    method: 'POST',
                    headers: jsonHeaders,
                    signal: effectiveAbortSignal,
                    body: JSON.stringify(requestPayload),
                },
                {
                    source: 'prompt-tools',
                    route: '/api/prompt/image-to-prompt',
                    method: 'POST',
                    operation: 'Image to prompt',
                    correlationId,
                    requestLabel: 'Image-to-prompt request',
                    requestSummary: `Image-to-prompt (${lang})`,
                    requestPayload,
                    responseLabel: 'Image-to-prompt response',
                    responseSummary: (result: { text: string; executionMeta?: PromptToolExecutionMeta }) =>
                        buildTextResponseSummary(result.text),
                    responsePayload: (result: { text: string; executionMeta?: PromptToolExecutionMeta }) => ({
                        text: result.text,
                        executionMeta: result.executionMeta,
                    }),
                    errorLabel: 'Image-to-prompt failed',
                },
            ),
        2,
        1500,
        {
            backoffMultiplier: 2,
            maxDelay: 8000,
            abortSignal: effectiveAbortSignal,
            correlationId,
            route: '/api/prompt/image-to-prompt',
            source: 'prompt-tools',
            operation: 'Image to prompt',
        },
    );

    if (response.executionMeta) {
        setLastPromptToolExecutionMeta(response.executionMeta);
        if (response.executionMeta.isFallback) {
            emitServiceDebugEvent({
                kind: 'log',
                label: `Image-to-prompt fallback (${response.executionMeta.fallbackReason})`,
                context: {
                    source: 'prompt-tools',
                    operation: 'Image to prompt',
                    route: '/api/prompt/image-to-prompt',
                    method: 'POST',
                    phase: 'runtime',
                    correlationId,
                },
                summary: `Switched to ${response.executionMeta.model} (${response.executionMeta.effectiveTier}) due to ${response.executionMeta.fallbackReason}`,
                payload: { executionMeta: response.executionMeta },
            });
        }
    } else {
        setLastPromptToolExecutionMeta(null);
    }

    const promptText = response.text?.trim();
    if (!promptText) {
        emitServiceDebugEvent({
            kind: 'error',
            label: 'Image-to-prompt returned empty text',
            context: {
                source: 'prompt-tools',
                operation: 'Image to prompt',
                route: '/api/prompt/image-to-prompt',
                method: 'POST',
                phase: 'validation',
                correlationId,
            },
            summary: 'Image to prompt returned empty text.',
            payload: { response },
        });
        throw new Error('Image to prompt returned empty text.');
    }

    return promptText;
};

// --- Image Generation Logic ---

const generateSingleImage = async (
    options: GenerateOptions,
    imgIndex: number = 1,
    onLog?: (msg: string) => void,
    abortSignal?: AbortSignal,
    correlationId?: string,
): Promise<GenerateResponse> => {
    const finalPrompt =
        options.nb3StudioRequest?.task === 'upscale' ? '' : buildStyleAwareImagePrompt(options);
    const requestBody = buildImageGenerateRequestBody(options, finalPrompt);

    try {
        onLog?.(`Image #${imgIndex}: Sending request...`);

        if (abortSignal?.aborted) {
            throw new Error('ABORTED');
        }

        const response = await fetchJson<GenerateResponse>(
            '/api/images/generate',
            {
                method: 'POST',
                headers: jsonHeaders,
                signal: abortSignal,
                body: JSON.stringify(requestBody),
            },
            {
                source: 'generation',
                route: '/api/images/generate',
                method: 'POST',
                operation: 'Image generation',
                correlationId,
                requestLabel: `Image #${imgIndex}: Blocking request`,
                requestSummary: buildGenerateRequestSummary(requestBody, imgIndex),
                requestPayload: requestBody,
                responseLabel: `Image #${imgIndex}: Blocking response`,
                responseSummary: (result: GenerateResponse) => buildDebugResponseSummary(result),
                responsePayload: (result: GenerateResponse) => result,
                errorLabel: `Image #${imgIndex}: Blocking request failed`,
            },
        );

        onLog?.(`Image #${imgIndex}: Success.`);
        return response;
    } catch (error: any) {
        if (isAbortLikeError(error)) {
            throw new Error('ABORTED');
        }

        const failure = getGenerationFailure(error);
        if (failure) {
            throw attachGenerationFailure(new Error(failure.message), failure);
        }

        const errorMessage = error.message || 'Unknown error';

        if (errorMessage.includes('limit: 0')) {
            throw new Error('API key quota exceeded. This model requires a paid API key or billing enabled.');
        }

        throw new Error(errorMessage);
    }
};

export type GenerationResult = {
    slotIndex: number;
    status: 'success' | 'failed';
    url?: string;
    displayUrl?: string;
    error?: string;
    failure?: GenerateResponse['failure'];
    savedFilename?: string;
    text?: string;
    thoughts?: string;
    resultParts?: ResultPart[];
    metadata?: Record<string, unknown>;
    grounding?: GenerateResponse['grounding'];
    sessionHints?: GenerateResponse['sessionHints'];
    conversation?: GenerateResponse['conversation'];
};

export type BrowserOnlyTestGenerateImageContext = {
    batchSize: number;
    abortSignal?: AbortSignal;
    onProgress?: (current: number, total: number) => void;
    onResult?: (result: GenerationResult) => void;
    onImageReceived?: (
        url: string,
        slotIndex: number,
    ) => Promise<ImageReceivedResult | undefined> | ImageReceivedResult | undefined;
    onLog?: (message: string) => void;
    onLiveProgressEvent?: (event: GenerationLiveProgressEvent) => void;
    onSlotStart?: (slotIndex: number) => void;
};

export type BrowserOnlyTestGeminiServiceOverrides = {
    enhancePromptWithGemini?: (
        currentPrompt: string,
        lang?: Language,
        thinkingLevel?: PromptThinkingLevel,
        optimizationMode?: OptimizationMode,
    ) => Promise<string> | string;
    generateRandomPrompt?: (
        lang?: Language,
        thinkingLevel?: PromptThinkingLevel,
        optimizationMode?: OptimizationMode,
    ) => Promise<string> | string;
    generatePromptFromImage?: (
        imageDataUrl: string,
        lang?: Language,
        thinkingLevel?: PromptThinkingLevel,
        optimizationMode?: OptimizationMode,
    ) => Promise<string> | string;
    generateImageWithGemini?: (
        options: GenerateOptions,
        context: BrowserOnlyTestGenerateImageContext,
    ) => Promise<GenerationResult[]> | GenerationResult[];
};

export const getBrowserOnlyTestGeminiServiceOverrides = (): BrowserOnlyTestGeminiServiceOverrides | null => {
    if (typeof window === 'undefined') {
        return null;
    }

    const globalWindow = window as typeof window & {
        __NBU_TEST_SERVICE_OVERRIDES__?: BrowserOnlyTestGeminiServiceOverrides;
    };

    return globalWindow.__NBU_TEST_SERVICE_OVERRIDES__ || null;
};

export type RemoteQueuedBatchJob = {
    name: string;
    displayName: string;
    state: string;
    model: string;
    createTime?: string;
    updateTime?: string;
    startTime?: string;
    endTime?: string;
    error?: string | null;
    hasImportablePayload: boolean;
    inlinedResponseCount?: number;
    batchStats?: QueuedBatchJobStats | null;
};

export type QueuedBatchImportResult = {
    index: number;
    status: 'success' | 'failed';
    imageUrl?: string;
    text?: string;
    thoughts?: string;
    grounding?: GenerateResponse['grounding'];
    sessionHints?: Record<string, unknown>;
    error?: string;
};

type SubmitQueuedBatchOptions = GenerateOptions & {
    requestCount: number;
    displayName?: string;
};

export const submitQueuedBatchJob = async (options: SubmitQueuedBatchOptions): Promise<RemoteQueuedBatchJob> => {
    const finalPrompt = buildStyleAwareImagePrompt(options);
    const requestPayload = {
        ...buildImageGenerateRequestBody(options, finalPrompt),
        executionMode: 'queued-batch-job' as const,
        requestCount: Math.max(1, Math.min(10, Math.floor(options.requestCount || 1))),
        displayName: options.displayName,
    };

    const response = await fetchJson<{ job: RemoteQueuedBatchJob }>(
        '/api/batches/create',
        {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify(requestPayload),
        },
        {
            source: 'batch',
            route: '/api/batches/create',
            method: 'POST',
            operation: 'Batch create',
            requestLabel: 'Batch create request',
            requestSummary: `${options.model} | ${options.displayName || 'untitled'} | ${options.requestCount} request(s)`,
            requestPayload,
            responseLabel: 'Batch create response',
            responseSummary: (result: { job: RemoteQueuedBatchJob }) => buildBatchJobSummary(result.job),
            responsePayload: (result: { job: RemoteQueuedBatchJob }) => ({ job: result.job }),
            errorLabel: 'Batch create failed',
        },
    );

    return response.job;
};

export const getQueuedBatchJob = async (name: string): Promise<RemoteQueuedBatchJob> => {
    const requestPayload = { name };
    const response = await fetchJson<{ job: RemoteQueuedBatchJob }>(
        '/api/batches/get',
        {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify(requestPayload),
        },
        {
            source: 'batch',
            route: '/api/batches/get',
            method: 'POST',
            operation: 'Batch get',
            requestLabel: 'Batch status request',
            requestSummary: name,
            requestPayload,
            responseLabel: 'Batch status response',
            responseSummary: (result: { job: RemoteQueuedBatchJob }) => buildBatchJobSummary(result.job),
            responsePayload: (result: { job: RemoteQueuedBatchJob }) => ({ job: result.job }),
            errorLabel: 'Batch status request failed',
        },
    );

    return response.job;
};

export const cancelQueuedBatchJob = async (name: string): Promise<RemoteQueuedBatchJob> => {
    const requestPayload = { name };
    const response = await fetchJson<{ job: RemoteQueuedBatchJob }>(
        '/api/batches/cancel',
        {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify(requestPayload),
        },
        {
            source: 'batch',
            route: '/api/batches/cancel',
            method: 'POST',
            operation: 'Batch cancel',
            requestLabel: 'Batch cancel request',
            requestSummary: name,
            requestPayload,
            responseLabel: 'Batch cancel response',
            responseSummary: (result: { job: RemoteQueuedBatchJob }) => buildBatchJobSummary(result.job),
            responsePayload: (result: { job: RemoteQueuedBatchJob }) => ({ job: result.job }),
            errorLabel: 'Batch cancel failed',
        },
    );

    return response.job;
};

export const listQueuedBatchJobs = async (pageSize = 20): Promise<RemoteQueuedBatchJob[]> => {
    const requestPayload = { pageSize };
    const response = await fetchJson<{ jobs: RemoteQueuedBatchJob[] }>(
        '/api/batches/list',
        {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify(requestPayload),
        },
        {
            source: 'batch',
            route: '/api/batches/list',
            method: 'POST',
            operation: 'Batch list',
            requestLabel: 'Batch list request',
            requestSummary: `Page size: ${pageSize}`,
            requestPayload,
            responseLabel: 'Batch list response',
            responseSummary: (result: { jobs: RemoteQueuedBatchJob[] }) => `${result.jobs.length} remote job(s) found`,
            responsePayload: (result: { jobs: RemoteQueuedBatchJob[] }) => ({ count: result.jobs.length }),
            errorLabel: 'Batch list request failed',
        },
    );

    return response.jobs;
};

export const deleteQueuedBatchJob = async (name: string): Promise<{ ok: boolean; name: string }> => {
    const requestPayload = { name };
    const response = await fetchJson<{ ok: boolean; name: string }>(
        '/api/batches/delete',
        {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify(requestPayload),
        },
        {
            source: 'batch',
            route: '/api/batches/delete',
            method: 'POST',
            operation: 'Batch delete',
            requestLabel: 'Batch delete request',
            requestSummary: name,
            requestPayload,
            responseLabel: 'Batch delete response',
            responseSummary: (result: { ok: boolean; name: string }) => `Deleted ${result.name}`,
            responsePayload: (result: { ok: boolean; name: string }) => result,
            errorLabel: 'Batch delete failed',
        },
    );

    return response;
};

export const importQueuedBatchJobResults = async (
    name: string,
): Promise<{ job: RemoteQueuedBatchJob; results: QueuedBatchImportResult[] }> => {
    const requestPayload = { name };
    return await fetchJson<{ job: RemoteQueuedBatchJob; results: QueuedBatchImportResult[] }>(
        '/api/batches/import',
        {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify(requestPayload),
        },
        {
            source: 'batch',
            route: '/api/batches/import',
            method: 'POST',
            operation: 'Batch import',
            requestLabel: 'Batch import request',
            requestSummary: name,
            requestPayload,
            responseLabel: 'Batch import response',
            responseSummary: (result: { job: RemoteQueuedBatchJob; results: QueuedBatchImportResult[] }) =>
                buildQueuedBatchImportSummary(result),
            responsePayload: (result: { job: RemoteQueuedBatchJob; results: QueuedBatchImportResult[] }) => ({
                job: result.job,
                resultsSummary: summarizeDebugTerminalPayload(result.results),
            }),
            errorLabel: 'Batch import failed',
        },
    );
};

// F2: Retry helper with exponential backoff
interface RetryOptions {
    backoffMultiplier?: number;
    maxDelay?: number;
    abortSignal?: AbortSignal;
    onLog?: (msg: string) => void;
    correlationId?: string;
    route?: string;
    source?: DebugTerminalSource;
    operation?: string;
    authRetriesRemaining?: number;
}
let globalRateLimitBackoffUntil = 0;
const retryOperation = async <T>(
    operation: () => Promise<T>,
    retries: number,
    delayMs: number = 1500,
    opts?: RetryOptions,
): Promise<T> => {
    const {
        backoffMultiplier = 2,
        maxDelay = 8000,
        abortSignal,
        onLog,
        correlationId,
        route,
        source,
        operation: operationLabel,
        authRetriesRemaining = 1,
    } = opts || {};
    try {
        const now = Date.now();
        if (now < globalRateLimitBackoffUntil) {
            const extraWait = globalRateLimitBackoffUntil - now;
            // Add a small randomized stagger to avoid thundering herd when release happens
            const releaseJitter = Math.random() * 1000;
            const totalWait = extraWait + releaseJitter;
            onLog?.(`Rate limit backoff active, stalling request for ${(totalWait / 1000).toFixed(1)}s...`);
            await delayWithAbort(totalWait, abortSignal);
        }
        return await operation();
    } catch (error: any) {
        // Never retry these deterministic errors
        const msg = error.message || '';
        // 429 and RESOURCE_EXHAUSTED represent transient rate limits/quotas that can be retried.
        const isDeterministicQuota =
            msg.includes('quota') && !msg.includes('429') && !msg.includes('RESOURCE_EXHAUSTED');
        if (
            msg.includes('PROMPT_BLOCKED') ||
            msg.includes('SAFETY_BLOCK') ||
            msg.includes('policy') ||
            isDeterministicQuota ||
            msg === 'ABORTED'
        ) {
            throw error;
        }

        if (abortSignal?.aborted) throw new Error('ABORTED');

        const isRateLimit = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
        let calculatedWaitMs = delayMs;

        if (isRateLimit) {
            const retryAfterMatch = msg.match(/retry.?after[:\s]*(\d+)/i);
            const jitter = Math.random() * 1500; // 0 to 1.5s random jitter to avoid thundering herd
            let hasParsedTime = false;
            if (retryAfterMatch) {
                calculatedWaitMs = Math.max(calculatedWaitMs, parseInt(retryAfterMatch[1]) * 1000 + jitter);
                hasParsedTime = true;
            } else {
                // Attempt to extract dynamic wait time from message (e.g. "Please retry in 27.67s" or "363.33ms")
                const retryInMatch = msg.match(/retry\s+in\s+([\d.]+)\s*(ms|s)/i);
                if (retryInMatch) {
                    const value = parseFloat(retryInMatch[1]);
                    const isMs = retryInMatch[2].toLowerCase() === 'ms';
                    const ms = isMs ? value : value * 1000;
                    calculatedWaitMs = Math.max(calculatedWaitMs, Math.ceil(ms) + 600 + jitter);
                    hasParsedTime = true;
                }
            }
            // Enforce a minimum 60-second cooldown delay for rate limit errors ONLY when no dynamic time was parsed
            if (!hasParsedTime) {
                calculatedWaitMs = Math.max(calculatedWaitMs, 60000 + jitter);
            }
            globalRateLimitBackoffUntil = Math.max(globalRateLimitBackoffUntil, Date.now() + calculatedWaitMs);
        }

        if (retries > 0) {
            // Retry transient errors only
            if (
                msg.includes('EMPTY_RESPONSE') ||
                msg.includes('500') ||
                msg.includes('503') ||
                isRateLimit ||
                msg.includes('fetch')
            ) {
                const waitMs = isRateLimit
                    ? Math.max(calculatedWaitMs, globalRateLimitBackoffUntil - Date.now())
                    : calculatedWaitMs;

                onLog?.(`Retrying in ${(waitMs / 1000).toFixed(1)}s... (${retries} left)`);
                emitServiceDebugEvent({
                    kind: 'retry',
                    label: 'Retry scheduled',
                    context: {
                        source: source || 'generation',
                        correlationId,
                        route,
                        method: 'POST',
                        phase: 'retry',
                        operation: operationLabel || 'Retry operation',
                    },
                    summary: `${msg || 'Transient failure'} -> ${(waitMs / 1000).toFixed(1)}s delay`,
                    payload: {
                        error: error instanceof Error ? error : new Error(String(error)),
                        retriesRemaining: retries,
                        waitMs,
                    },
                });
                // F1-FIX: Use abortable delay so cancel takes effect during retry wait
                await new Promise<void>((resolve, reject) => {
                    const handler = () => {
                        clearTimeout(timer);
                        reject(new Error('ABORTED'));
                    };
                    const timer = setTimeout(() => {
                        if (abortSignal) abortSignal.removeEventListener('abort', handler);
                        resolve();
                    }, waitMs);
                    if (abortSignal) {
                        if (abortSignal.aborted) {
                            clearTimeout(timer);
                            reject(new Error('ABORTED'));
                            return;
                        }
                        abortSignal.addEventListener('abort', handler, { once: true });
                    }
                });
                // Relax max delay to 60s for 429/RESOURCE_EXHAUSTED quota limits
                const effectiveMaxDelay = isRateLimit ? Math.max(maxDelay, 60000) : maxDelay;
                const nextDelay = Math.min(waitMs * backoffMultiplier, effectiveMaxDelay);
                return retryOperation(operation, retries - 1, nextDelay, opts);
            }
        }
        throw error;
    }
};

export const generateImageWithGemini = async (
    options: GenerateOptions,
    batchSize: number = 1,
    onImageReceived?:
        | ((
              url: string,
              slotIndex: number,
          ) => Promise<ImageReceivedResult | undefined> | ImageReceivedResult | undefined)
        | undefined,
    onLog?: (msg: string) => void,
    abortSignal?: AbortSignal,
    onProgress?: (completed: number, total: number) => void, // F4: Batch progress
    onResult?: (result: GenerationResult) => void,
    onLiveProgressEvent?: (event: GenerationLiveProgressEvent) => void,
    onSlotStart?: (slotIndex: number) => void,
): Promise<GenerationResult[]> => {
    const testOverride = getBrowserOnlyTestGeminiServiceOverrides()?.generateImageWithGemini;
    if (testOverride) {
        return await testOverride(options, {
            batchSize,
            abortSignal,
            onProgress,
            onResult,
            onImageReceived,
            onLog: (msg: string) => onLog?.(msg),
            onLiveProgressEvent,
            onSlotStart,
        });
    }

    if (batchSize === 1 && shouldUseLiveProgressStream(options, batchSize)) {
        const singleResult = await executeInteractiveStreamSlot(
            options,
            0,
            onImageReceived,
            onLog,
            abortSignal,
            onLiveProgressEvent,
        );

        onProgress?.(1, 1);
        onResult?.(singleResult);
        return [singleResult];
    }

    if (batchSize > 1 && shouldUseLiveProgressFanOut(options, batchSize)) {
        const STREAM_FAN_OUT_CONCURRENCY = 2;
        const STREAM_FAN_OUT_STAGGER_MS = 150;
        const streamBatchSessionId = options.liveProgressBatchSessionId || crypto.randomUUID();
        const streamOptions: GenerateOptions = {
            ...options,
            executionMode: 'single-turn',
        };
        const results = new Array<GenerationResult>(batchSize);
        let completedCount = 0;
        let nextSlotIndex = 0;

        const finalizeFanOutResult = (result: GenerationResult): GenerationResult => {
            completedCount += 1;
            onProgress?.(completedCount, batchSize);
            onResult?.(result);
            return result;
        };

        const runNextSlot = async (): Promise<void> => {
            const slotIndex = nextSlotIndex;
            nextSlotIndex += 1;

            if (slotIndex >= batchSize) {
                return;
            }

            try {
                await delayWithAbort(slotIndex * STREAM_FAN_OUT_STAGGER_MS, abortSignal);
            } catch (error) {
                results[slotIndex] = finalizeFanOutResult({
                    slotIndex,
                    status: 'failed',
                    error:
                        error instanceof Error && error.message === 'ABORTED' ? 'Generation cancelled' : String(error),
                });
                await runNextSlot();
                return;
            }

            if (abortSignal?.aborted) {
                results[slotIndex] = finalizeFanOutResult({
                    slotIndex,
                    status: 'failed',
                    error: 'Generation cancelled',
                });
                await runNextSlot();
                return;
            }

            onSlotStart?.(slotIndex);
            const slotResult = await executeInteractiveStreamSlot(
                streamOptions,
                slotIndex,
                onImageReceived,
                onLog,
                abortSignal,
                onLiveProgressEvent,
                {
                    slotIndex,
                    batchSessionId: streamBatchSessionId,
                },
            );
            results[slotIndex] = finalizeFanOutResult(slotResult);
            await runNextSlot();
        };

        await Promise.all(
            Array.from({ length: Math.min(STREAM_FAN_OUT_CONCURRENCY, batchSize) }, async () => {
                await runNextSlot();
            }),
        );

        return results;
    }

    // SEQUENTIAL EXECUTION
    const STAGGER_DELAY_MS = 1000;
    let completedCount = 0;
    const isUnitTest = typeof process !== 'undefined' && process.env.NODE_ENV === 'test';

    const finalizeBatchResult = (result: GenerationResult): GenerationResult => {
        completedCount++;
        onProgress?.(completedCount, batchSize);
        onResult?.(result);
        return result;
    };

    const results: GenerationResult[] = [];

    for (let index = 0; index < batchSize; index++) {
        // Stagger delay
        if (index > 0 && !isUnitTest) {
            try {
                await delayWithAbort(STAGGER_DELAY_MS, abortSignal);
            } catch (error) {
                results.push(
                    finalizeBatchResult({
                        slotIndex: index,
                        status: 'failed',
                        error:
                            error instanceof Error && error.message === 'ABORTED'
                                ? 'Generation cancelled'
                                : String(error),
                    }),
                );
                continue;
            }
        }

        // F1: Check abort before starting each image
        if (abortSignal?.aborted) {
            results.push(
                finalizeBatchResult({
                    slotIndex: index,
                    status: 'failed',
                    error: 'Generation cancelled',
                }),
            );
            continue;
        }

        onSlotStart?.(index);
        const initialResult = await executeBlockingImageAttemptWithTransientRetry(
            options,
            index,
            onImageReceived,
            onLog,
            abortSignal,
        );

        if (initialResult.status === 'success' || initialResult.error === 'Generation cancelled') {
            results.push(finalizeBatchResult(initialResult));
            continue;
        }

        if (shouldAttemptImageAbsenceRecovery(initialResult)) {
            onLog?.(`Image #${index + 1}: No final image returned. Scheduling one recovery attempt.`);
            const recoveredResult = await executeBlockingImageAttempt(
                options,
                index,
                onImageReceived,
                onLog,
                abortSignal,
            );
            const finalizedResult =
                recoveredResult.status === 'success'
                    ? recoveredResult
                    : mergeRecoveredFailureResult(initialResult, recoveredResult);

            if (finalizedResult.status === 'failed') {
                onLog?.(`Image #${index + 1} Failed: ${finalizedResult.error}`);
            }

            results.push(finalizeBatchResult(finalizedResult));
            continue;
        }

        onLog?.(`Image #${index + 1} Failed: ${initialResult.error}`);
        results.push(finalizeBatchResult(initialResult));
    }

    return results;
};

export const exportWorkspaceResults = async (payload: {
    targetDir?: string;
    items: Array<{
        imageUrl: string;
        baseFilename?: string;
        metadata: any;
    }>;
}): Promise<{
    success: boolean;
    outputDir: string;
    exportedCount: number;
    skippedCount: number;
    errors: string[];
}> => {
    return await fetchJson(
        '/api/export-results',
        {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify(payload),
        },
        {
            source: 'workspace',
            requestLabel: 'Export workspace results',
            operation: 'Export workspace results',
        },
    );
};

export const browseExportFolder = async (): Promise<{ cancelled: boolean; path?: string }> => {
    try {
        const response = await fetch('/api/browse-folder', {
            method: 'POST',
            headers: jsonHeaders,
        });
        if (!response.ok) {
            return { cancelled: true };
        }
        return await response.json().catch(() => ({ cancelled: true }));
    } catch {
        return { cancelled: true };
    }
};

export interface ClearWorkspaceOutputResponse {
    success: boolean;
    deletedCount: number;
    errors: string[];
}

export const clearWorkspaceOutputFiles = async (): Promise<ClearWorkspaceOutputResponse> => {
    try {
        const response = await fetch('/api/clear-output', {
            method: 'POST',
            headers: jsonHeaders,
        });
        if (!response.ok) {
            return { success: false, deletedCount: 0, errors: ['Failed to clear output files'] };
        }
        return await response.json().catch(() => ({ success: false, deletedCount: 0, errors: ['Invalid response'] }));
    } catch (err: any) {
        return { success: false, deletedCount: 0, errors: [err?.message || 'Network error'] };
    }
};

export const uploadReferenceVideo = async (
    file: File,
    options?: { signal?: AbortSignal },
): Promise<VideoUploadApiResponse> => {
    const headers: Record<string, string> = {
        'Content-Type': 'application/octet-stream',
        'X-Video-Filename': encodeURIComponent(file.name),
    };
    if (file.type) {
        headers['X-Video-Mime-Type'] = file.type;
    }

    const response = await fetch('/api/videos/upload', {
        method: 'POST',
        headers,
        body: file,
        signal: options?.signal,
    });

    if (!response.ok) {
        let errorMessage = 'Failed to upload video';
        try {
            const errorData = await response.json();
            if (errorData?.error) {
                errorMessage = errorData.error;
            }
        } catch {
            // Ignore json parse error
        }
        throw new Error(errorMessage);
    }

    return (await response.json()) as VideoUploadApiResponse;
};

export interface Nb3SegmentRequestBody {
    imageDataUrl: string;
    point?: { x: number; y: number } | null;
    query?: string | null;
    optimizationMode?: OptimizationMode;
}

export interface Nb3SegmentResponseObject {
    label: string;
    box2d: [number, number, number, number];
    polygon: Array<[number, number]>;
}

export interface Nb3SegmentResponse {
    objects: Nb3SegmentResponseObject[];
    model?: string;
}

export const segmentEditorObjects = async (
    body: Nb3SegmentRequestBody,
    signal?: AbortSignal,
): Promise<Nb3SegmentResponse> => {
    return await fetchJson<Nb3SegmentResponse>(
        '/api/images/segment',
        {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify(body),
            signal,
        },
        {
            source: 'generation',
            operation: 'NB3 object segmentation',
            requestLabel: 'Segment editor objects',
        },
    );
};

export interface Nb3PerceptionRequestBody {
    imageDataUrl: string;
    mode: 'depth' | 'normals';
}

export interface Nb3PerceptionResponse {
    imageUrl: string;
    mimeType: string;
    mode: 'depth' | 'normals';
    interactionId?: string;
}

export const generateNb3PerceptionMap = async (
    body: Nb3PerceptionRequestBody,
    signal?: AbortSignal,
): Promise<Nb3PerceptionResponse> => {
    return await fetchJson<Nb3PerceptionResponse>(
        '/api/images/nb3-perception',
        {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify(body),
            signal,
        },
        {
            source: 'generation',
            operation: 'NB3 dense perception',
            requestLabel: `Generate NB3 ${body.mode} map`,
        },
    );
};
