import {
    BranchContinuationSourceByOriginId,
    BranchNameOverrides,
    BranchConversationRecord,
    GeneratedImage,
    ImageModel,
    QueuedBatchJob,
    QueuedBatchJobImportIssue,
    ResultPart,
    StageAsset,
    WorkspaceBranchState,
    WorkspaceComposerState,
    WorkspaceConversationState,
    WorkspacePersistenceSnapshot,
    WorkspaceSessionState,
    WorkspaceViewState,
} from '../types';
import {
    EMPTY_WORKSPACE_CONVERSATION_STATE,
    getNormalizedConversationTurnIds,
    resolveConversationSelectionState,
} from './conversationState';
import {
    DEBUG_TERMINAL_REQUEST_ID_HEADER,
    createDebugTerminalCorrelationId,
    emitDebugTerminalEvent,
} from './debugTerminalEvents';
import { normalizeGenerationFailureInfo, resolveDisplayGenerationFailureInfo } from './generationFailure';
import { buildSavedImageLoadUrl } from './imageSaveUtils';
import { sanitizeSessionHintsForStorage } from './inlineImageDisplay';
import { buildLineagePresentation } from './lineage';
import {
    normalizeImageSizeValue,
    normalizeSavedImageModel as normalizeCapabilityImageModel,
} from './modelCapabilities';
import { normalizeImageStyle } from './styleRegistry';
import { formatLocalTimestamp } from './savedImageFilename';
import { DEFAULT_TEMPERATURE, normalizeTemperature } from './temperature';
import {
    clearAllWorkspaceBlobs,
    computeWorkspaceBlobKey,
    getWorkspaceMemoryBlobSync,
    hydrateWorkspaceSnapshotBlobs,
    INLINE_HISTORY_OFFLOAD_THRESHOLD_BYTES,
    isIndexedDbAvailable,
    putWorkspaceBlobs,
} from './workspaceBlobStore';

export const WORKSPACE_SNAPSHOT_STORAGE_KEY = 'nbu_workspaceSnapshot';
export const SHARED_WORKSPACE_SNAPSHOT_ENDPOINT = '/api/workspace-snapshot';
const LEGACY_BRANCH_NAME_OVERRIDES_STORAGE_KEY = 'nbu_branchNameOverrides';
const WORKSPACE_SNAPSHOT_EXPORT_FORMAT = 'nbu-workspace-snapshot';
const WORKSPACE_SNAPSHOT_EXPORT_VERSION = 1;
const INLINE_ASSET_URL_PREFIX = 'data:';
const LOAD_IMAGE_ENDPOINT = '/api/load-image';
const LOCAL_WORKSPACE_SNAPSHOT_ROUTE = 'local-storage';

const buildWorkspaceSnapshotDebugPayload = (snapshot: WorkspacePersistenceSnapshot) => ({
    historyCount: snapshot.history.length,
    stagedAssetCount: snapshot.stagedAssets.length,
    workflowLogCount: snapshot.workflowLogs.length,
    queuedJobCount: snapshot.queuedJobs.length,
    generatedImageCount: snapshot.viewState.generatedImageUrls.length,
    selectedHistoryId: snapshot.viewState.selectedHistoryId,
    promptLength: snapshot.composerState.prompt.trim().length,
    hasActiveResult: Boolean(snapshot.workspaceSession.activeResult),
    conversationId: snapshot.workspaceSession.conversationId || null,
});

const buildWorkspaceSnapshotDebugSummary = (snapshot: WorkspacePersistenceSnapshot): string => {
    const payload = buildWorkspaceSnapshotDebugPayload(snapshot);
    return `${payload.historyCount} history | ${payload.stagedAssetCount} staged | ${payload.queuedJobCount} queued | ${payload.generatedImageCount} generated`;
};

const emitWorkspaceSnapshotDebugEvent = ({
    kind,
    label,
    summary,
    payload,
    route,
    endpoint,
    method,
    correlationId,
    status,
    phase,
}: {
    kind: 'request' | 'response' | 'error' | 'retry' | 'log';
    label: string;
    summary?: string;
    payload?: unknown;
    route: string;
    endpoint: string;
    method: 'GET' | 'POST' | 'SET';
    correlationId: string;
    status?: number;
    phase?: string;
}) => {
    emitDebugTerminalEvent({
        kind,
        label,
        summary,
        payload,
        source: 'workspace',
        route,
        endpoint,
        method,
        operation: 'Workspace snapshot',
        correlationId,
        status,
        phase,
    });
};

const withWorkspaceDebugHeaders = (headers: Record<string, string>, correlationId: string): Record<string, string> => ({
    ...headers,
    [DEBUG_TERMINAL_REQUEST_ID_HEADER]: correlationId,
});

export const EMPTY_WORKSPACE_SESSION: WorkspaceSessionState = {
    activeResult: null,
    continuityGrounding: null,
    continuitySessionHints: null,
    provenanceMode: null,
    provenanceSourceHistoryId: null,
    conversationId: null,
    conversationBranchOriginId: null,
    conversationActiveSourceHistoryId: null,
    conversationTurnIds: [],
    source: null,
    sourceHistoryId: null,
    sourceLineageAction: null,
    updatedAt: null,
};

export const EMPTY_WORKSPACE_BRANCH_STATE: WorkspaceBranchState = {
    nameOverrides: {},
    continuationSourceByBranchOriginId: {},
};

export const EMPTY_WORKSPACE_VIEW_STATE: WorkspaceViewState = {
    generatedImageUrls: [],
    selectedImageIndex: 0,
    selectedHistoryId: null,
};

export const EMPTY_WORKSPACE_COMPOSER_STATE: WorkspaceComposerState = {
    prompt: '',
    aspectRatio: '1:1',
    imageSize: '2K',
    imageStyle: 'None',
    imageModel: 'gemini-nano-banana-3',
    batchSize: 1,
    outputFormat: 'images-only',
    temperature: DEFAULT_TEMPERATURE,
    thinkingLevel: 'medium',
    includeThoughts: true,
    googleSearch: false,
    imageSearch: false,
    stickySendIntent: 'independent',
    generationMode: 'Text to Image',
    executionMode: 'single-turn',
    roundCount: 1,
};

