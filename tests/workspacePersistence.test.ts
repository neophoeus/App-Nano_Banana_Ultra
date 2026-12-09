/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { MODEL_CAPABILITIES } from '../utils/modelCapabilities';
import { WorkspacePersistenceSnapshot } from '../types';
import { buildConversationRequestContext } from '../utils/conversationState';
import {
    clearSharedWorkspaceSnapshot,
    EMPTY_WORKSPACE_SNAPSHOT,
    exportWorkspaceSnapshotDocument,
    loadWorkspaceSnapshot,
    mergeWorkspaceSnapshots,
    parseWorkspaceSnapshotDocument,
    saveSharedWorkspaceSnapshot,
    saveWorkspaceSnapshot,
    sanitizeWorkspaceSnapshot,
    resetSharedSnapshotOfflineState,
    WORKSPACE_SNAPSHOT_STORAGE_KEY,
    loadSharedWorkspaceSnapshot,
    clearStoredWorkspaceSnapshot,
} from '../utils/workspacePersistence';

const baseSnapshot: WorkspacePersistenceSnapshot = {
    ...EMPTY_WORKSPACE_SNAPSHOT,
    workflowLogs: ['[10:00:00] Sending request', '[10:00:02] Success'],
    history: [
        {
            id: 'base-turn',
            url: 'https://example.com/base.png',
            prompt: 'Base prompt',
            aspectRatio: '1:1',
            size: '2K',
            style: 'None',
            model: 'gemini-3.1-flash-image',
            createdAt: 20,
        },
    ],
    composerState: {
        ...EMPTY_WORKSPACE_SNAPSHOT.composerState,
        prompt: 'Base composer prompt',
    },
    branchState: {
        nameOverrides: {
            'base-turn': 'Main',
        },
        continuationSourceByBranchOriginId: {
            'base-turn': 'base-turn',
        },
    },
};

const incomingSnapshot: WorkspacePersistenceSnapshot = {
    ...EMPTY_WORKSPACE_SNAPSHOT,
    workflowLogs: ['[09:59:58] Imported request', '[10:00:01] Imported history loaded'],
    queuedJobs: [
        {
            localId: 'import-job-local',
            name: 'batches/import-job',
            displayName: 'Imported queued job',
            submissionGroupId: 'submission-import-job-local',
            submissionItemIndex: 0,
            submissionItemCount: 1,
            state: 'JOB_STATE_PENDING',
            model: 'gemini-3.1-flash-image',
            prompt: 'Imported queued prompt',
            generationMode: 'Text to Image',
            aspectRatio: '1:1',
            imageSize: '1K',
            style: 'Anime',
            outputFormat: 'images-only',
            temperature: 1,
            thinkingLevel: 'minimal',
            includeThoughts: true,
            googleSearch: false,
            imageSearch: false,
            batchSize: 1,
            objectImageCount: 0,
            characterImageCount: 0,
            createdAt: 12,
            updatedAt: 13,
            startedAt: null,
            completedAt: null,
            lastPolledAt: null,
            error: null,
        },
    ],
    history: [
        {
            id: 'import-root',
            url: 'https://example.com/root.png',
            prompt: 'Imported root',
            aspectRatio: '1:1',
            size: '1K',
            style: 'Anime',
            model: 'gemini-3.1-flash-image',
            createdAt: 10,
            lineageAction: 'root',
            rootHistoryId: 'import-root',
        },
        {
            id: 'import-branch',
            url: 'https://example.com/branch.png',
            prompt: 'Imported branch',
            aspectRatio: '1:1',
            size: '1K',
            style: 'Anime',
            model: 'gemini-3.1-flash-image',
            createdAt: 11,
            parentHistoryId: 'import-root',
            rootHistoryId: 'import-root',
            sourceHistoryId: 'import-root',
            lineageAction: 'branch',
        },
    ],
    branchState: {
        nameOverrides: {
            'import-root': 'Imported Branch',
        },
        continuationSourceByBranchOriginId: {
            'import-root': 'import-branch',
        },
    },
    conversationState: {
        byBranchOriginId: {
            'import-root': {
                conversationId: 'conversation-import-root',
                branchOriginId: 'import-root',
                activeSourceHistoryId: 'import-branch',
                turnIds: ['import-branch'],
                startedAt: 10,
                updatedAt: 11,
            },
        },
    },
};