export const EMPTY_WORKSPACE_SNAPSHOT: WorkspacePersistenceSnapshot = {
    history: [],
    stagedAssets: [],
    workflowLogs: [],
    queuedJobs: [],
    workspaceSession: EMPTY_WORKSPACE_SESSION,
    branchState: EMPTY_WORKSPACE_BRANCH_STATE,
    conversationState: EMPTY_WORKSPACE_CONVERSATION_STATE,
    viewState: EMPTY_WORKSPACE_VIEW_STATE,
    composerState: EMPTY_WORKSPACE_COMPOSER_STATE,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isInlineAssetUrl = (value: string): boolean => value.startsWith(INLINE_ASSET_URL_PREFIX);
const isNonEmptyAssetUrl = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

const normalizeFiniteNumber = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const normalizeOptionalString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const normalizeNullableString = (value: unknown): string | null | undefined =>
    value === null ? null : typeof value === 'string' ? value : undefined;
const normalizeStringArrayOrNull = (value: unknown): string[] | null =>
    Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : null;
const ASPECT_RATIO_VALUES = new Set<GeneratedImage['aspectRatio']>([
    '1:1',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '2:3',
    '3:2',
    '21:9',
    '4:5',
    '5:4',
    '1:4',
    '4:1',
    '1:8',
    '8:1',
]);
const IMAGE_SIZE_VALUES = new Set<GeneratedImage['size']>(['512', '1K', '2K', '4K', '8K']);
const IMAGE_MODEL_VALUES = new Set<GeneratedImage['model']>([
    'gemini-nano-banana-3',
    'gemini-nano-banana-2.1',
    'gemini-3.1-flash-image',
    'gemini-3.1-flash-lite-image',
    'gemini-3-pro-image',
    'gemini-2.5-flash-image',
]);
const OUTPUT_FORMAT_VALUES = new Set<WorkspaceComposerState['outputFormat']>(['images-only', 'images-and-text']);
const THINKING_LEVEL_VALUES = new Set<WorkspaceComposerState['thinkingLevel']>([
    'disabled',
    'minimal',
    'medium',
    'high',
]);
const QUEUED_BATCH_JOB_STATE_VALUES = new Set<QueuedBatchJob['state']>([
    'JOB_STATE_PENDING',
    'JOB_STATE_RUNNING',
    'JOB_STATE_SUCCEEDED',
    'JOB_STATE_FAILED',
    'JOB_STATE_CANCELLED',
    'JOB_STATE_EXPIRED',
]);
const EXECUTION_MODE_VALUES = new Set<NonNullable<GeneratedImage['executionMode']>>([
    'single-turn',
    'interactive-batch-variants',
    'chat-continuation',
    'queued-batch-job',
]);
const STAGE_ASSET_ROLE_VALUES = new Set<StageAsset['role']>(['object', 'character', 'style', 'stage-source']);
const STAGE_ASSET_ORIGIN_VALUES = new Set<StageAsset['origin']>(['upload', 'sketch', 'generated', 'history', 'editor']);
const LINEAGE_ACTION_VALUES = new Set<NonNullable<GeneratedImage['lineageAction']>>([
    'root',
    'continue',
    'branch',
    'editor-follow-up',
    'reopen',
]);
const GENERATED_IMAGE_STATUS_VALUES = new Set<NonNullable<GeneratedImage['status']>>(['success', 'failed']);
const FAILURE_EXTRACTION_ISSUE_VALUES = new Set<NonNullable<QueuedBatchJobImportIssue['extractionIssue']>>([
    'missing-candidates',
    'missing-parts',
    'no-image-data',
]);
const isImageResultPart = (part: ResultPart): part is Extract<ResultPart, { imageUrl: string }> =>
    part.kind === 'thought-image' || part.kind === 'output-image';

const isAspectRatio = (value: unknown): value is GeneratedImage['aspectRatio'] =>
    typeof value === 'string' && ASPECT_RATIO_VALUES.has(value as GeneratedImage['aspectRatio']);
const isImageSize = (value: unknown): value is GeneratedImage['size'] =>
    typeof value === 'string' && IMAGE_SIZE_VALUES.has(value as GeneratedImage['size']);
const isImageModel = (value: unknown): value is GeneratedImage['model'] =>
    typeof value === 'string' && IMAGE_MODEL_VALUES.has(value as GeneratedImage['model']);

// 將已存檔或快照中讀取的舊模型名稱轉移正規化為有效的正式模型名稱
const normalizeSavedImageModel = (value: unknown): ImageModel =>
    normalizeCapabilityImageModel(value, EMPTY_WORKSPACE_COMPOSER_STATE.imageModel);

const normalizeSavedImageSize = (value: unknown): GeneratedImage['size'] =>
    normalizeImageSizeValue(value, EMPTY_WORKSPACE_COMPOSER_STATE.imageSize);

const isSafeHttpUrl = (value: unknown): value is string =>
    typeof value === 'string' && /^https?:\/\//i.test(value.trim());

const isSafeImageOrHttpUrl = (value: unknown): value is string =>
    typeof value === 'string' && /^(https?:\/\/|data:image\/)/i.test(value.trim());

const sanitizeGroundingMetadata = (value: unknown): GeneratedImage['grounding'] | undefined => {
    if (!isRecord(value) || typeof value.enabled !== 'boolean') {
        return undefined;
    }

    const sanitizedSources = Array.isArray(value.sources)
        ? value.sources
              .filter((source): source is Record<string, unknown> => isRecord(source) && isSafeHttpUrl(source.url))
              .map((source) => ({
                  ...source,
                  title: typeof source.title === 'string' ? source.title : String(source.url).trim(),
                  url: String(source.url).trim(),
                  ...(source.imageUrl !== undefined
                      ? {
                            imageUrl: isSafeImageOrHttpUrl(source.imageUrl)
                                ? String(source.imageUrl).trim()
                                : undefined,
                        }
                      : {}),
                  ...(source.sourceUrl !== undefined
                      ? {
                            sourceUrl: isSafeHttpUrl(source.sourceUrl) ? String(source.sourceUrl).trim() : undefined,
                        }
                      : {}),
              }))
        : undefined;

    return {
        ...(value as unknown as NonNullable<GeneratedImage['grounding']>),
        ...(sanitizedSources !== undefined
            ? { sources: sanitizedSources as NonNullable<GeneratedImage['grounding']>['sources'] }
            : {}),
    };
};

const isOutputFormat = (value: unknown): value is WorkspaceComposerState['outputFormat'] =>
    typeof value === 'string' && OUTPUT_FORMAT_VALUES.has(value as WorkspaceComposerState['outputFormat']);
const isThinkingLevel = (value: unknown): value is WorkspaceComposerState['thinkingLevel'] =>
    typeof value === 'string' && THINKING_LEVEL_VALUES.has(value as WorkspaceComposerState['thinkingLevel']);
const isQueuedBatchJobState = (value: unknown): value is QueuedBatchJob['state'] =>
    typeof value === 'string' && QUEUED_BATCH_JOB_STATE_VALUES.has(value as QueuedBatchJob['state']);
const isExecutionMode = (value: unknown): value is NonNullable<GeneratedImage['executionMode']> =>
    typeof value === 'string' && EXECUTION_MODE_VALUES.has(value as NonNullable<GeneratedImage['executionMode']>);
const isStageAssetRole = (value: unknown): value is StageAsset['role'] =>
    typeof value === 'string' && STAGE_ASSET_ROLE_VALUES.has(value as StageAsset['role']);
const isStageAssetOrigin = (value: unknown): value is StageAsset['origin'] =>
    typeof value === 'string' && STAGE_ASSET_ORIGIN_VALUES.has(value as StageAsset['origin']);
const isLineageAction = (value: unknown): value is NonNullable<GeneratedImage['lineageAction']> =>
    typeof value === 'string' && LINEAGE_ACTION_VALUES.has(value as NonNullable<GeneratedImage['lineageAction']>);
const isGeneratedImageStatus = (value: unknown): value is NonNullable<GeneratedImage['status']> =>
    typeof value === 'string' && GENERATED_IMAGE_STATUS_VALUES.has(value as NonNullable<GeneratedImage['status']>);
const isFailureExtractionIssue = (value: unknown): value is NonNullable<QueuedBatchJobImportIssue['extractionIssue']> =>
    typeof value === 'string' &&
    FAILURE_EXTRACTION_ISSUE_VALUES.has(value as NonNullable<QueuedBatchJobImportIssue['extractionIssue']>);

const buildLoadImageUrl = (savedFilename: string): string =>
    `${LOAD_IMAGE_ENDPOINT}?filename=${encodeURIComponent(savedFilename)}`;

const sanitizeResultParts = (value: unknown): ResultPart[] | undefined => {
    if (!Array.isArray(value)) {
        return undefined;
    }

    return value.flatMap((part): ResultPart[] => {
        if (!isRecord(part) || typeof part.sequence !== 'number' || typeof part.kind !== 'string') {
            return [];
        }

        if ((part.kind === 'thought-text' || part.kind === 'output-text') && typeof part.text === 'string') {
            return [
                {
                    sequence: part.sequence,
                    kind: part.kind,
                    text: part.text,
                } satisfies ResultPart,
            ];
        }

        if (
            (part.kind === 'thought-image' || part.kind === 'output-image') &&
            typeof part.imageUrl === 'string' &&
            typeof part.mimeType === 'string'
        ) {
            const blobKey = normalizeOptionalString(part.blobKey);
            return [
                {
                    sequence: part.sequence,
                    kind: part.kind,
                    imageUrl: part.imageUrl,
                    mimeType: part.mimeType,
                    savedFilename: typeof part.savedFilename === 'string' ? part.savedFilename : undefined,
                    ...(blobKey !== undefined ? { blobKey } : {}),
                } satisfies ResultPart,
            ];
        }

        return [];
    });
};

const buildPersistableResultPart = (part: ResultPart): ResultPart => {
    if (!isImageResultPart(part)) {
        return part;
    }

    if (part.savedFilename) {
        return {
            ...part,
            imageUrl: buildLoadImageUrl(part.savedFilename),
        };
    }

    if (isInlineAssetUrl(part.imageUrl)) {
        return {
            ...part,
            imageUrl: '',
        };
    }

    return part;
};

const buildRuntimeResultPart = (part: ResultPart): ResultPart => {
    if (!isImageResultPart(part)) {
        return part;
    }

    if (part.savedFilename) {
        return {
            ...part,
            imageUrl: buildLoadImageUrl(part.savedFilename),
        };
    }

    if (!part.imageUrl && part.blobKey) {
        const cachedDataUrl = getWorkspaceMemoryBlobSync(part.blobKey);
        if (cachedDataUrl) {
            return {
                ...part,
                imageUrl: cachedDataUrl,
            };
        }
        return part;
    }

    if (isInlineAssetUrl(part.imageUrl)) {
        return {
            ...part,
            imageUrl: '',
        };
    }

    return part;
};

const getHistoryThumbnailLoadUrl = (item: GeneratedImage): string | null =>
    typeof item.thumbnailSavedFilename === 'string' && item.thumbnailSavedFilename.trim().length > 0
        ? buildLoadImageUrl(item.thumbnailSavedFilename)
        : null;

const hasPersistableInlineThumbnail = (item: GeneratedImage): boolean =>
    item.thumbnailInline === true && isInlineAssetUrl(item.url);

const isLegacyFullResolutionHistoryUrl = (item: GeneratedImage): boolean =>
    Boolean(
        item.savedFilename && !getHistoryThumbnailLoadUrl(item) && item.url === buildLoadImageUrl(item.savedFilename),
    );

const shouldStripInlineGeneratedStageAssetForPersistence = (asset: StageAsset): boolean =>
    isInlineAssetUrl(asset.url) &&
    !asset.savedFilename &&
    (asset.origin === 'generated' || asset.origin === 'history' || asset.origin === 'editor');

const buildPersistableHistoryItem = (item: GeneratedImage): GeneratedImage => {
    const thumbnailLoadUrl = getHistoryThumbnailLoadUrl(item);

    if (thumbnailLoadUrl) {
        const { blobKey: _blobKey, ...restItem } = item;
        return {
            ...restItem,
            url: thumbnailLoadUrl,
            resultParts: item.resultParts?.map(buildPersistableResultPart),
        };
    }

    if (hasPersistableInlineThumbnail(item)) {
        return {
            ...item,
            resultParts: item.resultParts?.map(buildPersistableResultPart),
        };
    }

    if (isLegacyFullResolutionHistoryUrl(item) || isInlineAssetUrl(item.url)) {
        const { blobKey: _blobKey, ...restItem } = item;
        return {
            ...restItem,
            url: '',
            resultParts: item.resultParts?.map(buildPersistableResultPart),
        };
    }

    return {
        ...item,
        resultParts: item.resultParts?.map(buildPersistableResultPart),
    };
};

const buildPersistableStageAsset = (asset: StageAsset): StageAsset => {
    if (asset.savedFilename && isInlineAssetUrl(asset.url)) {
        const { blobKey: _blobKey, ...restAsset } = asset;
        return {
            ...restAsset,
            url: buildLoadImageUrl(asset.savedFilename),
        };
    }

    if (shouldStripInlineGeneratedStageAssetForPersistence(asset)) {
        const { blobKey: _blobKey, ...restAsset } = asset;
        return {
            ...restAsset,
            url: '',
        };
    }

    return asset;
};

const collectRuntimeInlineHistoryIds = (
    history: GeneratedImage[],
    snapshot: Pick<WorkspacePersistenceSnapshot, 'viewState' | 'workspaceSession' | 'conversationState'>,
): Set<string> => {
    const historyById = new Map(history.map((item) => [item.id, item]));
    const preservedHistoryIds = new Set<string>();
    const pushHistoryId = (historyId?: string | null) => {
        if (historyId) {
            preservedHistoryIds.add(historyId);
        }
    };

    pushHistoryId(snapshot.viewState.selectedHistoryId);
    pushHistoryId(snapshot.workspaceSession.activeResult?.historyId);
    pushHistoryId(snapshot.workspaceSession.sourceHistoryId);
    snapshot.workspaceSession.conversationTurnIds.forEach(pushHistoryId);

    Object.values(snapshot.conversationState.byBranchOriginId).forEach((record) => {
        pushHistoryId(record.activeSourceHistoryId);
        record.turnIds.forEach(pushHistoryId);
    });

    let changed = true;
    while (changed) {
        changed = false;

        preservedHistoryIds.forEach((historyId) => {
            const item = historyById.get(historyId);
            if (!item) {
                return;
            }

            [item.conversationSourceHistoryId, item.parentHistoryId, item.rootHistoryId, item.sourceHistoryId].forEach(
                (relatedHistoryId) => {
                    if (relatedHistoryId && !preservedHistoryIds.has(relatedHistoryId)) {
                        preservedHistoryIds.add(relatedHistoryId);
                        changed = true;
                    }
                },
            );
        });
    }

    return preservedHistoryIds;
};

const buildRuntimeHistoryItem = (item: GeneratedImage, preservedInlineHistoryIds: Set<string>): GeneratedImage => {
    const thumbnailLoadUrl = getHistoryThumbnailLoadUrl(item);

    if (thumbnailLoadUrl) {
        return {
            ...item,
            url: thumbnailLoadUrl,
            resultParts: item.resultParts?.map(buildRuntimeResultPart),
        };
    }

    if (!item.url && item.blobKey) {
        const cachedDataUrl = getWorkspaceMemoryBlobSync(item.blobKey);
        return {
            ...item,
            url: cachedDataUrl || '',
            resultParts: item.resultParts?.map(buildRuntimeResultPart),
        };
    }

    if (hasPersistableInlineThumbnail(item)) {
        return {
            ...item,
            resultParts: item.resultParts?.map(buildRuntimeResultPart),
        };
    }

    if (
        isLegacyFullResolutionHistoryUrl(item) ||
        (!item.savedFilename && isInlineAssetUrl(item.url) && !preservedInlineHistoryIds.has(item.id)) ||
        (item.savedFilename && isInlineAssetUrl(item.url) && !preservedInlineHistoryIds.has(item.id))
    ) {
        return {
            ...item,
            url: '',
            resultParts: item.resultParts?.map(buildRuntimeResultPart),
        };
    }

    return {
        ...item,
        resultParts: item.resultParts?.map(buildRuntimeResultPart),
    };
};

const shouldPreserveRuntimeStageAsset = (asset: StageAsset, preservedInlineHistoryIds: Set<string>): boolean =>
    asset.role === 'stage-source' &&
    Boolean(asset.sourceHistoryId && preservedInlineHistoryIds.has(asset.sourceHistoryId));

const buildRuntimeStageAsset = (asset: StageAsset, preservedInlineHistoryIds: Set<string>): StageAsset => {
    if (asset.savedFilename && isInlineAssetUrl(asset.url)) {
        return {
            ...asset,
            url: buildLoadImageUrl(asset.savedFilename),
        };
    }

    if (!asset.url && asset.blobKey) {
        const cachedDataUrl = getWorkspaceMemoryBlobSync(asset.blobKey);
        if (cachedDataUrl) {
            return {
                ...asset,
                url: cachedDataUrl,
            };
        }
        return asset;
    }

    if (
        shouldStripInlineGeneratedStageAssetForPersistence(asset) &&
        !shouldPreserveRuntimeStageAsset(asset, preservedInlineHistoryIds)
    ) {
        return {
            ...asset,
            url: '',
        };
    }

    return asset;
};

const buildRuntimeWorkspaceSnapshot = (snapshot: unknown): WorkspacePersistenceSnapshot => {
    const normalized = sanitizeWorkspaceSnapshot(snapshot);
    const preservedInlineHistoryIds = collectRuntimeInlineHistoryIds(normalized.history, normalized);
    const historyWithRuntimeAssets = normalized.history.map((item) =>
        buildRuntimeHistoryItem(item, preservedInlineHistoryIds),
    );
    const filteredHistoryWithRuntimeAssets = historyWithRuntimeAssets.filter(
        (item) =>
            item.status === 'failed' ||
            isNonEmptyAssetUrl(item.url) ||
            Boolean(item.blobKey) ||
            Boolean(item.savedFilename) ||
            Boolean(item.thumbnailSavedFilename) ||
            item.thumbnailInline === true ||
            item.prompt.trim().length > 0 ||
            Boolean(item.text?.trim()) ||
            Boolean(item.thoughts?.trim()) ||
            Boolean(item.resultParts?.length),
    );
    const selectedHistoryItem =
        filteredHistoryWithRuntimeAssets.find((item) => item.id === normalized.viewState.selectedHistoryId) || null;
    const stagedAssetsWithRuntimeAssets = normalized.stagedAssets.map((asset) =>
        buildRuntimeStageAsset(asset, preservedInlineHistoryIds),
    );
    const currentStageAsset = stagedAssetsWithRuntimeAssets.find((asset) => asset.role === 'stage-source') || null;
    const filteredGeneratedImageUrls = normalized.viewState.generatedImageUrls.filter((url) => !isInlineAssetUrl(url));
    const restoredStageUrl =
        currentStageAsset?.url ||
        filteredGeneratedImageUrls[0] ||
        (selectedHistoryItem?.savedFilename ? buildLoadImageUrl(selectedHistoryItem.savedFilename) : null) ||
        selectedHistoryItem?.url ||
        null;

    return sanitizeWorkspaceSnapshot({
        ...normalized,
        history: filteredHistoryWithRuntimeAssets,
        stagedAssets: stagedAssetsWithRuntimeAssets,
        viewState: {
            ...normalized.viewState,
            generatedImageUrls: restoredStageUrl ? [restoredStageUrl] : filteredGeneratedImageUrls,
            selectedImageIndex: 0,
            selectedHistoryId: selectedHistoryItem?.id || null,
        },
    });
};

const isStorageQuotaError = (error: unknown): boolean => {
    if (typeof error !== 'object' || error === null) {
        return false;
    }

    const storageError = error as { name?: string; code?: number; message?: string };
    return (
        storageError.name === 'QuotaExceededError' ||
        storageError.code === 22 ||
        storageError.code === 1014 ||
        storageError.message?.toLowerCase().includes('quota') === true
    );
};

const buildPersistableWorkspaceSnapshot = (
    snapshot: WorkspacePersistenceSnapshot,
    options?: { aggressive?: boolean },
): WorkspacePersistenceSnapshot => {
    const normalized = sanitizeWorkspaceSnapshot(snapshot);
    const historyWithLinkedAssets = normalized.history.map(buildPersistableHistoryItem);
    const selectedHistoryItem =
        historyWithLinkedAssets.find((item) => item.id === normalized.viewState.selectedHistoryId) || null;
    const stagedAssetsWithLinkedAssets = normalized.stagedAssets.map(buildPersistableStageAsset);
    const currentStageAsset = stagedAssetsWithLinkedAssets.find((asset) => asset.role === 'stage-source') || null;
    const filteredGeneratedImageUrls = normalized.viewState.generatedImageUrls.filter((url) => !isInlineAssetUrl(url));
    const restoredStageUrl =
        filteredGeneratedImageUrls[0] ||
        currentStageAsset?.url ||
        (selectedHistoryItem?.savedFilename ? buildLoadImageUrl(selectedHistoryItem.savedFilename) : null) ||
        selectedHistoryItem?.url ||
        null;

    return sanitizeWorkspaceSnapshot({
        ...normalized,
        history: options?.aggressive
            ? historyWithLinkedAssets.map((item, index) => {
                  const isOldTurn = index > 15;
                  const prunedResultParts =
                      isOldTurn && item.resultParts
                          ? item.resultParts.map((part) =>
                                part.kind === 'thought-text' ? { ...part, text: '' } : part,
                            )
                          : item.resultParts;

                  return {
                      ...item,
                      url: isInlineAssetUrl(item.url) ? '' : item.url,
                      thoughts: isOldTurn ? '' : item.thoughts,
                      resultParts: prunedResultParts,
                  };
              })
            : historyWithLinkedAssets,
        workflowLogs: options?.aggressive ? normalized.workflowLogs.slice(-100) : normalized.workflowLogs,
        stagedAssets: options?.aggressive
            ? stagedAssetsWithLinkedAssets.map((asset) =>
                  isInlineAssetUrl(asset.url)
                      ? {
                            ...asset,
                            url: '',
                        }
                      : asset,
              )
            : stagedAssetsWithLinkedAssets,
        queuedJobs: [],
        viewState: {
            ...normalized.viewState,
            generatedImageUrls: restoredStageUrl ? [restoredStageUrl] : filteredGeneratedImageUrls,
            selectedImageIndex: (restoredStageUrl ? 1 : filteredGeneratedImageUrls.length) === 0 ? 0 : 0,
        },
    });
};

const sanitizeBranchNameOverrides = (value: unknown): BranchNameOverrides => {
    if (!isRecord(value)) {
        return {};
    }

    return Object.entries(value).reduce<BranchNameOverrides>((overrides, [key, item]) => {
        if (typeof item === 'string') {
            overrides[key] = item;
        }

        return overrides;
    }, {});
};

const sanitizeHistory = (value: unknown): GeneratedImage[] => {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((item): GeneratedImage[] => {
        if (
            !(
                isRecord(item) &&
                typeof item.id === 'string' &&
                typeof item.url === 'string' &&
                typeof item.prompt === 'string'
            )
        ) {
            return [];
        }

        const sessionHints =
            sanitizeSessionHintsForStorage(
                isRecord(item.sessionHints) ? (item.sessionHints as Record<string, unknown>) : null,
            ) || undefined;
        const promptBlockReason = sessionHints
            ? (normalizeNullableString(sessionHints.promptBlockReason) ?? null)
            : null;
        const finishReason = sessionHints ? (normalizeNullableString(sessionHints.finishReason) ?? null) : null;
        const blockedSafetyCategories = sessionHints
            ? normalizeStringArrayOrNull(sessionHints.blockedSafetyCategories)
            : null;
        const extractionIssue =
            sessionHints && isFailureExtractionIssue(sessionHints.extractionIssue)
                ? sessionHints.extractionIssue
                : null;
        const normalizedFailure = resolveDisplayGenerationFailureInfo({
            failure: normalizeGenerationFailureInfo(item.failure),
            error: typeof item.error === 'string' ? item.error : null,
            promptBlockReason,
            finishReason,
            blockedSafetyCategories,
            extractionIssue,
            returnedTextContent: sessionHints ? sessionHints.textReturned === true : false,
            returnedThoughtContent: sessionHints ? sessionHints.thoughtsReturned === true : false,
        });
        const failureContext =
            isRecord(item.failureContext) && item.failureContext.hasSiblingSafetyBlockedFailure === true
                ? { hasSiblingSafetyBlockedFailure: true }
                : undefined;
        const resultParts = sanitizeResultParts(item.resultParts);
        const savedFilename = normalizeOptionalString(item.savedFilename);
        const blobKey = normalizeOptionalString(item.blobKey);
        const thumbnailSavedFilename = normalizeOptionalString(item.thumbnailSavedFilename);
        const thumbnailInline = typeof item.thumbnailInline === 'boolean' ? item.thumbnailInline : undefined;
        const mode = normalizeOptionalString(item.mode);
        const executionMode = isExecutionMode(item.executionMode) ? item.executionMode : undefined;
        const variantGroupId = normalizeNullableString(item.variantGroupId);
        const status = isGeneratedImageStatus(item.status) ? item.status : undefined;
        const error = normalizeOptionalString(item.error);
        const text = normalizeOptionalString(item.text);
        const thoughts = normalizeOptionalString(item.thoughts);
        const metadata = isRecord(item.metadata) ? item.metadata : undefined;
        const grounding = sanitizeGroundingMetadata(item.grounding);
        const conversationId = normalizeNullableString(item.conversationId);
        const conversationBranchOriginId = normalizeNullableString(item.conversationBranchOriginId);
        const conversationSourceHistoryId = normalizeNullableString(item.conversationSourceHistoryId);
        const conversationTurnIndex =
            normalizeFiniteNumber(item.conversationTurnIndex) ??
            (item.conversationTurnIndex === null ? null : undefined);
        const parentHistoryId = normalizeNullableString(item.parentHistoryId);
        const rootHistoryId = normalizeNullableString(item.rootHistoryId);
        const sourceHistoryId = normalizeNullableString(item.sourceHistoryId);
        const lineageAction = isLineageAction(item.lineageAction) ? item.lineageAction : undefined;
        const lineageDepth = normalizeFiniteNumber(item.lineageDepth);
        const openedAt = normalizeFiniteNumber(item.openedAt) ?? (item.openedAt === null ? null : undefined);

        const sanitizedHistoryItem: GeneratedImage = {
            id: item.id,
            url: item.url,
            prompt: item.prompt,
            aspectRatio: isAspectRatio(item.aspectRatio)
                ? item.aspectRatio
                : EMPTY_WORKSPACE_COMPOSER_STATE.aspectRatio,
            size: normalizeSavedImageSize(item.size),
            style: normalizeImageStyle(item.style),
            model: normalizeSavedImageModel(item.model),
            createdAt: normalizeFiniteNumber(item.createdAt) ?? 0,
            ...(savedFilename !== undefined ? { savedFilename } : {}),
            ...(blobKey !== undefined ? { blobKey } : {}),
            ...(thumbnailSavedFilename !== undefined ? { thumbnailSavedFilename } : {}),
            ...(thumbnailInline !== undefined ? { thumbnailInline } : {}),
            ...(mode !== undefined ? { mode } : {}),
            ...(executionMode !== undefined ? { executionMode } : {}),
            ...(variantGroupId !== undefined ? { variantGroupId } : {}),
            ...(status !== undefined ? { status } : {}),
            ...(error !== undefined ? { error } : {}),
            ...(openedAt !== undefined ? { openedAt } : {}),
            ...(text !== undefined ? { text } : {}),
            ...(thoughts !== undefined ? { thoughts } : {}),
            ...(resultParts ? { resultParts } : {}),
            ...(metadata ? { metadata } : {}),
            ...(grounding ? { grounding } : {}),
            ...(sessionHints ? { sessionHints } : {}),
            ...(normalizedFailure ? { failure: normalizedFailure } : {}),
            ...(failureContext ? { failureContext } : {}),
            ...(conversationId !== undefined ? { conversationId } : {}),
            ...(conversationBranchOriginId !== undefined ? { conversationBranchOriginId } : {}),
            ...(conversationSourceHistoryId !== undefined ? { conversationSourceHistoryId } : {}),
            ...(conversationTurnIndex !== undefined ? { conversationTurnIndex } : {}),
            ...(parentHistoryId !== undefined ? { parentHistoryId } : {}),
            ...(rootHistoryId !== undefined ? { rootHistoryId } : {}),
            ...(sourceHistoryId !== undefined ? { sourceHistoryId } : {}),
            ...(lineageAction !== undefined ? { lineageAction } : {}),
            ...(lineageDepth !== undefined ? { lineageDepth } : {}),
        };

        return [sanitizedHistoryItem];
    });
};

const sanitizeStagedAssets = (value: unknown): StageAsset[] => {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((item): StageAsset[] => {
        if (
            !(
                isRecord(item) &&
                typeof item.id === 'string' &&
                typeof item.url === 'string' &&
                isStageAssetRole(item.role) &&
                isStageAssetOrigin(item.origin) &&
                typeof item.createdAt === 'number' &&
                Number.isFinite(item.createdAt)
            )
        ) {
            return [];
        }

        const savedFilename = normalizeOptionalString(item.savedFilename);
        const blobKey = normalizeOptionalString(item.blobKey);
        const aspectRatio = isAspectRatio(item.aspectRatio) ? item.aspectRatio : undefined;
        const sourceHistoryId = normalizeOptionalString(item.sourceHistoryId);
        const lineageAction = isLineageAction(item.lineageAction) ? item.lineageAction : undefined;

        return [
            {
                id: item.id,
                url: item.url,
                role: item.role,
                origin: item.origin,
                createdAt: item.createdAt,
                ...(savedFilename !== undefined ? { savedFilename } : {}),
                ...(blobKey !== undefined ? { blobKey } : {}),
                ...(item.isSketch === true ? { isSketch: true } : {}),
                ...(aspectRatio !== undefined ? { aspectRatio } : {}),
                ...(sourceHistoryId !== undefined ? { sourceHistoryId } : {}),
                ...(lineageAction !== undefined ? { lineageAction } : {}),
            },
        ];
    });
};

const sanitizeWorkflowLogs = (value: unknown): string[] => {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.filter((item): item is string => typeof item === 'string');
};

const sanitizeQueuedBatchJobImportIssues = (value: unknown): QueuedBatchJobImportIssue[] => {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((item): QueuedBatchJobImportIssue[] => {
        if (
            !(
                isRecord(item) &&
                typeof item.index === 'number' &&
                Number.isFinite(item.index) &&
                typeof item.error === 'string'
            )
        ) {
            return [];
        }

        const normalizedError = item.error.trim();
        if (!normalizedError) {
            return [];
        }

        const finishReason =
            typeof item.finishReason === 'string' && item.finishReason.trim().length > 0
                ? item.finishReason.trim()
                : null;
        const extractionIssue =
            item.extractionIssue === 'missing-candidates' ||
            item.extractionIssue === 'missing-parts' ||
            item.extractionIssue === 'no-image-data'
                ? item.extractionIssue
                : null;
        const blockedSafetyCategories = Array.isArray(item.blockedSafetyCategories)
            ? item.blockedSafetyCategories.filter(
                  (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0,
              )
            : [];

        return [
            {
                index: Math.max(0, Math.floor(item.index)),
                error: normalizedError,
                ...(finishReason ? { finishReason } : {}),
                ...(extractionIssue ? { extractionIssue } : {}),
                ...(blockedSafetyCategories.length > 0 ? { blockedSafetyCategories } : {}),
                ...(item.returnedTextContent === true ? { returnedTextContent: true } : {}),
                ...(item.returnedThoughtContent === true ? { returnedThoughtContent: true } : {}),
            },
        ];
    });
};

export const sanitizeQueuedBatchJobs = (value: unknown): QueuedBatchJob[] => {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.flatMap((item): QueuedBatchJob[] => {
        if (
            !(
                isRecord(item) &&
                typeof item.localId === 'string' &&
                typeof item.name === 'string' &&
                typeof item.displayName === 'string' &&
                typeof item.submissionGroupId === 'string' &&
                typeof item.submissionItemIndex === 'number' &&
                typeof item.submissionItemCount === 'number' &&
                isQueuedBatchJobState(item.state) &&
                typeof item.model === 'string' &&
                typeof item.prompt === 'string' &&
                typeof item.aspectRatio === 'string' &&
                typeof item.imageSize === 'string' &&
                typeof item.style === 'string' &&
                typeof item.outputFormat === 'string' &&
                typeof item.temperature === 'number' &&
                typeof item.thinkingLevel === 'string' &&
                typeof item.includeThoughts === 'boolean' &&
                typeof item.googleSearch === 'boolean' &&
                typeof item.imageSearch === 'boolean' &&
                typeof item.batchSize === 'number' &&
                typeof item.objectImageCount === 'number' &&
                typeof item.characterImageCount === 'number' &&
                typeof item.createdAt === 'number' &&
                typeof item.updatedAt === 'number'
            )
        ) {
            return [];
        }

        const normalizedBatchSize = Math.floor(item.batchSize);
        if (
            !Number.isFinite(item.submissionItemIndex) ||
            !Number.isFinite(item.submissionItemCount) ||
            !Number.isFinite(item.batchSize) ||
            item.submissionItemCount < 1 ||
            item.submissionItemIndex < 0 ||
            item.submissionItemIndex >= item.submissionItemCount ||
            normalizedBatchSize < 1 ||
            normalizedBatchSize > 10 ||
            item.submissionGroupId.trim().length === 0
        ) {
            return [];
        }

        const importDiagnostic =
            item.importDiagnostic === 'no-payload' || item.importDiagnostic === 'extraction-failure'
                ? item.importDiagnostic
                : null;
        const hasExplicitImportIssues = Array.isArray(item.importIssues) || item.importIssues === null;
        const importIssues = sanitizeQueuedBatchJobImportIssues(item.importIssues);
        const resolvedHasImportablePayload =
            typeof item.hasImportablePayload === 'boolean'
                ? item.hasImportablePayload
                : importDiagnostic === 'extraction-failure'
                  ? true
                  : importDiagnostic === 'no-payload'
                    ? false
                    : item.state === 'JOB_STATE_SUCCEEDED'
                      ? true
                      : undefined;
        const startedAt = normalizeFiniteNumber(item.startedAt) ?? null;
        const completedAt = normalizeFiniteNumber(item.completedAt) ?? null;
        const lastPolledAt = normalizeFiniteNumber(item.lastPolledAt) ?? null;
        const generationMode = normalizeOptionalString(item.generationMode);
        const restoredFromSnapshot =
            typeof item.restoredFromSnapshot === 'boolean' ? item.restoredFromSnapshot : undefined;
        const batchStats =
            isRecord(item.batchStats) &&
            typeof item.batchStats.requestCount === 'number' &&
            typeof item.batchStats.successfulRequestCount === 'number' &&
            typeof item.batchStats.failedRequestCount === 'number' &&
            typeof item.batchStats.pendingRequestCount === 'number'
                ? {
                      requestCount: item.batchStats.requestCount,
                      successfulRequestCount: item.batchStats.successfulRequestCount,
                      failedRequestCount: item.batchStats.failedRequestCount,
                      pendingRequestCount: item.batchStats.pendingRequestCount,
                  }
                : item.batchStats === null
                  ? null
                  : undefined;
        const error = typeof item.error === 'string' ? item.error : null;
        const parentHistoryId = normalizeNullableString(item.parentHistoryId);
        const rootHistoryId = normalizeNullableString(item.rootHistoryId);
        const sourceHistoryId = normalizeNullableString(item.sourceHistoryId);
        const lineageAction = isLineageAction(item.lineageAction) ? item.lineageAction : undefined;
        const lineageDepth = normalizeFiniteNumber(item.lineageDepth);
        const styleImageCount =
            typeof item.styleImageCount === 'number' && Number.isFinite(item.styleImageCount)
                ? Math.max(0, Math.floor(item.styleImageCount))
                : undefined;

        const sanitizedQueuedJob: QueuedBatchJob = {
            localId: item.localId,
            name: item.name,
            displayName: item.displayName,
            submissionGroupId: item.submissionGroupId,
            submissionItemIndex: item.submissionItemIndex,
            submissionItemCount: item.submissionItemCount,
            state: item.state,
            model: normalizeSavedImageModel(item.model),
            prompt: item.prompt,
            ...(generationMode !== undefined ? { generationMode } : {}),
            aspectRatio: isAspectRatio(item.aspectRatio)
                ? item.aspectRatio
                : EMPTY_WORKSPACE_COMPOSER_STATE.aspectRatio,
            imageSize: normalizeSavedImageSize(item.imageSize),
            style: normalizeImageStyle(item.style),
            outputFormat: isOutputFormat(item.outputFormat)
                ? item.outputFormat
                : EMPTY_WORKSPACE_COMPOSER_STATE.outputFormat,
            temperature: item.temperature,
            thinkingLevel: isThinkingLevel(item.thinkingLevel)
                ? item.thinkingLevel
                : EMPTY_WORKSPACE_COMPOSER_STATE.thinkingLevel,
            includeThoughts: item.includeThoughts,
            googleSearch: item.googleSearch,
            imageSearch: item.imageSearch,
            batchSize: normalizedBatchSize,
            ...(batchStats !== undefined ? { batchStats } : {}),
            objectImageCount: item.objectImageCount,
            characterImageCount: item.characterImageCount,
            ...(styleImageCount !== undefined ? { styleImageCount } : {}),
            createdAt: item.createdAt,
            updatedAt: item.updatedAt,
            startedAt,
            completedAt,
            lastPolledAt,
            ...(typeof resolvedHasImportablePayload === 'boolean'
                ? { hasImportablePayload: resolvedHasImportablePayload }
                : {}),
            ...(typeof restoredFromSnapshot === 'boolean' ? { restoredFromSnapshot } : {}),
            ...(item.submissionPending === true ? { submissionPending: true } : {}),
            ...(importDiagnostic ? { importDiagnostic } : {}),
            ...(hasExplicitImportIssues ? { importIssues: importIssues.length > 0 ? importIssues : null } : {}),
            error,
            ...(parentHistoryId !== undefined ? { parentHistoryId } : {}),
            ...(rootHistoryId !== undefined ? { rootHistoryId } : {}),
            ...(sourceHistoryId !== undefined ? { sourceHistoryId } : {}),
            ...(lineageAction !== undefined ? { lineageAction } : {}),
            ...(lineageDepth !== undefined ? { lineageDepth } : {}),
        };

        return [sanitizedQueuedJob];
    });
};

const sanitizeConversationRecord = (branchOriginId: string, value: unknown): BranchConversationRecord | null => {
    if (!isRecord(value)) {
        return null;
    }

    const conversationId = typeof value.conversationId === 'string' ? value.conversationId : null;
    if (!conversationId) {
        return null;
    }

    const record: BranchConversationRecord = {
        conversationId,
        branchOriginId,
        activeSourceHistoryId: typeof value.activeSourceHistoryId === 'string' ? value.activeSourceHistoryId : null,
        turnIds: Array.isArray(value.turnIds)
            ? value.turnIds.filter((item): item is string => typeof item === 'string')
            : [],
        startedAt:
            typeof value.startedAt === 'number' && Number.isFinite(value.startedAt) ? value.startedAt : Date.now(),
        updatedAt: typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) ? value.updatedAt : null,
    };

    return {
        ...record,
        turnIds: getNormalizedConversationTurnIds(record),
    };
};

const sanitizeWorkspaceConversationState = (value: unknown): WorkspaceConversationState => {
    if (!isRecord(value) || !isRecord(value.byBranchOriginId)) {
        return EMPTY_WORKSPACE_CONVERSATION_STATE;
    }

    return {
        byBranchOriginId: Object.fromEntries(
            Object.entries(value.byBranchOriginId)
                .map(([branchOriginId, record]) => [branchOriginId, sanitizeConversationRecord(branchOriginId, record)])
                .filter((entry): entry is [string, BranchConversationRecord] => Boolean(entry[1])),
        ),
    };
};

const sanitizeWorkspaceSession = (value: unknown): WorkspaceSessionState => {
    if (!isRecord(value)) {
        return EMPTY_WORKSPACE_SESSION;
    }

    const activeResult = isRecord(value.activeResult)
        ? {
              ...value.activeResult,
              grounding: sanitizeGroundingMetadata(value.activeResult.grounding) ?? null,
              resultParts: sanitizeResultParts(value.activeResult.resultParts) || null,
              sessionHints: sanitizeSessionHintsForStorage(
                  isRecord(value.activeResult.sessionHints)
                      ? (value.activeResult.sessionHints as Record<string, unknown>)
                      : null,
              ),
          }
        : null;

    return {
        ...EMPTY_WORKSPACE_SESSION,
        ...value,
        activeResult: activeResult as WorkspaceSessionState['activeResult'],
        continuityGrounding: sanitizeGroundingMetadata(value.continuityGrounding) ?? null,
        continuitySessionHints: sanitizeSessionHintsForStorage(
            isRecord(value.continuitySessionHints) ? (value.continuitySessionHints as Record<string, unknown>) : null,
        ),
        conversationId: typeof value.conversationId === 'string' ? value.conversationId : null,
        conversationBranchOriginId:
            typeof value.conversationBranchOriginId === 'string' ? value.conversationBranchOriginId : null,
        conversationActiveSourceHistoryId:
            typeof value.conversationActiveSourceHistoryId === 'string'
                ? value.conversationActiveSourceHistoryId
                : null,
        conversationTurnIds: Array.isArray(value.conversationTurnIds)
            ? value.conversationTurnIds.filter((item): item is string => typeof item === 'string')
            : [],
        sourceLineageAction:
            value.sourceLineageAction === 'continue' || value.sourceLineageAction === 'branch'
                ? value.sourceLineageAction
                : null,
    } as WorkspaceSessionState;
};

const normalizeWorkspaceSessionConversation = ({
    history,
    branchState,
    conversationState,
    viewState: _viewState,
    workspaceSession,
}: {
    history: GeneratedImage[];
    branchState: WorkspaceBranchState;
    conversationState: WorkspaceConversationState;
    viewState: WorkspaceViewState;
    workspaceSession: WorkspaceSessionState;
}): WorkspaceSessionState => {
    const selectedHistoryId = workspaceSession.sourceHistoryId || workspaceSession.activeResult?.historyId || null;

    if (!selectedHistoryId) {
        return {
            ...workspaceSession,
            conversationId: null,
            conversationBranchOriginId: null,
            conversationActiveSourceHistoryId: null,
            conversationTurnIds: [],
        };
    }

    const { branchOriginIdByTurnId } = buildLineagePresentation(history, branchState.nameOverrides);
    const conversationSelection = resolveConversationSelectionState(conversationState, {
        selectedHistoryId,
        preferredBranchOriginId: branchOriginIdByTurnId[selectedHistoryId] || selectedHistoryId,
        conversationBranchOriginId: workspaceSession.conversationBranchOriginId,
    });

    return {
        ...workspaceSession,
        conversationId: conversationSelection.conversationId,
        conversationBranchOriginId: conversationSelection.conversationId ? conversationSelection.branchOriginId : null,
        conversationActiveSourceHistoryId: conversationSelection.conversationActiveSourceHistoryId,
        conversationTurnIds: conversationSelection.conversationTurnIds,
    };
};

const sanitizeWorkspaceViewState = (value: unknown): WorkspaceViewState => {
    if (!isRecord(value)) {
        return EMPTY_WORKSPACE_VIEW_STATE;
    }

    const generatedImageUrls = Array.isArray(value.generatedImageUrls)
        ? value.generatedImageUrls.filter(isNonEmptyAssetUrl)
        : [];
    const selectedImageIndex =
        typeof value.selectedImageIndex === 'number' && Number.isFinite(value.selectedImageIndex)
            ? value.selectedImageIndex
            : 0;
    const normalizedIndex =
        generatedImageUrls.length === 0 ? 0 : Math.max(0, Math.min(selectedImageIndex, generatedImageUrls.length - 1));

    return {
        generatedImageUrls,
        selectedImageIndex: normalizedIndex,
        selectedHistoryId: typeof value.selectedHistoryId === 'string' ? value.selectedHistoryId : null,
    };
};

const sanitizeWorkspaceComposerState = (value: unknown): WorkspaceComposerState => {
    if (!isRecord(value)) {
        return EMPTY_WORKSPACE_COMPOSER_STATE;
    }

    const { safetyThresholds: _legacySafetyThresholds, ...restValue } = value as Record<string, unknown>;

    return {
        ...EMPTY_WORKSPACE_COMPOSER_STATE,
        ...restValue,
        prompt: typeof value.prompt === 'string' ? value.prompt : EMPTY_WORKSPACE_COMPOSER_STATE.prompt,
        imageSize: normalizeSavedImageSize(value.imageSize),
        imageModel: normalizeSavedImageModel(value.imageModel),
        imageStyle: normalizeImageStyle(value.imageStyle),
        batchSize:
            typeof value.batchSize === 'number' && Number.isFinite(value.batchSize)
                ? value.batchSize
                : EMPTY_WORKSPACE_COMPOSER_STATE.batchSize,
        temperature: normalizeTemperature(
            typeof value.temperature === 'number' && Number.isFinite(value.temperature)
                ? value.temperature
                : EMPTY_WORKSPACE_COMPOSER_STATE.temperature,
        ),
        includeThoughts: Boolean(value.includeThoughts),
        googleSearch: Boolean(value.googleSearch),
        imageSearch: Boolean(value.imageSearch),
        stickySendIntent:
            value.stickySendIntent === 'memory' || value.stickySendIntent === 'independent'
                ? value.stickySendIntent
                : EMPTY_WORKSPACE_COMPOSER_STATE.stickySendIntent,
        generationMode:
            typeof value.generationMode === 'string'
                ? value.generationMode
                : EMPTY_WORKSPACE_COMPOSER_STATE.generationMode,
        executionMode:
            typeof value.executionMode === 'string'
                ? value.executionMode
                : EMPTY_WORKSPACE_COMPOSER_STATE.executionMode,
        roundCount:
            typeof value.roundCount === 'number' && Number.isFinite(value.roundCount)
                ? value.roundCount
                : EMPTY_WORKSPACE_COMPOSER_STATE.roundCount,
    } as WorkspaceComposerState;
};

export const sanitizeWorkspaceSnapshot = (value: unknown): WorkspacePersistenceSnapshot => {
    if (!isRecord(value)) {
        return EMPTY_WORKSPACE_SNAPSHOT;
    }

    const history = sanitizeHistory(value.history);
    const rawWorkspaceSession = sanitizeWorkspaceSession(value.workspaceSession);
    const conversationState = sanitizeWorkspaceConversationState(value.conversationState);
    const branchState: WorkspaceBranchState = {
        nameOverrides: sanitizeBranchNameOverrides(
            isRecord(value.branchState) ? value.branchState.nameOverrides : undefined,
        ),
        continuationSourceByBranchOriginId: sanitizeBranchContinuationSourceByOriginId(
            isRecord(value.branchState) ? value.branchState.continuationSourceByBranchOriginId : undefined,
        ),
    };

    if (
        Object.keys(branchState.continuationSourceByBranchOriginId).length === 0 &&
        rawWorkspaceSession.sourceHistoryId &&
        rawWorkspaceSession.sourceLineageAction !== 'branch'
    ) {
        const { branchOriginIdByTurnId } = buildLineagePresentation(history, branchState.nameOverrides);
        const branchOriginId =
            branchOriginIdByTurnId[rawWorkspaceSession.sourceHistoryId] || rawWorkspaceSession.sourceHistoryId;
        branchState.continuationSourceByBranchOriginId = {
            [branchOriginId]: rawWorkspaceSession.sourceHistoryId,
        };
    }

    const viewState = sanitizeWorkspaceViewState(value.viewState);
    const workspaceSession = normalizeWorkspaceSessionConversation({
        history,
        branchState,
        conversationState,
        viewState,
        workspaceSession: rawWorkspaceSession,
    });

    return {
        history,
        stagedAssets: sanitizeStagedAssets(value.stagedAssets),
        workflowLogs: sanitizeWorkflowLogs(value.workflowLogs),
        queuedJobs: sanitizeQueuedBatchJobs(value.queuedJobs),
        workspaceSession,
        branchState,
        conversationState,
        viewState,
        composerState: sanitizeWorkspaceComposerState(value.composerState),
    };
};

export const loadWorkspaceSnapshot = (): WorkspacePersistenceSnapshot => {
    const correlationId = createDebugTerminalCorrelationId('workspace');
    let raw: string | null = null;
    try {
        raw = localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY);
    } catch {
        return EMPTY_WORKSPACE_SNAPSHOT;
    }

    if (!raw) {
        const emptySnapshot = {
            ...EMPTY_WORKSPACE_SNAPSHOT,
            branchState: {
                nameOverrides: sanitizeBranchNameOverrides(
                    (() => {
                        try {
                            const legacyRaw = localStorage.getItem(LEGACY_BRANCH_NAME_OVERRIDES_STORAGE_KEY);
                            if (!legacyRaw) {
                                return undefined;
                            }
                            return JSON.parse(legacyRaw);
                        } catch {
                            return undefined;
                        }
                    })(),
                ),
                continuationSourceByBranchOriginId: {},
            },
        };

        emitWorkspaceSnapshotDebugEvent({
            kind: 'response',
            label: 'Local workspace snapshot load',
            summary: 'No local snapshot found',
            payload: buildWorkspaceSnapshotDebugPayload(emptySnapshot),
            route: LOCAL_WORKSPACE_SNAPSHOT_ROUTE,
            endpoint: WORKSPACE_SNAPSHOT_STORAGE_KEY,
            method: 'GET',
            correlationId,
        });

        return emptySnapshot;
    }

    try {
        const parsed = JSON.parse(raw);

        if (!isRecord(parsed)) {
            emitWorkspaceSnapshotDebugEvent({
                kind: 'error',
                label: 'Local workspace snapshot load failed',
                summary: 'Persisted workspace snapshot was not an object',
                route: LOCAL_WORKSPACE_SNAPSHOT_ROUTE,
                endpoint: WORKSPACE_SNAPSHOT_STORAGE_KEY,
                method: 'GET',
                correlationId,
                payload: { rawLength: raw.length },
            });
            return EMPTY_WORKSPACE_SNAPSHOT;
        }

        const snapshot = buildRuntimeWorkspaceSnapshot(parsed);
        emitWorkspaceSnapshotDebugEvent({
            kind: 'response',
            label: 'Local workspace snapshot load',
            summary: buildWorkspaceSnapshotDebugSummary(snapshot),
            payload: buildWorkspaceSnapshotDebugPayload(snapshot),
            route: LOCAL_WORKSPACE_SNAPSHOT_ROUTE,
            endpoint: WORKSPACE_SNAPSHOT_STORAGE_KEY,
            method: 'GET',
            correlationId,
        });
        return snapshot;
    } catch (error) {
        emitWorkspaceSnapshotDebugEvent({
            kind: 'error',
            label: 'Local workspace snapshot parse failed',
            summary: error instanceof Error ? error.message : 'Unknown parse error',
            route: LOCAL_WORKSPACE_SNAPSHOT_ROUTE,
            endpoint: WORKSPACE_SNAPSHOT_STORAGE_KEY,
            method: 'GET',
            correlationId,
            payload: { rawLength: raw.length },
        });
        return EMPTY_WORKSPACE_SNAPSHOT;
    }
};

const stripResultPartsBlobKeys = (parts: ResultPart[] | undefined): ResultPart[] | undefined => {
    if (!Array.isArray(parts)) {
        return parts;
    }

    return parts.map((part) => {
        if (isImageResultPart(part) && part.blobKey !== undefined) {
            const { blobKey: _blobKey, ...restPart } = part;
            return restPart;
        }
        return part;
    });
};

const stripSnapshotBlobKeys = (snapshot: WorkspacePersistenceSnapshot): WorkspacePersistenceSnapshot => {
    const activeResult = snapshot.workspaceSession?.activeResult;
    const strippedSessionParts = activeResult?.resultParts
        ? stripResultPartsBlobKeys(activeResult.resultParts) || null
        : activeResult?.resultParts;

    return {
        ...snapshot,
        stagedAssets: snapshot.stagedAssets.map((asset) => {
            if (asset.blobKey === undefined) {
                return asset;
            }
            const { blobKey: _blobKey, ...restAsset } = asset;
            return restAsset;
        }),
        history: snapshot.history.map((item) => {
            const nextResultParts = stripResultPartsBlobKeys(item.resultParts);
            if (item.blobKey === undefined && nextResultParts === item.resultParts) {
                return item;
            }
            const { blobKey: _blobKey, ...restItem } = item;
            return {
                ...restItem,
                ...(nextResultParts !== undefined ? { resultParts: nextResultParts } : {}),
            };
        }),
        workspaceSession:
            activeResult && strippedSessionParts !== activeResult.resultParts
                ? {
                      ...snapshot.workspaceSession,
                      activeResult: {
                          ...activeResult,
                          resultParts: strippedSessionParts,
                      },
                  }
                : snapshot.workspaceSession,
    };
};