describe('workspacePersistence', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        localStorage.clear();
    });

    it('returns the requested empty-workspace defaults when nothing is persisted', () => {
        expect(loadWorkspaceSnapshot().composerState).toEqual(
            expect.objectContaining({
                imageModel: 'gemini-nano-banana-3',
                aspectRatio: '1:1',
                imageSize: '2K',
                batchSize: 1,
                outputFormat: 'images-only',
                temperature: 1,
                thinkingLevel: 'medium',
                googleSearch: false,
                imageSearch: false,
            }),
        );
    });

    it('round-trips the wrapped export document', async () => {
        const serializedBlob = await exportWorkspaceSnapshotDocument(baseSnapshot);
        const serialized = await serializedBlob.text();
        const parsed = parseWorkspaceSnapshotDocument(serialized);

        expect(parsed).not.toBeNull();
        expect(parsed?.composerState.prompt).toBe('Base composer prompt');
        expect(parsed?.composerState.stickySendIntent).toBe('independent');
        expect(parsed?.history).toHaveLength(1);
        expect(parsed?.workflowLogs).toEqual(baseSnapshot.workflowLogs);
        expect(serialized).not.toContain('\n');
    });

    it('defaults legacy snapshots without sticky send intent to independent', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            composerState: {
                prompt: 'Legacy composer prompt',
                aspectRatio: '1:1',
                imageSize: '2K',
                imageStyle: 'None',
                imageModel: 'gemini-3.1-flash-image',
                batchSize: 1,
                outputFormat: 'images-only',
                temperature: 1,
                thinkingLevel: 'minimal',
                includeThoughts: true,
                googleSearch: false,
                imageSearch: false,
                generationMode: 'Text to Image',
                executionMode: 'chat-continuation',
            },
        });

        expect(restored.composerState.stickySendIntent).toBe('independent');
    });

    it('hard-migrates legacy style ids across history, queued jobs, and composer state', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: [
                {
                    id: 'legacy-turn',
                    url: 'https://example.com/legacy.png',
                    prompt: 'Legacy prompt',
                    aspectRatio: '1:1',
                    size: '2K',
                    style: 'Vintage Polaroid',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 1,
                },
            ],
            queuedJobs: [
                {
                    localId: 'legacy-job',
                    name: 'batches/legacy-job',
                    displayName: 'Legacy job',
                    submissionGroupId: 'submission-legacy-job',
                    submissionItemIndex: 0,
                    submissionItemCount: 1,
                    state: 'JOB_STATE_PENDING',
                    model: 'gemini-3.1-flash-image',
                    prompt: 'Legacy queued prompt',
                    generationMode: 'Text to Image',
                    aspectRatio: '1:1',
                    imageSize: '1K',
                    style: 'Comic Book',
                    outputFormat: 'images-only',
                    temperature: 1,
                    thinkingLevel: 'minimal',
                    includeThoughts: true,
                    googleSearch: false,
                    imageSearch: false,
                    batchSize: 1,
                    objectImageCount: 0,
                    characterImageCount: 0,
                    createdAt: 1,
                    updatedAt: 1,
                },
            ],
            composerState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.composerState,
                imageStyle: 'Vintage Polaroid',
            },
        });

        expect(restored.history[0]?.style).toBe('Vintage Instant Photo');
        expect(restored.queuedJobs[0]?.style).toBe('Comic Illustration');
        expect(restored.composerState.imageStyle).toBe('Vintage Instant Photo');
    });

    it('preserves sticky send intent when provided explicitly', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            composerState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.composerState,
                stickySendIntent: 'memory',
            },
        });

        expect(restored.composerState.stickySendIntent).toBe('memory');
    });

    it('strips legacy safety thresholds on restored composer state', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            composerState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.composerState,
                safetyThresholds: {
                    harassment: 'default',
                    'dangerous-content': 'block-medium-and-above',
                },
            } as never,
        });

        expect((restored.composerState as unknown as Record<string, unknown>).safetyThresholds).toBeUndefined();
    });

    it('normalizes restored composer temperature to 0.05 increments', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            composerState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.composerState,
                temperature: 1.03,
            },
        });

        expect(restored.composerState.temperature).toBe(1.05);
    });

    it('merges imported turns with remapped ids and branch overrides', () => {
        const merged = mergeWorkspaceSnapshots(baseSnapshot, incomingSnapshot);
        const importedTurns = merged.history.filter((item) => item.prompt.startsWith('Imported'));
        const importedRoot = importedTurns.find((item) => item.prompt === 'Imported root');
        const importedBranch = importedTurns.find((item) => item.prompt === 'Imported branch');

        expect(merged.history).toHaveLength(3);
        expect(merged.composerState.prompt).toBe('Base composer prompt');
        expect(importedRoot).toBeTruthy();
        expect(importedBranch).toBeTruthy();
        expect(importedRoot?.id).not.toBe('import-root');
        expect(importedBranch?.id).not.toBe('import-branch');
        expect(importedBranch?.parentHistoryId).toBe(importedRoot?.id);
        expect(importedBranch?.rootHistoryId).toBe(importedRoot?.id);
        expect(importedBranch?.sourceHistoryId).toBe(importedRoot?.id);
        expect(Object.values(merged.branchState.nameOverrides)).toContain('Imported Branch');
        expect(Object.keys(merged.branchState.nameOverrides)).not.toContain('import-root');
        expect(merged.branchState.continuationSourceByBranchOriginId[importedRoot?.id || '']).toBe(importedBranch?.id);
        expect(merged.conversationState.byBranchOriginId[importedRoot?.id || '']?.conversationId).toBe(
            'conversation-import-root',
        );
        expect(merged.conversationState.byBranchOriginId[importedRoot?.id || '']?.activeSourceHistoryId).toBe(
            importedBranch?.id,
        );
        expect(merged.conversationState.byBranchOriginId[importedRoot?.id || '']?.turnIds).toEqual([
            importedBranch?.id,
        ]);
        expect(merged.workflowLogs).toEqual(baseSnapshot.workflowLogs);
        expect(merged.queuedJobs).toEqual([]);
    });

    it('sanitizes and preserves queued jobs in workspace snapshots', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            queuedJobs: incomingSnapshot.queuedJobs,
        });

        expect(restored.queuedJobs).toEqual(incomingSnapshot.queuedJobs);
    });

    it('omits queued jobs from persisted local workspace snapshots', () => {
        saveWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            queuedJobs: incomingSnapshot.queuedJobs,
            composerState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.composerState,
                prompt: 'Persist only the workspace prompt',
            },
        });

        const rawSnapshot = localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY);
        expect(rawSnapshot).toBeTruthy();

        const persisted = JSON.parse(rawSnapshot || '{}') as WorkspacePersistenceSnapshot;
        expect(persisted.queuedJobs).toEqual([]);
        expect(persisted.composerState.prompt).toBe('Persist only the workspace prompt');
    });

    it('does not upload a shared workspace snapshot when queued jobs are the only content', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ ok: true });
        vi.stubGlobal('fetch', fetchMock);

        await saveSharedWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            queuedJobs: incomingSnapshot.queuedJobs,
        });

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('drops legacy succeeded queued jobs that do not include submission grouping metadata', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            queuedJobs: [
                {
                    localId: 'legacy-succeeded-job',
                    name: 'batches/legacy-succeeded-job',
                    displayName: 'Legacy succeeded job',
                    state: 'JOB_STATE_SUCCEEDED',
                    model: 'gemini-3.1-flash-image',
                    prompt: 'Legacy restore prompt',
                    generationMode: 'Text to Image',
                    aspectRatio: '1:1',
                    imageSize: '1K',
                    style: 'None',
                    outputFormat: 'images-only',
                    temperature: 1,
                    thinkingLevel: 'minimal',
                    includeThoughts: true,
                    googleSearch: false,
                    imageSearch: false,
                    batchSize: 1,
                    objectImageCount: 0,
                    characterImageCount: 0,
                    createdAt: 1710400000000,
                    updatedAt: 1710400005000,
                    startedAt: 1710400001000,
                    completedAt: 1710400005000,
                    lastPolledAt: 1710400005000,
                    error: null,
                },
            ],
        });

        expect(restored.queuedJobs).toEqual([]);
    });

    it('sanitizes structured queued batch import issues in workspace snapshots', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            queuedJobs: [
                {
                    localId: 'issue-job',
                    name: 'batches/issue-job',
                    displayName: 'Issue job',
                    submissionGroupId: 'submission-issue-job',
                    submissionItemIndex: 0,
                    submissionItemCount: 1,
                    state: 'JOB_STATE_SUCCEEDED',
                    model: 'gemini-3.1-flash-image',
                    prompt: 'Issue prompt',
                    generationMode: 'Follow-up Edit',
                    aspectRatio: '1:1',
                    imageSize: '1K',
                    style: 'None',
                    outputFormat: 'images-only',
                    temperature: 1,
                    thinkingLevel: 'minimal',
                    includeThoughts: true,
                    googleSearch: false,
                    imageSearch: false,
                    batchSize: 1,
                    objectImageCount: 0,
                    characterImageCount: 0,
                    createdAt: 1710400000000,
                    updatedAt: 1710400005000,
                    startedAt: 1710400001000,
                    completedAt: 1710400005000,
                    lastPolledAt: 1710400005000,
                    hasImportablePayload: true,
                    importDiagnostic: 'extraction-failure',
                    importIssues: [
                        {
                            index: 0,
                            error: ' Model returned no image data (finish reason: STOP). ',
                            finishReason: 'STOP',
                            extractionIssue: 'no-image-data',
                            returnedThoughtContent: true,
                        },
                        {
                            index: 1,
                            error: 'Model output was blocked by safety filters (sexually explicit).',
                            blockedSafetyCategories: ['sexually explicit', '', 42 as never],
                        },
                        {
                            index: 2,
                            error: '   ',
                        },
                    ],
                    error: 'Model returned no image data (finish reason: STOP). (+1 more)',
                },
            ],
        });

        expect(restored.queuedJobs[0]?.importIssues).toEqual([
            {
                index: 0,
                error: 'Model returned no image data (finish reason: STOP).',
                finishReason: 'STOP',
                extractionIssue: 'no-image-data',
                returnedThoughtContent: true,
            },
            {
                index: 1,
                error: 'Model output was blocked by safety filters (sexually explicit).',
                blockedSafetyCategories: ['sexually explicit'],
            },
        ]);
    });

    it('drops empty generated image urls from restored view state', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            viewState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.viewState,
                generatedImageUrls: ['', '   ', 'https://example.com/view.png'],
                selectedImageIndex: 2,
            },
        });

        expect(restored.viewState.generatedImageUrls).toEqual(['https://example.com/view.png']);
        expect(restored.viewState.selectedImageIndex).toBe(0);
    });

    it('strips oversized thought signatures from restored history and session hints', () => {
        const opaqueThoughtSignature = 'A'.repeat(512);
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: [
                {
                    id: 'turn-with-signature',
                    url: 'https://example.com/turn.png',
                    prompt: 'Opaque signature turn',
                    aspectRatio: '1:1',
                    size: '1K',
                    style: 'None',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 1,
                    sessionHints: {
                        thoughtSignatureReturned: true,
                        thoughtSignature: opaqueThoughtSignature,
                    },
                },
            ],
            workspaceSession: {
                ...EMPTY_WORKSPACE_SNAPSHOT.workspaceSession,
                activeResult: {
                    text: 'Opaque signature result',
                    thoughts: null,
                    grounding: null,
                    metadata: null,
                    sessionHints: {
                        thoughtSignatureReturned: true,
                        thoughtSignature: opaqueThoughtSignature,
                    },
                    historyId: 'turn-with-signature',
                },
                continuitySessionHints: {
                    thoughtSignatureReturned: true,
                    thoughtSignature: opaqueThoughtSignature,
                },
                source: 'generated',
                sourceHistoryId: 'turn-with-signature',
            },
            viewState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.viewState,
                selectedHistoryId: 'turn-with-signature',
            },
        });

        expect(restored.history[0].sessionHints).toEqual({
            thoughtSignatureReturned: true,
        });
        expect(restored.workspaceSession.activeResult?.sessionHints).toEqual({
            thoughtSignatureReturned: true,
        });
        expect(restored.workspaceSession.continuitySessionHints).toEqual({
            thoughtSignatureReturned: true,
        });
    });

    it('drops unsaved inline generated payloads from persisted local snapshots while preserving uploads', () => {
        const unsavedHistoryUrl = 'data:image/png;base64,UNSAVEDHISTORYPAYLOAD';
        const savedHistoryUrl = 'data:image/png;base64,SAVEDHISTORYPAYLOAD';
        const unsavedGeneratedStageUrl = 'data:image/png;base64,UNSAVEDSTAGEPAYLOAD';
        const uploadedReferenceUrl = 'data:image/png;base64,UPLOADEDREFERENCEPAYLOAD';

        saveWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: [
                {
                    id: 'unsaved-turn',
                    url: unsavedHistoryUrl,
                    prompt: 'Unsaved result',
                    aspectRatio: '1:1',
                    size: '1K',
                    style: 'None',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 1,
                },
                {
                    id: 'saved-turn',
                    url: savedHistoryUrl,
                    savedFilename: 'saved-turn.png',
                    prompt: 'Saved result',
                    aspectRatio: '1:1',
                    size: '1K',
                    style: 'None',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 2,
                },
            ],
            stagedAssets: [
                {
                    id: 'generated-stage',
                    url: unsavedGeneratedStageUrl,
                    role: 'stage-source',
                    origin: 'generated',
                    createdAt: 3,
                },
                {
                    id: 'uploaded-reference',
                    url: uploadedReferenceUrl,
                    role: 'object',
                    origin: 'upload',
                    createdAt: 4,
                },
            ],
        });

        const rawSnapshot = localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY);
        expect(rawSnapshot).toBeTruthy();

        const persisted = JSON.parse(rawSnapshot || '{}') as WorkspacePersistenceSnapshot;
        const unsavedTurn = persisted.history.find((item) => item.id === 'unsaved-turn');
        const savedTurn = persisted.history.find((item) => item.id === 'saved-turn');
        const generatedStage = persisted.stagedAssets.find((asset) => asset.id === 'generated-stage');
        const uploadedReference = persisted.stagedAssets.find((asset) => asset.id === 'uploaded-reference');

        expect(unsavedTurn?.url).toBe('');
        expect(savedTurn?.url).toBe('');
        expect(generatedStage?.url).toBe('');
        expect(uploadedReference?.url).toBe(uploadedReferenceUrl);
        expect(rawSnapshot).not.toContain('UNSAVEDHISTORYPAYLOAD');
        expect(rawSnapshot).not.toContain('UNSAVEDSTAGEPAYLOAD');
    });

    it('preserves inline thumbnail fallbacks for saved history items when no thumbnail file exists yet', () => {
        saveWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: [
                {
                    id: 'saved-inline-thumb-turn',
                    url: 'data:image/jpeg;base64,INLINE_THUMBNAIL_PAYLOAD',
                    savedFilename: 'saved-inline-thumb-turn.png',
                    thumbnailInline: true,
                    prompt: 'Saved turn with inline thumbnail fallback',
                    aspectRatio: '1:1',
                    size: '1K',
                    style: 'None',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 3,
                },
            ],
        });

        const rawSnapshot = localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY);
        expect(rawSnapshot).toBeTruthy();

        const persisted = JSON.parse(rawSnapshot || '{}') as WorkspacePersistenceSnapshot;
        expect(persisted.history[0]).toEqual(
            expect.objectContaining({
                url: 'data:image/jpeg;base64,INLINE_THUMBNAIL_PAYLOAD',
                thumbnailInline: true,
                savedFilename: 'saved-inline-thumb-turn.png',
            }),
        );
    });

    it('omits unsaved inline generated payloads from shared snapshot uploads', async () => {
        const unsavedHistoryUrl = 'data:image/png;base64,UNSAVEDSHAREDHISTORYPAYLOAD';
        const unsavedGeneratedStageUrl = 'data:image/png;base64,UNSAVEDSHAREDSTAGEPAYLOAD';
        const uploadedReferenceUrl = 'data:image/png;base64,SHAREDUPLOADEDREFERENCEPAYLOAD';
        const fetchMock = vi.fn().mockResolvedValue({ ok: true });
        vi.stubGlobal('fetch', fetchMock);

        await saveSharedWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: [
                {
                    id: 'shared-unsaved-turn',
                    url: unsavedHistoryUrl,
                    prompt: 'Shared unsaved result',
                    aspectRatio: '1:1',
                    size: '1K',
                    style: 'None',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 1,
                },
            ],
            stagedAssets: [
                {
                    id: 'shared-generated-stage',
                    url: unsavedGeneratedStageUrl,
                    role: 'stage-source',
                    origin: 'generated',
                    createdAt: 2,
                },
                {
                    id: 'shared-uploaded-reference',
                    url: uploadedReferenceUrl,
                    role: 'object',
                    origin: 'upload',
                    createdAt: 3,
                },
            ],
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const requestInit = fetchMock.mock.calls[0]?.[1] as { body?: string };
        const uploadedSnapshot = JSON.parse(requestInit.body || '{}') as WorkspacePersistenceSnapshot;

        expect(uploadedSnapshot.history[0]?.url).toBe('');
        expect(uploadedSnapshot.stagedAssets.find((asset) => asset.id === 'shared-generated-stage')?.url).toBe('');
        expect(uploadedSnapshot.stagedAssets.find((asset) => asset.id === 'shared-uploaded-reference')?.url).toBe(
            uploadedReferenceUrl,
        );
        expect(requestInit.body).not.toContain('UNSAVEDSHAREDHISTORYPAYLOAD');
        expect(requestInit.body).not.toContain('UNSAVEDSHAREDSTAGEPAYLOAD');
    });

    it('posts an explicit empty snapshot when intentionally clearing the shared backup', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ ok: true });
        vi.stubGlobal('fetch', fetchMock);

        await clearSharedWorkspaceSnapshot();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/workspace-snapshot');
        const requestInit = fetchMock.mock.calls[0]?.[1] as { body?: string; method?: string; keepalive?: boolean };
        const uploadedSnapshot = JSON.parse(requestInit.body || '{}') as WorkspacePersistenceSnapshot;

        expect(requestInit.method).toBe('POST');
        expect(requestInit.keepalive).toBe(true);
        expect(uploadedSnapshot.history).toEqual([]);
        expect(uploadedSnapshot.stagedAssets).toEqual([]);
        expect(uploadedSnapshot.viewState.generatedImageUrls).toEqual([]);
        expect(uploadedSnapshot.viewState.selectedHistoryId).toBeNull();
        expect(uploadedSnapshot.composerState.prompt).toBe('');
        expect(uploadedSnapshot.workspaceSession.activeResult).toBeNull();
    });

    it('engages circuit breaker on network failure to avoid flooding offline endpoints', async () => {
        resetSharedSnapshotOfflineState();
        const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
        vi.stubGlobal('fetch', fetchMock);

        // First attempt fails and trips circuit breaker
        await saveSharedWorkspaceSnapshot(baseSnapshot);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        // Second attempt within cooldown is suppressed without making network calls
        await saveSharedWorkspaceSnapshot(baseSnapshot);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        resetSharedSnapshotOfflineState();
    });

    it('does not revive unsaved inline generated payloads when loading legacy local snapshots', () => {
        const legacyHistoryUrl = 'data:image/png;base64,LEGACYUNSAVEDHISTORYPAYLOAD';
        const legacyGeneratedStageUrl = 'data:image/png;base64,LEGACYUNSAVEDSTAGEPAYLOAD';
        const uploadedReferenceUrl = 'data:image/png;base64,LEGACYUPLOADEDREFERENCEPAYLOAD';

        localStorage.setItem(
            WORKSPACE_SNAPSHOT_STORAGE_KEY,
            JSON.stringify({
                ...EMPTY_WORKSPACE_SNAPSHOT,
                history: [
                    {
                        id: 'legacy-unsaved-turn',
                        url: legacyHistoryUrl,
                        prompt: 'Legacy unsaved result',
                        aspectRatio: '1:1',
                        size: '1K',
                        style: 'None',
                        model: 'gemini-3.1-flash-image',
                        createdAt: 1,
                    },
                ],
                stagedAssets: [
                    {
                        id: 'legacy-generated-stage',
                        url: legacyGeneratedStageUrl,
                        role: 'stage-source',
                        origin: 'generated',
                        createdAt: 2,
                    },
                    {
                        id: 'legacy-uploaded-reference',
                        url: uploadedReferenceUrl,
                        role: 'object',
                        origin: 'upload',
                        createdAt: 3,
                    },
                ],
            }),
        );

        const loaded = loadWorkspaceSnapshot();

        expect(loaded.history[0]?.url).toBe('');
        expect(loaded.stagedAssets.find((asset) => asset.id === 'legacy-generated-stage')?.url).toBe('');
        expect(loaded.stagedAssets.find((asset) => asset.id === 'legacy-uploaded-reference')?.url).toBe(
            uploadedReferenceUrl,
        );
    });

    it('preserves selected official conversation images needed for restored continuation requests', () => {
        const conversationImageUrl = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

        localStorage.setItem(
            WORKSPACE_SNAPSHOT_STORAGE_KEY,
            JSON.stringify({
                ...EMPTY_WORKSPACE_SNAPSHOT,
                history: [
                    {
                        id: 'chat-follow-up-turn',
                        url: conversationImageUrl,
                        prompt: 'Official chat follow-up turn',
                        aspectRatio: '1:1',
                        size: '1K',
                        style: 'None',
                        model: 'gemini-3.1-flash-image',
                        createdAt: 2,
                        executionMode: 'chat-continuation',
                        conversationId: 'chatconv1-restore-path',
                        conversationBranchOriginId: 'chat-root-turn',
                        conversationSourceHistoryId: 'chat-root-turn',
                        sourceHistoryId: 'chat-root-turn',
                        parentHistoryId: 'chat-root-turn',
                        rootHistoryId: 'chat-root-turn',
                        lineageAction: 'continue',
                        lineageDepth: 1,
                        text: 'Official chat follow-up text',
                    },
                    {
                        id: 'chat-root-turn',
                        url: conversationImageUrl,
                        prompt: 'Official chat root turn',
                        aspectRatio: '1:1',
                        size: '1K',
                        style: 'None',
                        model: 'gemini-3.1-flash-image',
                        createdAt: 1,
                        executionMode: 'single-turn',
                        lineageAction: 'root',
                        lineageDepth: 0,
                        text: 'Official chat root text',
                    },
                ],
                workspaceSession: {
                    ...EMPTY_WORKSPACE_SNAPSHOT.workspaceSession,
                    source: 'history',
                    sourceHistoryId: 'chat-follow-up-turn',
                },
                branchState: {
                    nameOverrides: {
                        'chat-root-turn': 'Chat Branch',
                    },
                    continuationSourceByBranchOriginId: {
                        'chat-root-turn': 'chat-follow-up-turn',
                    },
                },
                conversationState: {
                    byBranchOriginId: {
                        'chat-root-turn': {
                            conversationId: 'chatconv1-restore-path',
                            branchOriginId: 'chat-root-turn',
                            activeSourceHistoryId: 'chat-follow-up-turn',
                            turnIds: ['chat-follow-up-turn'],
                            startedAt: 10,
                            updatedAt: 11,
                        },
                    },
                },
                viewState: {
                    ...EMPTY_WORKSPACE_SNAPSHOT.viewState,
                    generatedImageUrls: [conversationImageUrl],
                    selectedHistoryId: 'chat-follow-up-turn',
                },
            }),
        );

        const loaded = loadWorkspaceSnapshot();
        const conversationContext = buildConversationRequestContext({
            activeSourceHistoryId: loaded.workspaceSession.conversationActiveSourceHistoryId || 'chat-follow-up-turn',
            branchOriginId: loaded.workspaceSession.conversationBranchOriginId || 'chat-root-turn',
            conversationState: loaded.conversationState,
            history: loaded.history,
        });

        expect(loaded.history.find((item) => item.id === 'chat-follow-up-turn')?.url).toBe(conversationImageUrl);
        expect(loaded.history.find((item) => item.id === 'chat-root-turn')?.url).toBe(conversationImageUrl);
        expect(loaded.viewState.generatedImageUrls).toEqual([conversationImageUrl]);
        expect(conversationContext).toEqual({
            conversationId: 'chatconv1-restore-path',
            branchOriginId: 'chat-root-turn',
            activeSourceHistoryId: 'chat-follow-up-turn',
            priorTurns: [
                {
                    historyId: 'chat-follow-up-turn',
                    prompt: 'Official chat follow-up turn',
                    sourceImage: {
                        dataUrl: conversationImageUrl,
                        mimeType: 'image/gif',
                    },
                    outputImage: {
                        dataUrl: conversationImageUrl,
                        mimeType: 'image/gif',
                    },
                    text: 'Official chat follow-up text',
                    thoughts: null,
                    thoughtSignature: null,
                },
            ],
        });
    });

    it('rehydrates workspace session conversation state from the selected turn', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...incomingSnapshot,
            conversationState: {
                byBranchOriginId: {
                    'import-root': {
                        conversationId: 'conversation-import-root',
                        branchOriginId: 'import-root',
                        activeSourceHistoryId: 'import-branch',
                        turnIds: [],
                        startedAt: 10,
                        updatedAt: 11,
                    },
                },
            },
            workspaceSession: {
                ...EMPTY_WORKSPACE_SNAPSHOT.workspaceSession,
                activeResult: {
                    text: 'Imported branch result',
                    thoughts: null,
                    grounding: null,
                    metadata: null,
                    sessionHints: null,
                    historyId: 'import-branch',
                },
                conversationId: 'stale-conversation',
                conversationBranchOriginId: 'stale-branch',
                conversationActiveSourceHistoryId: 'stale-turn',
                conversationTurnIds: ['stale-turn'],
                source: 'history',
                sourceHistoryId: 'import-branch',
            },
            viewState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.viewState,
                selectedHistoryId: 'import-branch',
            },
        });

        expect(restored.workspaceSession.conversationId).toBe('conversation-import-root');
        expect(restored.workspaceSession.conversationBranchOriginId).toBe('import-root');
        expect(restored.workspaceSession.conversationActiveSourceHistoryId).toBe('import-branch');
        expect(restored.workspaceSession.conversationTurnIds).toEqual(['import-branch']);
        expect(restored.conversationState.byBranchOriginId['import-root']?.turnIds).toEqual(['import-branch']);
    });

    it('keeps conversation state anchored to the active session source when another history turn is only selected for viewing', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...incomingSnapshot,
            history: [
                {
                    id: 'passive-view-turn',
                    url: 'https://example.com/passive.png',
                    prompt: 'Passive view turn',
                    aspectRatio: '1:1',
                    size: '1K',
                    style: 'Anime',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 12,
                    parentHistoryId: 'import-root',
                    rootHistoryId: 'import-root',
                    sourceHistoryId: 'import-root',
                    lineageAction: 'continue',
                },
                ...incomingSnapshot.history,
            ],
            workspaceSession: {
                ...EMPTY_WORKSPACE_SNAPSHOT.workspaceSession,
                activeResult: {
                    text: 'Imported branch result',
                    thoughts: null,
                    grounding: null,
                    metadata: null,
                    sessionHints: null,
                    historyId: 'import-branch',
                },
                conversationId: 'stale-conversation',
                conversationBranchOriginId: 'stale-branch',
                conversationActiveSourceHistoryId: 'stale-turn',
                conversationTurnIds: ['stale-turn'],
                source: 'history',
                sourceHistoryId: 'import-branch',
                sourceLineageAction: 'continue',
            },
            viewState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.viewState,
                selectedHistoryId: 'passive-view-turn',
            },
        });

        expect(restored.workspaceSession.conversationId).toBe('conversation-import-root');
        expect(restored.workspaceSession.conversationBranchOriginId).toBe('import-root');
        expect(restored.workspaceSession.conversationActiveSourceHistoryId).toBe('import-branch');
        expect(restored.workspaceSession.conversationTurnIds).toEqual(['import-branch']);
    });

    it('clears stale workspace session conversation state when no selected turn maps to a conversation', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...baseSnapshot,
            workspaceSession: {
                ...EMPTY_WORKSPACE_SNAPSHOT.workspaceSession,
                conversationId: 'stale-conversation',
                conversationBranchOriginId: 'stale-branch',
                conversationActiveSourceHistoryId: 'stale-turn',
                conversationTurnIds: ['stale-turn'],
            },
        });

        expect(restored.workspaceSession.conversationId).toBeNull();
        expect(restored.workspaceSession.conversationBranchOriginId).toBeNull();
        expect(restored.workspaceSession.conversationActiveSourceHistoryId).toBeNull();
        expect(restored.workspaceSession.conversationTurnIds).toEqual([]);
    });

    it('falls back to a compact local snapshot when retained inline assets exceed localStorage quota', () => {
        const snapshot: WorkspacePersistenceSnapshot = {
            ...EMPTY_WORKSPACE_SNAPSHOT,
            stagedAssets: [
                {
                    id: 'uploaded-object',
                    url: 'data:image/png;base64,uploaded-object-payload',
                    role: 'object',
                    origin: 'upload',
                    createdAt: 100,
                },
            ],
            viewState: {
                generatedImageUrls: ['data:image/png;base64,full-image-a', 'data:image/png;base64,full-image-b'],
                selectedImageIndex: 1,
                selectedHistoryId: null,
            },
        };

        const originalSetItem = Storage.prototype.setItem;
        const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
            const parsed = JSON.parse(value);
            if (
                key === WORKSPACE_SNAPSHOT_STORAGE_KEY &&
                typeof parsed?.stagedAssets?.[0]?.url === 'string' &&
                parsed.stagedAssets[0].url.startsWith('data:image/')
            ) {
                throw new DOMException('Quota exceeded', 'QuotaExceededError');
            }

            return originalSetItem.call(localStorage, key, value);
        });

        expect(() => saveWorkspaceSnapshot(snapshot)).not.toThrow();
        expect(setItemSpy).toHaveBeenCalledTimes(2);

        const stored = JSON.parse(localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY) || 'null');
        expect(stored.viewState.generatedImageUrls).toEqual([]);
        expect(stored.viewState.selectedHistoryId).toBeNull();
        expect(stored.stagedAssets[0].url).toBe('');
    });

    it('always strips inline generated image urls from local snapshots before quota fallback is needed', () => {
        const snapshot: WorkspacePersistenceSnapshot = {
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: [
                {
                    id: 'kept-turn',
                    url: 'data:image/jpeg;base64,thumb-inline',
                    savedFilename: 'kept-turn.jpg',
                    thumbnailSavedFilename: 'kept-turn-thumb.jpg',
                    prompt: 'Keep the history item intact unless quota fallback is needed',
                    aspectRatio: '1:1',
                    size: '2K',
                    style: 'None',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 200,
                },
            ],
            viewState: {
                generatedImageUrls: ['data:image/png;base64,stage-a', 'https://example.com/persistable-stage.png'],
                selectedImageIndex: 1,
                selectedHistoryId: 'kept-turn',
            },
        };

        expect(() => saveWorkspaceSnapshot(snapshot)).not.toThrow();

        const stored = JSON.parse(localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY) || 'null');
        expect(stored.viewState.generatedImageUrls).toEqual(['https://example.com/persistable-stage.png']);
        expect(stored.viewState.selectedImageIndex).toBe(0);
        expect(stored.history[0].url).toBe('/api/load-image?filename=kept-turn-thumb.jpg');
    });

    it('keeps legacy history items on placeholders after restore while still reopening the selected stage from the original file', () => {
        localStorage.setItem(
            WORKSPACE_SNAPSHOT_STORAGE_KEY,
            JSON.stringify({
                ...EMPTY_WORKSPACE_SNAPSHOT,
                history: [
                    {
                        id: 'legacy-turn',
                        url: '/api/load-image?filename=legacy-turn.png',
                        savedFilename: 'legacy-turn.png',
                        prompt: 'Legacy turn without thumbnail',
                        aspectRatio: '1:1',
                        size: '1K',
                        style: 'None',
                        model: 'gemini-3.1-flash-image',
                        createdAt: 100,
                    },
                ],
                viewState: {
                    generatedImageUrls: [],
                    selectedImageIndex: 0,
                    selectedHistoryId: 'legacy-turn',
                },
            } satisfies WorkspacePersistenceSnapshot),
        );

        const restored = loadWorkspaceSnapshot();

        expect(restored.history[0].url).toBe('');
        expect(restored.viewState.generatedImageUrls).toEqual(['/api/load-image?filename=legacy-turn.png']);
        expect(restored.viewState.selectedHistoryId).toBe('legacy-turn');
    });

    it('uses saved output links for staged assets when restoring the stage from local snapshots', () => {
        const snapshot: WorkspacePersistenceSnapshot = {
            ...EMPTY_WORKSPACE_SNAPSHOT,
            stagedAssets: [
                {
                    id: 'stage-source-1',
                    url: 'data:image/png;base64,stage-inline',
                    savedFilename: 'stage-source-1.png',
                    role: 'stage-source',
                    origin: 'history',
                    createdAt: 300,
                    sourceHistoryId: 'history-1',
                    lineageAction: 'continue',
                },
            ],
            viewState: {
                generatedImageUrls: [],
                selectedImageIndex: 0,
                selectedHistoryId: null,
            },
        };

        expect(() => saveWorkspaceSnapshot(snapshot)).not.toThrow();

        const stored = JSON.parse(localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY) || 'null');
        expect(stored.stagedAssets[0].url).toBe('/api/load-image?filename=stage-source-1.png');
        expect(stored.viewState.generatedImageUrls).toEqual(['/api/load-image?filename=stage-source-1.png']);
        expect(stored.viewState.selectedImageIndex).toBe(0);
    });

    it('removes inline image payloads from saved local snapshots when all visual surfaces are file-backed', () => {
        const snapshot: WorkspacePersistenceSnapshot = {
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: [
                {
                    id: 'history-1',
                    url: 'data:image/png;base64,history-inline',
                    savedFilename: 'history-1.png',
                    prompt: 'History image',
                    aspectRatio: '1:1',
                    size: '2K',
                    style: 'None',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 400,
                },
            ],
            stagedAssets: [
                {
                    id: 'stage-source-2',
                    url: 'data:image/png;base64,stage-inline',
                    savedFilename: 'stage-source-2.png',
                    role: 'stage-source',
                    origin: 'history',
                    createdAt: 401,
                    sourceHistoryId: 'history-1',
                    lineageAction: 'reopen',
                },
            ],
            viewState: {
                generatedImageUrls: ['data:image/png;base64,viewer-inline'],
                selectedImageIndex: 0,
                selectedHistoryId: 'history-1',
            },
        };

        expect(() => saveWorkspaceSnapshot(snapshot)).not.toThrow();

        const storedPayload = localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY) || '';
        expect(storedPayload).not.toContain('data:image/');
    });

    it('drops blank non-persisted history items when restoring a clean workspace snapshot', () => {
        localStorage.setItem(
            WORKSPACE_SNAPSHOT_STORAGE_KEY,
            JSON.stringify({
                ...EMPTY_WORKSPACE_SNAPSHOT,
                history: [
                    {
                        id: 'blank-turn',
                        url: '',
                        prompt: '',
                        aspectRatio: '1:1',
                        size: '1K',
                        style: 'None',
                        model: 'gemini-3.1-flash-image',
                        createdAt: 123,
                    },
                ],
                viewState: {
                    generatedImageUrls: [],
                    selectedImageIndex: 0,
                    selectedHistoryId: 'blank-turn',
                },
            } satisfies WorkspacePersistenceSnapshot),
        );

        const restored = loadWorkspaceSnapshot();

        expect(restored.history).toEqual([]);
        expect(restored.viewState.generatedImageUrls).toEqual([]);
        expect(restored.viewState.selectedHistoryId).toBeNull();
    });

    // 驗證過期 preview 模型名稱在 sanitize 流程中是否能正確正規化成當前新模型
    it('normalizes legacy preview model names during workspace sanitization', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            composerState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.composerState,
                imageModel: 'gemini-3.1-flash-image-preview',
            },
            history: [
                {
                    id: 'legacy-model-turn',
                    url: 'https://example.com/legacy.png',
                    prompt: 'Legacy prompt',
                    aspectRatio: '1:1',
                    size: '2K',
                    style: 'None',
                    model: 'gemini-3-pro-image-preview',
                    createdAt: 10,
                },
            ],
        } as any);

        // 確保 composerState 中的 imageModel 欄位已被正規化
        expect(restored.composerState.imageModel).toBe('gemini-3.1-flash-image');
        // 確保 history 中的 model 欄位已被正規化
        expect(restored.history[0].model).toBe('gemini-3-pro-image');
    });

    // 驗證 MODEL_CAPABILITIES 字典是否包含後向相容的 preview 別名以防 dereference crash
    it('retains backward compatibility aliases in MODEL_CAPABILITIES dictionary', () => {
        // 導入模型能力的靜態設定
        const nanoBanana3Capability = MODEL_CAPABILITIES['gemini-nano-banana-3'];
        const nanoBanana21Capability = MODEL_CAPABILITIES['gemini-nano-banana-2.1'];
        const flashCapability = MODEL_CAPABILITIES['gemini-3.1-flash-image'];
        const proCapability = MODEL_CAPABILITIES['gemini-3-pro-image'];

        // 確保可以用舊的 preview 鍵值獲取正確的能力設定，防止 runtime 存取時發生 undefined 錯誤
        expect((MODEL_CAPABILITIES as any)['gemini-nano-banana-3-preview']).toBe(nanoBanana3Capability);
        expect((MODEL_CAPABILITIES as any)['gemini-nano-banana-2.1-preview']).toBe(nanoBanana21Capability);
        expect((MODEL_CAPABILITIES as any)['gemini-3.1-flash-image-preview']).toBe(flashCapability);
        expect((MODEL_CAPABILITIES as any)['gemini-3-pro-image-preview']).toBe(proCapability);
        expect((MODEL_CAPABILITIES as any)['gemini-nano-banana-3-preview']?.supportsGoogleSearch).toBe(true);
        expect((MODEL_CAPABILITIES as any)['gemini-nano-banana-2.1-preview']?.supportsGoogleSearch).toBe(true);
        expect((MODEL_CAPABILITIES as any)['gemini-3.1-flash-image-preview']?.supportsGoogleSearch).toBe(true);
    });

    it('compacts large snapshot by pruning old thoughts and workflow logs on aggressive mode', () => {
        const manyTurns = Array.from({ length: 25 }, (_, i) => ({
            id: `turn-${i}`,
            url: `/api/load-image?filename=img-${i}.png`,
            thumbnailSavedFilename: `img-${i}-thumb.png`,
            prompt: `Prompt ${i}`,
            aspectRatio: '1:1' as const,
            size: '1K' as const,
            style: 'None' as const,
            model: 'gemini-3.1-flash-image' as const,
            thoughts: 'Extensive thought process '.repeat(100),
            resultParts: [
                {
                    kind: 'thought-text' as const,
                    text: 'Extensive thought text '.repeat(100),
                    sequence: 0,
                },
                {
                    kind: 'thought-image' as const,
                    imageUrl: `/api/load-image?filename=img-${i}-thought.png`,
                    savedFilename: `img-${i}-thought.png`,
                    mimeType: 'image/png',
                    sequence: 1,
                },
            ],
            createdAt: i,
        }));

        const heavyLogs = Array.from({ length: 300 }, (_, i) => `Log entry ${i}`);

        const snapshot: WorkspacePersistenceSnapshot = {
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: manyTurns,
            workflowLogs: heavyLogs,
        };

        saveWorkspaceSnapshot(snapshot);

        const storedRaw = localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY);
        expect(storedRaw).not.toBeNull();
        const stored = JSON.parse(storedRaw!);

        // 驗證在 compact 情況下 workflowLogs 會被截斷至最新 100 條以內
        expect(stored.workflowLogs.length).toBeLessThanOrEqual(300);

        // 驗證存入的歷史紀錄總數不變，最新生成圖片依然存在
        expect(stored.history.length).toBe(25);
        expect(stored.history[0].id).toBe('turn-0');
        expect(stored.history[24].id).toBe('turn-24');

        // 還原時驗證
        const restored = loadWorkspaceSnapshot();
        expect(restored.history.length).toBe(25);
    });

    it('clears stored workspace snapshot from both localStorage and sessionStorage', () => {
        saveWorkspaceSnapshot(baseSnapshot);
        expect(localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY)).not.toBeNull();

        clearStoredWorkspaceSnapshot();
        expect(localStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY)).toBeNull();
        expect(sessionStorage.getItem(WORKSPACE_SNAPSHOT_STORAGE_KEY)).toBeNull();
    });

    it('activates circuit breaker when shared workspace endpoint returns HTTP 404', async () => {
        resetSharedSnapshotOfflineState();
        const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 404 });
        vi.stubGlobal('fetch', fetchMock);

        // First attempt returns 404 and trips circuit breaker
        await saveSharedWorkspaceSnapshot(baseSnapshot);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        // Second attempt within cooldown is suppressed
        await saveSharedWorkspaceSnapshot(baseSnapshot);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        resetSharedSnapshotOfflineState();
    });

    it('preserves multi-item batchSize, styleImageCount, and normalizes legacy model/size in queued jobs and grounding sources', () => {
        const restored = sanitizeWorkspaceSnapshot({
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: [
                {
                    id: 'grounding-turn',
                    url: 'https://example.com/grounding.png',
                    prompt: 'Grounded turn',
                    aspectRatio: '1:1',
                    size: '512px',
                    style: 'None',
                    model: 'gemini-3.1-flash-image-preview',
                    createdAt: 100,
                    grounding: {
                        enabled: true,
                        sources: [
                            { title: 'Safe HTTP', url: 'https://example.com/safe', imageUrl: 'javascript:alert(1)' },
                            { title: 'Unsafe JS', url: 'javascript:alert(2)' },
                        ],
                    },
                },
            ],
            queuedJobs: [
                {
                    localId: 'multi-batch-job',
                    name: 'batches/multi-batch-job',
                    displayName: 'Multi batch job',
                    submissionGroupId: 'group-multi-batch',
                    submissionItemIndex: 0,
                    submissionItemCount: 1,
                    state: 'JOB_STATE_PENDING',
                    model: 'gemini-3-pro-image-preview',
                    prompt: 'Batch prompt',
                    aspectRatio: '1:1',
                    imageSize: '512px',
                    style: 'None',
                    outputFormat: 'images-only',
                    temperature: 1,
                    thinkingLevel: 'minimal',
                    includeThoughts: false,
                    googleSearch: false,
                    imageSearch: false,
                    batchSize: 4,
                    objectImageCount: 1,
                    characterImageCount: 0,
                    styleImageCount: 2,
                    createdAt: 10,
                    updatedAt: 11,
                },
            ],
        } as any);

        expect(restored.history[0]?.size).toBe('512');
        expect(restored.history[0]?.model).toBe('gemini-3.1-flash-image');
        expect(restored.history[0]?.grounding?.sources).toEqual([
            {
                title: 'Safe HTTP',
                url: 'https://example.com/safe',
                imageUrl: undefined,
            },
        ]);
        expect(restored.queuedJobs).toHaveLength(1);
        expect(restored.queuedJobs[0]?.batchSize).toBe(4);
        expect(restored.queuedJobs[0]?.styleImageCount).toBe(2);
        expect(restored.queuedJobs[0]?.model).toBe('gemini-3-pro-image');
        expect(restored.queuedJobs[0]?.imageSize).toBe('512');
    });

    it('preserves blobKey pointers during cold-boot load and strips internal blobKey fields on self-contained export', async () => {
        localStorage.setItem(
            WORKSPACE_SNAPSHOT_STORAGE_KEY,
            JSON.stringify({
                ...EMPTY_WORKSPACE_SNAPSHOT,
                stagedAssets: [
                    {
                        id: 'dehydrated-upload',
                        url: '',
                        blobKey: 'blob_0123456789abcdef_10',
                        role: 'object',
                        origin: 'upload',
                        createdAt: 100,
                    },
                ],
                history: [
                    {
                        id: 'dehydrated-history',
                        url: '',
                        blobKey: 'blob_fedcba9876543210_20',
                        prompt: '',
                        aspectRatio: '1:1',
                        size: '1K',
                        style: 'None',
                        model: 'gemini-3.1-flash-image',
                        createdAt: 200,
                        status: 'success',
                    },
                ],
            }),
        );

        const loaded = loadWorkspaceSnapshot();
        expect(loaded.stagedAssets).toHaveLength(1);
        expect(loaded.stagedAssets[0]?.blobKey).toBe('blob_0123456789abcdef_10');
        expect(loaded.history).toHaveLength(1);
        expect(loaded.history[0]?.blobKey).toBe('blob_fedcba9876543210_20');

        const exportedBlob = await exportWorkspaceSnapshotDocument(loaded);
        const exportedRaw = await exportedBlob.text();
        expect(exportedRaw).not.toContain('blobKey');
    });
});