const offloadSnapshotInlineBlobsForLocalStorage = (
    snapshot: WorkspacePersistenceSnapshot,
): {
    localSnapshot: WorkspacePersistenceSnapshot;
    blobsToPersist: Array<{ key: string; dataUrl: string }>;
} => {
    if (!isIndexedDbAvailable()) {
        return {
            localSnapshot: snapshot,
            blobsToPersist: [],
        };
    }

    const blobsToPersist: Array<{ key: string; dataUrl: string }> = [];
    let stagedAssetsChanged = false;
    const nextStagedAssets = snapshot.stagedAssets.map((asset) => {
        if (!asset.savedFilename && isInlineAssetUrl(asset.url)) {
            const blobKey = computeWorkspaceBlobKey(asset.url);
            blobsToPersist.push({ key: blobKey, dataUrl: asset.url });
            stagedAssetsChanged = true;
            return {
                ...asset,
                url: '',
                blobKey,
            };
        }
        return asset;
    });

    let historyChanged = false;
    const nextHistory = snapshot.history.map((item) => {
        if (isInlineAssetUrl(item.url) && item.url.length >= INLINE_HISTORY_OFFLOAD_THRESHOLD_BYTES) {
            const blobKey = computeWorkspaceBlobKey(item.url);
            blobsToPersist.push({ key: blobKey, dataUrl: item.url });
            historyChanged = true;
            return {
                ...item,
                url: '',
                blobKey,
            };
        }
        return item;
    });

    if (!stagedAssetsChanged && !historyChanged) {
        return {
            localSnapshot: snapshot,
            blobsToPersist,
        };
    }

    return {
        localSnapshot: {
            ...snapshot,
            stagedAssets: stagedAssetsChanged ? nextStagedAssets : snapshot.stagedAssets,
            history: historyChanged ? nextHistory : snapshot.history,
        },
        blobsToPersist,
    };
};

export const saveWorkspaceSnapshot = (snapshot: WorkspacePersistenceSnapshot): void => {
    const correlationId = createDebugTerminalCorrelationId('workspace');
    const normalized = sanitizeWorkspaceSnapshot(snapshot);
    const baseLocalSnapshot = buildPersistableWorkspaceSnapshot(normalized);
    const { localSnapshot, blobsToPersist } = offloadSnapshotInlineBlobsForLocalStorage(baseLocalSnapshot);

    if (blobsToPersist.length > 0) {
        void putWorkspaceBlobs(blobsToPersist);
    }

    emitWorkspaceSnapshotDebugEvent({
        kind: 'request',
        label: 'Local workspace snapshot save',
        summary: buildWorkspaceSnapshotDebugSummary(normalized),
        payload: buildWorkspaceSnapshotDebugPayload(normalized),
        route: LOCAL_WORKSPACE_SNAPSHOT_ROUTE,
        endpoint: WORKSPACE_SNAPSHOT_STORAGE_KEY,
        method: 'SET',
        correlationId,
    });

    try {
        localStorage.setItem(WORKSPACE_SNAPSHOT_STORAGE_KEY, JSON.stringify(localSnapshot));
        emitWorkspaceSnapshotDebugEvent({
            kind: 'response',
            label: 'Local workspace snapshot saved',
            summary: buildWorkspaceSnapshotDebugSummary(normalized),
            payload: buildWorkspaceSnapshotDebugPayload(normalized),
            route: LOCAL_WORKSPACE_SNAPSHOT_ROUTE,
            endpoint: WORKSPACE_SNAPSHOT_STORAGE_KEY,
            method: 'SET',
            correlationId,
        });
        return;
    } catch (error) {
        if (!isStorageQuotaError(error)) {
            emitWorkspaceSnapshotDebugEvent({
                kind: 'error',
                label: 'Local workspace snapshot save failed',
                summary: error instanceof Error ? error.message : 'Unknown storage error',
                payload: buildWorkspaceSnapshotDebugPayload(normalized),
                route: LOCAL_WORKSPACE_SNAPSHOT_ROUTE,
                endpoint: WORKSPACE_SNAPSHOT_STORAGE_KEY,
                method: 'SET',
                correlationId,
            });
            console.warn('[workspacePersistence] Failed to persist workspace snapshot.', error);
            return;
        }
    }

    const compactSnapshot = offloadSnapshotInlineBlobsForLocalStorage(
        buildPersistableWorkspaceSnapshot(normalized, { aggressive: true }),
    ).localSnapshot;

    emitWorkspaceSnapshotDebugEvent({
        kind: 'retry',
        label: 'Local workspace snapshot compact fallback',
        summary: 'Storage quota exceeded; retrying with compact snapshot',
        payload: buildWorkspaceSnapshotDebugPayload(normalized),
        route: LOCAL_WORKSPACE_SNAPSHOT_ROUTE,
        endpoint: WORKSPACE_SNAPSHOT_STORAGE_KEY,
        method: 'SET',
        correlationId,
        phase: 'compact-fallback',
    });

    try {
        localStorage.setItem(WORKSPACE_SNAPSHOT_STORAGE_KEY, JSON.stringify(compactSnapshot));
        emitWorkspaceSnapshotDebugEvent({
            kind: 'response',
            label: 'Local workspace snapshot saved (compact)',
            summary: buildWorkspaceSnapshotDebugSummary(normalized),
            payload: buildWorkspaceSnapshotDebugPayload(normalized),
            route: LOCAL_WORKSPACE_SNAPSHOT_ROUTE,
            endpoint: WORKSPACE_SNAPSHOT_STORAGE_KEY,
            method: 'SET',
            correlationId,
            phase: 'compact-fallback',
        });
    } catch (error) {
        emitWorkspaceSnapshotDebugEvent({
            kind: 'error',
            label: 'Local workspace snapshot compact save failed',
            summary: error instanceof Error ? error.message : 'Unknown compact storage error',
            payload: buildWorkspaceSnapshotDebugPayload(normalized),
            route: LOCAL_WORKSPACE_SNAPSHOT_ROUTE,
            endpoint: WORKSPACE_SNAPSHOT_STORAGE_KEY,
            method: 'SET',
            correlationId,
            phase: 'compact-fallback',
        });
        console.warn('[workspacePersistence] Failed to persist compact workspace snapshot to localStorage.', error);
    }
};

export const clearStoredWorkspaceSnapshot = (): void => {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.removeItem(WORKSPACE_SNAPSHOT_STORAGE_KEY);
            window.localStorage.removeItem(LEGACY_BRANCH_NAME_OVERRIDES_STORAGE_KEY);
        }
    } catch {
        // Ignore storage cleanup failures; runtime state is still reset in memory.
    }
    void clearAllWorkspaceBlobs();
};

export const loadSharedWorkspaceSnapshot = async (): Promise<WorkspacePersistenceSnapshot | null> => {
    const correlationId = createDebugTerminalCorrelationId('workspace');

    emitWorkspaceSnapshotDebugEvent({
        kind: 'request',
        label: 'Shared workspace snapshot load',
        summary: 'Fetching shared workspace snapshot',
        route: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
        endpoint: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
        method: 'GET',
        correlationId,
    });

    try {
        const response = await fetch(SHARED_WORKSPACE_SNAPSHOT_ENDPOINT, {
            method: 'GET',
            headers: withWorkspaceDebugHeaders(
                {
                    Accept: 'application/json',
                },
                correlationId,
            ),
        });

        if (!response.ok) {
            emitWorkspaceSnapshotDebugEvent({
                kind: 'response',
                label: 'Shared workspace snapshot unavailable',
                summary: `HTTP ${response.status}`,
                route: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
                endpoint: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
                method: 'GET',
                correlationId,
                status: response.status,
            });
            return null;
        }

        const payload = await response.json();
        const snapshot =
            isRecord(payload) && 'snapshot' in payload
                ? payload.snapshot
                    ? buildRuntimeWorkspaceSnapshot(payload.snapshot)
                    : null
                : buildRuntimeWorkspaceSnapshot(payload);

        emitWorkspaceSnapshotDebugEvent({
            kind: 'response',
            label: 'Shared workspace snapshot load',
            summary: snapshot ? buildWorkspaceSnapshotDebugSummary(snapshot) : 'No shared snapshot payload',
            payload: snapshot ? buildWorkspaceSnapshotDebugPayload(snapshot) : { snapshot: null },
            route: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
            endpoint: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
            method: 'GET',
            correlationId,
            status: response.status,
        });

        return snapshot;
    } catch (error) {
        emitWorkspaceSnapshotDebugEvent({
            kind: 'error',
            label: 'Shared workspace snapshot load failed',
            summary: error instanceof Error ? error.message : 'Unknown shared snapshot error',
            route: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
            endpoint: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
            method: 'GET',
            correlationId,
        });
        return null;
    }
};

let sharedSnapshotOffline = false;
let lastSharedSnapshotOfflineCheck = 0;
const SHARED_SNAPSHOT_OFFLINE_COOLDOWN_MS = 60000;

export const resetSharedSnapshotOfflineState = (): void => {
    sharedSnapshotOffline = false;
    lastSharedSnapshotOfflineCheck = 0;
};

const hasUnhydratedResultPartsBlobs = (parts: ResultPart[] | null | undefined): boolean => {
    if (!Array.isArray(parts)) {
        return false;
    }

    return parts.some(
        (part) =>
            Boolean(part) &&
            isImageResultPart(part) &&
            typeof part.blobKey === 'string' &&
            part.blobKey.length > 0 &&
            !part.imageUrl,
    );
};

const hasUnhydratedSnapshotBlobs = (snapshot: WorkspacePersistenceSnapshot): boolean => {
    if (
        snapshot.stagedAssets.some(
            (asset) => typeof asset.blobKey === 'string' && asset.blobKey.length > 0 && !asset.url,
        )
    ) {
        return true;
    }

    if (
        snapshot.history.some(
            (item) =>
                (typeof item.blobKey === 'string' && item.blobKey.length > 0 && !item.url) ||
                hasUnhydratedResultPartsBlobs(item.resultParts),
        )
    ) {
        return true;
    }

    return hasUnhydratedResultPartsBlobs(snapshot.workspaceSession?.activeResult?.resultParts);
};

export const saveSharedWorkspaceSnapshot = async (
    snapshot: WorkspacePersistenceSnapshot,
    options?: { allowClearing?: boolean },
): Promise<void> => {
    const normalized = sanitizeWorkspaceSnapshot(snapshot);
    const hasContent = Boolean(
        normalized.history.length ||
        normalized.stagedAssets.length ||
        normalized.workflowLogs.length ||
        normalized.viewState.generatedImageUrls.length ||
        normalized.viewState.selectedHistoryId ||
        normalized.composerState.prompt.trim() ||
        normalized.workspaceSession.activeResult ||
        normalized.workspaceSession.sourceHistoryId ||
        normalized.workspaceSession.conversationId,
    );

    if (!hasContent && !options?.allowClearing) {
        emitWorkspaceSnapshotDebugEvent({
            kind: 'log',
            label: 'Shared workspace snapshot save skipped',
            summary: 'No shared workspace content to persist',
            payload: buildWorkspaceSnapshotDebugPayload(normalized),
            route: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
            endpoint: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
            method: 'POST',
            correlationId: createDebugTerminalCorrelationId('workspace'),
            phase: 'skip-empty',
        });
        return;
    }

    if (
        !options?.allowClearing &&
        sharedSnapshotOffline &&
        Date.now() - lastSharedSnapshotOfflineCheck < SHARED_SNAPSHOT_OFFLINE_COOLDOWN_MS
    ) {
        return;
    }

    const hydratedSnapshot = hasUnhydratedSnapshotBlobs(normalized)
        ? (await hydrateWorkspaceSnapshotBlobs(normalized)).snapshot
        : normalized;
    const persistableSnapshot = stripSnapshotBlobKeys(buildPersistableWorkspaceSnapshot(hydratedSnapshot));

    const correlationId = createDebugTerminalCorrelationId('workspace');

    emitWorkspaceSnapshotDebugEvent({
        kind: 'request',
        label: 'Shared workspace snapshot save',
        summary: buildWorkspaceSnapshotDebugSummary(normalized),
        payload: buildWorkspaceSnapshotDebugPayload(normalized),
        route: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
        endpoint: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
        method: 'POST',
        correlationId,
        phase: options?.allowClearing ? 'clear' : undefined,
    });

    try {
        const serializedBody = JSON.stringify(persistableSnapshot);
        const bodyByteLength = new TextEncoder().encode(serializedBody).byteLength;
        const response = await fetch(SHARED_WORKSPACE_SNAPSHOT_ENDPOINT, {
            method: 'POST',
            headers: withWorkspaceDebugHeaders(
                {
                    'Content-Type': 'application/json',
                },
                correlationId,
            ),
            body: serializedBody,
            keepalive: bodyByteLength < 60 * 1024,
        });

        let payloadSuccess = true;
        if (response.ok && typeof response.json === 'function') {
            try {
                const payload = await response.json();
                if (isRecord(payload) && payload.success === false) {
                    payloadSuccess = false;
                }
            } catch {
                // Non-JSON or empty 200 response is still treated as ok
            }
        }

        if (response.ok && payloadSuccess) {
            sharedSnapshotOffline = false;
            emitWorkspaceSnapshotDebugEvent({
                kind: 'response',
                label: options?.allowClearing ? 'Shared workspace snapshot cleared' : 'Shared workspace snapshot saved',
                summary: buildWorkspaceSnapshotDebugSummary(normalized),
                payload: buildWorkspaceSnapshotDebugPayload(normalized),
                route: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
                endpoint: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
                method: 'POST',
                correlationId,
                status: response.status,
                phase: options?.allowClearing ? 'clear' : undefined,
            });
            return;
        }

        if (response.status === 404 || response.status === 405 || response.status === 501) {
            sharedSnapshotOffline = true;
            lastSharedSnapshotOfflineCheck = Date.now();
        }

        emitWorkspaceSnapshotDebugEvent({
            kind: 'error',
            label: 'Shared workspace snapshot save failed',
            summary: `HTTP ${response.status}`,
            payload: buildWorkspaceSnapshotDebugPayload(normalized),
            route: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
            endpoint: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
            method: 'POST',
            correlationId,
            status: response.status,
            phase: options?.allowClearing ? 'clear' : undefined,
        });
    } catch (error) {
        const isNetworkFailure =
            error instanceof TypeError ||
            (error instanceof Error && (error.message.includes('fetch') || error.message.includes('Network')));
        if (isNetworkFailure) {
            sharedSnapshotOffline = true;
            lastSharedSnapshotOfflineCheck = Date.now();
        }

        emitWorkspaceSnapshotDebugEvent({
            kind: 'error',
            label: 'Shared workspace snapshot save failed',
            summary: error instanceof Error ? error.message : 'Unknown shared snapshot save error',
            payload: buildWorkspaceSnapshotDebugPayload(normalized),
            route: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
            endpoint: SHARED_WORKSPACE_SNAPSHOT_ENDPOINT,
            method: 'POST',
            correlationId,
            phase: options?.allowClearing ? 'clear' : undefined,
        });
        // Ignore backup persistence failures and keep local snapshot writes non-blocking.
    }
};

export const clearSharedWorkspaceSnapshot = async (): Promise<void> => {
    await saveSharedWorkspaceSnapshot(EMPTY_WORKSPACE_SNAPSHOT, { allowClearing: true });
};

export const exportWorkspaceSnapshotDocument = async (snapshot: WorkspacePersistenceSnapshot): Promise<Blob> => {
    const normalizedSnapshot = sanitizeWorkspaceSnapshot(snapshot);
    const { snapshot: hydratedSnapshot } = await hydrateWorkspaceSnapshotBlobs(normalizedSnapshot);
    const selfContainedSnapshot = stripSnapshotBlobKeys(buildPersistableWorkspaceSnapshot(hydratedSnapshot));
    const chunks: (string | Blob)[] = [
        `{"format":${JSON.stringify(WORKSPACE_SNAPSHOT_EXPORT_FORMAT)},"version":${WORKSPACE_SNAPSHOT_EXPORT_VERSION},"exportedAt":${JSON.stringify(new Date().toISOString())},"snapshot":`,
        JSON.stringify(selfContainedSnapshot),
        '}',
    ];

    return new Blob(chunks, { type: 'application/json' });
};

export const parseWorkspaceSnapshotDocument = (raw: string): WorkspacePersistenceSnapshot | null => {
    try {
        const parsed = JSON.parse(raw);

        if (isRecord(parsed) && parsed.format === WORKSPACE_SNAPSHOT_EXPORT_FORMAT && 'snapshot' in parsed) {
            return buildRuntimeWorkspaceSnapshot(parsed.snapshot);
        }

        return buildRuntimeWorkspaceSnapshot(parsed);
    } catch {
        return null;
    }
};

export const buildWorkspaceSnapshotExportFilename = (date = new Date()): string => {
    const localStamp = formatLocalTimestamp(date);
    return `nano-banana-workspace-${localStamp}.json`;
};

const remapHistoryReferences = (
    history: GeneratedImage[],
): { history: GeneratedImage[]; idMap: Map<string, string> } => {
    const idMap = new Map<string, string>();

    history.forEach((item) => {
        idMap.set(item.id, crypto.randomUUID());
    });

    return {
        history: history.map((item) => ({
            ...item,
            id: idMap.get(item.id) || item.id,
            conversationSourceHistoryId: item.conversationSourceHistoryId
                ? idMap.get(item.conversationSourceHistoryId) || item.conversationSourceHistoryId
                : item.conversationSourceHistoryId,
            parentHistoryId: item.parentHistoryId
                ? idMap.get(item.parentHistoryId) || item.parentHistoryId
                : item.parentHistoryId,
            rootHistoryId: item.rootHistoryId
                ? idMap.get(item.rootHistoryId) || item.rootHistoryId
                : item.rootHistoryId,
            sourceHistoryId: item.sourceHistoryId
                ? idMap.get(item.sourceHistoryId) || item.sourceHistoryId
                : item.sourceHistoryId,
        })),
        idMap,
    };
};

export const mergeWorkspaceSnapshots = (
    baseSnapshot: WorkspacePersistenceSnapshot,
    incomingSnapshot: WorkspacePersistenceSnapshot,
): WorkspacePersistenceSnapshot => {
    const base = sanitizeWorkspaceSnapshot(baseSnapshot);
    const incoming = sanitizeWorkspaceSnapshot(incomingSnapshot);
    const remappedIncoming = remapHistoryReferences(incoming.history);
    const mergedBranchNameOverrides = {
        ...base.branchState.nameOverrides,
        ...Object.fromEntries(
            Object.entries(incoming.branchState.nameOverrides).map(([historyId, label]) => [
                remappedIncoming.idMap.get(historyId) || historyId,
                label,
            ]),
        ),
    };
    const mergedContinuationSourceByBranchOriginId = {
        ...base.branchState.continuationSourceByBranchOriginId,
        ...Object.fromEntries(
            Object.entries(incoming.branchState.continuationSourceByBranchOriginId).map(
                ([branchOriginId, historyId]) => [
                    remappedIncoming.idMap.get(branchOriginId) || branchOriginId,
                    remappedIncoming.idMap.get(historyId) || historyId,
                ],
            ),
        ),
    };
    const mergedConversationState: WorkspaceConversationState = {
        byBranchOriginId: {
            ...base.conversationState.byBranchOriginId,
            ...Object.fromEntries(
                Object.entries(incoming.conversationState.byBranchOriginId).map(([branchOriginId, record]) => {
                    const remappedBranchOriginId = remappedIncoming.idMap.get(branchOriginId) || branchOriginId;
                    return [
                        remappedBranchOriginId,
                        {
                            ...record,
                            branchOriginId: remappedBranchOriginId,
                            activeSourceHistoryId: record.activeSourceHistoryId
                                ? remappedIncoming.idMap.get(record.activeSourceHistoryId) ||
                                  record.activeSourceHistoryId
                                : null,
                            turnIds: record.turnIds.map((turnId) => remappedIncoming.idMap.get(turnId) || turnId),
                        },
                    ];
                }),
            ),
        },
    };
    const mergedWorkspaceSession: WorkspaceSessionState = {
        ...base.workspaceSession,
        conversationBranchOriginId: base.workspaceSession.conversationBranchOriginId,
        conversationId: base.workspaceSession.conversationId,
        conversationActiveSourceHistoryId: base.workspaceSession.conversationActiveSourceHistoryId,
        conversationTurnIds: base.workspaceSession.conversationTurnIds,
    };

    return sanitizeWorkspaceSnapshot({
        ...base,
        history: [...remappedIncoming.history, ...base.history].sort((left, right) => right.createdAt - left.createdAt),
        workflowLogs: base.workflowLogs,
        queuedJobs: [],
        workspaceSession: mergedWorkspaceSession,
        branchState: {
            nameOverrides: mergedBranchNameOverrides,
            continuationSourceByBranchOriginId: mergedContinuationSourceByBranchOriginId,
        },
        conversationState: mergedConversationState,
    });
};

const sanitizeBranchContinuationSourceByOriginId = (value: unknown): BranchContinuationSourceByOriginId => {
    if (!isRecord(value)) {
        return {};
    }

    return Object.entries(value).reduce<BranchContinuationSourceByOriginId>((sources, [key, item]) => {
        if (typeof item === 'string') {
            sources[key] = item;
        }

        return sources;
    }, {});
};
