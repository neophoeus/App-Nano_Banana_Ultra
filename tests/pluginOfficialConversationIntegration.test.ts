import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_WORKSPACE_SNAPSHOT } from '../utils/workspacePersistence';
import { WorkspacePersistenceSnapshot } from '../types';
import { clearPromptToolCongestionCooldowns } from '../plugins/utils/promptHelpers';

const ONE_BY_ONE_PNG_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRWQAAAAASUVORK5CYII=';
const tempDirs: string[] = [];

const chatSendMessageMock = vi.fn();
const chatCreateMock = vi.fn();
const generateContentMock = vi.fn();
const batchCreateMock = vi.fn();
const batchGetMock = vi.fn();
const batchCancelMock = vi.fn();
const batchCreateInlinedGenerateContentRequestMock = vi.fn();
const filesUploadMock = vi.fn();
const filesGetMock = vi.fn();
const filesDownloadMock = vi.fn();
const uploadedBatchManifestContents: string[] = [];

vi.mock('@google/genai/node', () => {
    class MockGoogleGenAI {
        constructor(_options: unknown) {}

        chats = {
            create: chatCreateMock,
        };

        batches = {
            create: batchCreateMock,
            get: batchGetMock,
            cancel: batchCancelMock,
            createInlinedGenerateContentRequest: batchCreateInlinedGenerateContentRequestMock,
        };

        files = {
            upload: filesUploadMock,
            get: filesGetMock,
            download: filesDownloadMock,
        };

        models = {
            generateContent: generateContentMock,
        };
    }

    return {
        GoogleGenAI: MockGoogleGenAI,
        HarmBlockThreshold: {
            OFF: 'OFF',
            BLOCK_NONE: 'BLOCK_NONE',
            BLOCK_ONLY_HIGH: 'BLOCK_ONLY_HIGH',
        },
        HarmCategory: {
            HARM_CATEGORY_HARASSMENT: 'harassment',
            HARM_CATEGORY_HATE_SPEECH: 'hate',
            HARM_CATEGORY_SEXUALLY_EXPLICIT: 'sexual',
            HARM_CATEGORY_DANGEROUS_CONTENT: 'danger',
        },
        Modality: { IMAGE: 'IMAGE', TEXT: 'TEXT' },
        ThinkingLevel: { MINIMAL: 'MINIMAL', LOW: 'LOW', MEDIUM: 'MEDIUM', HIGH: 'HIGH' },
        PartMediaResolutionLevel: {
            MEDIA_RESOLUTION_UNSPECIFIED: 'MEDIA_RESOLUTION_UNSPECIFIED',
            MEDIA_RESOLUTION_LOW: 'MEDIA_RESOLUTION_LOW',
            MEDIA_RESOLUTION_MEDIUM: 'MEDIA_RESOLUTION_MEDIUM',
            MEDIA_RESOLUTION_HIGH: 'MEDIA_RESOLUTION_HIGH',
            MEDIA_RESOLUTION_ULTRA_HIGH: 'MEDIA_RESOLUTION_ULTRA_HIGH',
        },
    };
});

type MiddlewareHandler = (req: any, res: any) => void | Promise<void>;

const buildRequest = ({
    body = '',
    method = 'POST',
    url = '/',
    headers,
}: {
    body?: string;
    method?: string;
    url?: string;
    headers?: Record<string, string>;
}) => {
    const chunks = body ? [body] : [];
    const request = Readable.from(chunks) as Readable & {
        method: string;
        url?: string;
        headers?: Record<string, string>;
    };
    request.method = method;
    request.url = url;
    request.headers = headers || { host: '127.0.0.1:22287' };
    return request;
};

const invokeJsonRoute = async (handler: MiddlewareHandler, body: unknown) => {
    const req = buildRequest({ body: JSON.stringify(body) });

    return await new Promise<{ status: number; body: any }>((resolve, reject) => {
        let status = 200;
        const res = {
            writeHead(nextStatus: number) {
                status = nextStatus;
            },
            end(payload: string) {
                try {
                    resolve({
                        status,
                        body: JSON.parse(payload),
                    });
                } catch (error) {
                    reject(error);
                }
            },
        };

        Promise.resolve(handler(req, res)).catch(reject);
    });
};

const invokeRawRoute = async (
    handler: MiddlewareHandler,
    body: string,
    options?: { method?: string; url?: string; headers?: Record<string, string> },
) => {
    const req = buildRequest({
        body,
        method: options?.method || 'POST',
        url: options?.url || '/',
        headers: options?.headers,
    });

    return await new Promise<{ status: number; body: any }>((resolve, reject) => {
        let status = 200;
        const res = {
            writeHead(nextStatus: number) {
                status = nextStatus;
            },
            end(payload: string) {
                try {
                    resolve({
                        status,
                        body: JSON.parse(payload),
                    });
                } catch (error) {
                    reject(error);
                }
            },
        };

        Promise.resolve(handler(req, res)).catch(reject);
    });
};

const invokeGetRoute = async (handler: MiddlewareHandler, url = '/') =>
    invokeRawRoute(handler, '', { method: 'GET', url });

describe('imageSavePlugin official conversation integration', () => {
    beforeEach(() => {
        clearPromptToolCongestionCooldowns();
        chatSendMessageMock.mockReset();
        chatCreateMock.mockReset();
        generateContentMock.mockReset();
        batchCreateMock.mockReset();
        batchGetMock.mockReset();
        batchCancelMock.mockReset();
        batchCreateInlinedGenerateContentRequestMock.mockReset();
        filesUploadMock.mockReset();
        filesGetMock.mockReset();
        filesDownloadMock.mockReset();
        uploadedBatchManifestContents.length = 0;

        chatSendMessageMock.mockResolvedValue({
            candidates: [
                {
                    content: {
                        parts: [
                            {
                                inlineData: {
                                    mimeType: 'image/png',
                                    data: 'AAA',
                                },
                            },
                            {
                                text: 'Follow-up response text',
                            },
                        ],
                    },
                },
            ],
            promptFeedback: {},
            usageMetadata: {
                promptTokenCount: 2240,
                candidatesTokenCount: 1290,
                thoughtsTokenCount: 310,
                totalTokenCount: 3840,
                cachedContentTokenCount: 0,
            },
        });
        chatCreateMock.mockReturnValue({
            sendMessage: chatSendMessageMock,
        });

        batchCreateInlinedGenerateContentRequestMock.mockImplementation(({ src }: { src?: Array<any> }) => ({
            body: {
                batch: {
                    inputConfig: {
                        requests: {
                            requests: (src || []).map((request) => ({
                                request: {
                                    contents: request.contents,
                                    generationConfig: request.config,
                                },
                            })),
                        },
                    },
                },
            },
        }));

        filesUploadMock.mockImplementation(
            async ({ file, config }: { file: string; config?: { mimeType?: string } }) => {
                const mimeType = config?.mimeType;
                if (mimeType === 'jsonl') {
                    uploadedBatchManifestContents.push(fs.readFileSync(file, 'utf8'));
                    return {
                        name: `files/batch-manifest-${uploadedBatchManifestContents.length}`,
                        mimeType: 'jsonl',
                        state: 'ACTIVE',
                    };
                }

                return {
                    name: `files/uploaded-image-${Date.now()}`,
                    uri: `https://example.com/uploaded/${path.basename(String(file))}`,
                    mimeType: mimeType || 'image/png',
                    state: 'ACTIVE',
                };
            },
        );
        filesGetMock.mockImplementation(async ({ name }: { name: string }) => ({
            name,
            uri: `https://example.com/files/${name.replace(/[^a-zA-Z0-9_-]+/g, '-')}`,
            mimeType: name.includes('manifest') ? 'jsonl' : 'image/png',
            state: 'ACTIVE',
        }));
        filesDownloadMock.mockImplementation(async ({ downloadPath }: { file: string; downloadPath: string }) => {
            fs.writeFileSync(
                downloadPath,
                JSON.stringify({
                    key: 'request-1',
                    response: {
                        candidates: [
                            {
                                content: {
                                    parts: [
                                        {
                                            inlineData: {
                                                mimeType: 'image/png',
                                                data: 'BBB',
                                            },
                                        },
                                        {
                                            text: 'Imported queued batch response',
                                        },
                                    ],
                                },
                            },
                        ],
                    },
                }),
                'utf8',
            );
        });

        batchCreateMock.mockResolvedValue({
            name: 'batches/test-job',
            displayName: 'Queued test job',
            model: 'gemini-3.1-flash-image',
            state: 'JOB_STATE_PENDING',
            createTime: '2025-01-01T00:00:00.000Z',
            updateTime: '2025-01-01T00:00:00.000Z',
        });
        batchGetMock.mockResolvedValue({
            name: 'batches/test-job',
            displayName: 'Queued test job',
            model: 'gemini-3.1-flash-image',
            state: 'JOB_STATE_SUCCEEDED',
            createTime: '2025-01-01T00:00:00.000Z',
            updateTime: '2025-01-01T00:05:00.000Z',
            startTime: '2025-01-01T00:01:00.000Z',
            endTime: '2025-01-01T00:05:00.000Z',
            dest: {
                fileName: 'files/batch-results',
            },
        });
    });

    afterEach(() => {
        clearPromptToolCongestionCooldowns();
        vi.clearAllMocks();
        while (tempDirs.length > 0) {
            const dir = tempDirs.pop();
            if (dir) {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        }
    });

    it('uses official chat history when a restored conversation continuation request reaches the backend route', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;
        expect(configureServer).toBeTypeOf('function');

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const generateHandler = handlers.get('/api/images/generate');
        expect(generateHandler).toBeTruthy();

        const response = await invokeJsonRoute(generateHandler!, {
            prompt: 'Continue the restored official conversation',
            model: 'gemini-3.1-flash-image',
            aspectRatio: '1:1',
            imageSize: '1K',
            outputFormat: 'images-only',
            temperature: 1,
            thinkingLevel: 'minimal',
            includeThoughts: true,
            googleSearch: false,
            imageSearch: false,
            executionMode: 'chat-continuation',
            conversationContext: {
                conversationId: 'chatconv1-restore-path',
                branchOriginId: 'chat-root-turn',
                activeSourceHistoryId: 'chat-follow-up-turn',
                priorTurns: [
                    {
                        historyId: 'chat-follow-up-turn',
                        prompt: 'Official chat follow-up turn',
                        sourceImage: {
                            dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
                            mimeType: 'image/gif',
                        },
                        outputImage: {
                            dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
                            mimeType: 'image/gif',
                        },
                        text: 'Official chat follow-up text',
                        thoughts: null,
                        thoughtSignature: 'sig-1',
                    },
                ],
            },
        });

        expect(chatCreateMock).toHaveBeenCalledTimes(1);
        expect(chatCreateMock).toHaveBeenCalledWith(
            expect.objectContaining({
                model: 'gemini-3.1-flash-image',
                history: [
                    {
                        role: 'user',
                        parts: [
                            {
                                inlineData: {
                                    mimeType: 'image/gif',
                                    data: 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
                                },
                                mediaResolution: {
                                    level: 'MEDIA_RESOLUTION_HIGH',
                                },
                            },
                            { text: 'Official chat follow-up turn' },
                        ],
                    },
                    {
                        role: 'model',
                        parts: [
                            {
                                inlineData: {
                                    mimeType: 'image/gif',
                                    data: 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
                                },
                                thoughtSignature: 'sig-1',
                            },
                            { text: 'Official chat follow-up text' },
                        ],
                    },
                ],
            }),
        );
        expect(chatSendMessageMock).toHaveBeenCalledTimes(1);
        expect(chatSendMessageMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: [{ text: 'Continue the restored official conversation' }],
            }),
        );

        expect(response.status).toBe(200);
        expect(response.body.conversation).toEqual({
            used: true,
            conversationId: 'chatconv1-restore-path',
            branchOriginId: 'chat-root-turn',
            activeSourceHistoryId: 'chat-follow-up-turn',
            priorTurnCount: 1,
            historyLength: 4,
        });
        expect(response.body.sessionHints.officialConversationUsed).toBe(true);
        expect(response.body.imageUrl).toBe('data:image/png;base64,AAA');
    });

    it('deduplicates redundant editingInput matching previous turn model output when prompt does not cite [Edit_1]', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const generateHandler = handlers.get('/api/images/generate');
        expect(generateHandler).toBeTruthy();

        const response = await invokeJsonRoute(generateHandler!, {
            prompt: 'Make the character eyes glow brighter',
            editingInput: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
            model: 'gemini-3.1-flash-image',
            executionMode: 'chat-continuation',
            conversationContext: {
                conversationId: 'chatconv-dedupe',
                branchOriginId: 'chat-root',
                activeSourceHistoryId: 'turn-1',
                priorTurns: [
                    {
                        historyId: 'turn-1',
                        prompt: 'First turn',
                        sourceImage: {
                            dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
                            mimeType: 'image/gif',
                        },
                        outputImage: {
                            dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
                            mimeType: 'image/gif',
                        },
                        text: 'Turn 1 done',
                        thoughts: null,
                        thoughtSignature: 'sig-1',
                    },
                ],
            },
        });

        expect(response.status).toBe(200);
        expect(response.body.sessionHints.deduplicatedCurrentEditInput).toBe(true);
        expect(chatSendMessageMock).toHaveBeenLastCalledWith(
            expect.objectContaining({
                message: [{ text: 'Make the character eyes glow brighter' }],
            }),
        );
    });

    it('preserves editingInput even if matching previous turn output when prompt explicitly references [Edit_1]', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const generateHandler = handlers.get('/api/images/generate');
        expect(generateHandler).toBeTruthy();

        const response = await invokeJsonRoute(generateHandler!, {
            prompt: 'Modify [Edit_1] to add golden wings',
            editingInput: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
            model: 'gemini-3.1-flash-image',
            executionMode: 'chat-continuation',
            conversationContext: {
                conversationId: 'chatconv-explicit-edit',
                branchOriginId: 'chat-root',
                activeSourceHistoryId: 'turn-1',
                priorTurns: [
                    {
                        historyId: 'turn-1',
                        prompt: 'First turn',
                        sourceImage: {
                            dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
                            mimeType: 'image/gif',
                        },
                        outputImage: {
                            dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
                            mimeType: 'image/gif',
                        },
                        text: 'Turn 1 done',
                        thoughts: null,
                        thoughtSignature: 'sig-1',
                    },
                ],
            },
        });

        expect(response.status).toBe(200);
        expect(response.body.sessionHints.deduplicatedCurrentEditInput).toBe(false);
        expect(chatSendMessageMock).toHaveBeenLastCalledWith(
            expect.objectContaining({
                message: [
                    { text: '[Edit_1]' },
                    {
                        inlineData: {
                            mimeType: 'image/gif',
                            data: 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
                        },
                        mediaResolution: {
                            level: 'MEDIA_RESOLUTION_HIGH',
                        },
                    },
                    { text: 'Modify [Edit_1] to add golden wings' },
                ],
            }),
        );
    });

    it('creates and imports official queued batch jobs through the backend routes', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const createHandler = handlers.get('/api/batches/create');
        const importHandler = handlers.get('/api/batches/import');

        expect(createHandler).toBeTruthy();
        expect(importHandler).toBeTruthy();

        const createResponse = await invokeJsonRoute(createHandler!, {
            prompt: 'Create a queued panorama',
            model: 'gemini-3.1-flash-image',
            aspectRatio: '16:9',
            imageSize: '1K',
            style: 'None',
            outputFormat: 'images-only',
            temperature: 1,
            thinkingLevel: 'minimal',
            includeThoughts: true,
            googleSearch: false,
            imageSearch: false,
            requestCount: 2,
        });

        expect(createResponse.status).toBe(200);
        expect(batchCreateMock).toHaveBeenCalledTimes(1);
        expect(batchCreateMock).toHaveBeenCalledWith(
            expect.objectContaining({
                model: 'gemini-3.1-flash-image',
                src: expect.stringMatching(/^files\//),
            }),
        );
        expect(uploadedBatchManifestContents).toHaveLength(1);
        const manifestLines = uploadedBatchManifestContents[0].split(/\r?\n/u);
        expect(manifestLines).toHaveLength(2);
        const firstManifestRequest = JSON.parse(manifestLines[0]);
        const secondManifestRequest = JSON.parse(manifestLines[1]);
        expect(secondManifestRequest.key).toBe('request-2');
        expect(firstManifestRequest).toEqual(
            expect.objectContaining({
                key: 'request-1',
                request: expect.objectContaining({
                    contents: [
                        expect.objectContaining({
                            parts: [expect.objectContaining({ text: 'Create a queued panorama' })],
                        }),
                    ],
                }),
            }),
        );
        expect(firstManifestRequest.request.generationConfig).toEqual(
            expect.objectContaining({
                responseModalities: ['IMAGE'],
                imageConfig: expect.objectContaining({
                    aspectRatio: '16:9',
                    imageSize: '1K',
                }),
                temperature: 1,
            }),
        );
        expect(firstManifestRequest.request.generationConfig.thinkingConfig).toBeUndefined();
        expect(firstManifestRequest.request.generationConfig.safetySettings).toBeUndefined();
        expect(firstManifestRequest.request.safetySettings).toBeUndefined();
        expect(createResponse.body.job).toEqual(
            expect.objectContaining({
                name: 'batches/test-job',
                state: 'JOB_STATE_PENDING',
            }),
        );

        const importResponse = await invokeJsonRoute(importHandler!, {
            name: 'batches/test-job',
        });

        expect(importResponse.status).toBe(200);
        expect(batchGetMock).toHaveBeenCalledWith({ name: 'batches/test-job' });
        expect(filesDownloadMock).toHaveBeenCalledWith(
            expect.objectContaining({
                file: 'files/batch-results',
            }),
        );
        expect(importResponse.body.job).toEqual(
            expect.objectContaining({
                name: 'batches/test-job',
                state: 'JOB_STATE_SUCCEEDED',
            }),
        );
        expect(importResponse.body.results).toEqual([
            expect.objectContaining({
                index: 0,
                status: 'success',
                imageUrl: 'data:image/png;base64,BBB',
                text: 'Imported queued batch response',
            }),
        ]);
    });

    it('resolves file-backed load-image inputs before creating official queued batch jobs', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-banana-batch-file-backed-'));
        tempDirs.push(outputDir);
        fs.writeFileSync(path.join(outputDir, 'queued-source.png'), Buffer.from(ONE_BY_ONE_PNG_BASE64, 'base64'));

        const plugin = imageSavePlugin({ geminiApiKey: 'test-key', outputDir });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const createHandler = handlers.get('/api/batches/create');
        expect(createHandler).toBeTruthy();

        const response = await invokeJsonRoute(createHandler!, {
            prompt: 'Queue a staged follow-up edit',
            model: 'gemini-3.1-flash-image',
            aspectRatio: '1:1',
            imageSize: '1K',
            editingInput: '/api/load-image?filename=queued-source.png',
            outputFormat: 'images-only',
            temperature: 1,
            thinkingLevel: 'minimal',
            includeThoughts: true,
            googleSearch: false,
            imageSearch: false,
            requestCount: 1,
        });

        expect(response.status).toBe(200);
        expect(uploadedBatchManifestContents).toHaveLength(1);
        const [manifestRequest] = uploadedBatchManifestContents[0].split(/\r?\n/u).map((line) => JSON.parse(line));
        expect(batchCreateMock).toHaveBeenCalledWith(
            expect.objectContaining({
                src: expect.stringMatching(/^files\//),
            }),
        );
        expect(manifestRequest.request.contents[0].parts).toEqual([
            { text: '[Edit_1]' },
            {
                fileData: {
                    fileUri: expect.stringContaining('https://example.com/uploaded/'),
                    mimeType: 'image/png',
                },
            },
            { text: 'Queue a staged follow-up edit' },
        ]);
        expect(manifestRequest.request.contents[0].parts).not.toContainEqual(
            expect.objectContaining({ inlineData: expect.anything() }),
        );
    });

    it('persists and reloads the shared workspace snapshot backup route', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-banana-shared-workspace-'));
        tempDirs.push(outputDir);
        const plugin = imageSavePlugin({ outputDir, geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const workspaceSnapshotHandler = handlers.get('/api/workspace-snapshot');
        expect(workspaceSnapshotHandler).toBeTruthy();

        const payload = {
            history: [
                {
                    id: 'shared-turn-1',
                    url: 'https://example.com/shared.png',
                    prompt: 'Shared restore',
                    aspectRatio: '1:1',
                    size: '2K',
                    style: 'None',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 123,
                },
            ],
            stagedAssets: [],
            workflowLogs: ['[10:00] History loaded.'],
            queuedJobs: [],
            workspaceSession: {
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
                updatedAt: null,
            },
            branchState: {
                nameOverrides: {},
                continuationSourceByBranchOriginId: {},
            },
            conversationState: { byBranchOriginId: {} },
            viewState: {
                generatedImageUrls: ['https://example.com/shared.png'],
                selectedImageIndex: 0,
                selectedHistoryId: 'shared-turn-1',
            },
            composerState: {
                prompt: 'Shared restore',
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
                executionMode: 'single-turn',
            },
        };

        const postResponse = await invokeJsonRoute(workspaceSnapshotHandler!, payload);
        expect(postResponse.status).toBe(200);
        expect(postResponse.body.success).toBe(true);
        expect(fs.existsSync(path.join(outputDir, 'workspace_snapshot.json'))).toBe(true);

        const getResponse = await invokeGetRoute(workspaceSnapshotHandler!);
        expect(getResponse.status).toBe(200);
        expect(getResponse.body.history).toHaveLength(1);
        expect(getResponse.body.composerState.prompt).toBe('Shared restore');

        const clearResponse = await invokeJsonRoute(workspaceSnapshotHandler!, {
            history: [],
            stagedAssets: [],
            workflowLogs: [],
            queuedJobs: [],
            workspaceSession: {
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
                updatedAt: null,
            },
            branchState: {
                nameOverrides: {},
                continuationSourceByBranchOriginId: {},
            },
            conversationState: { byBranchOriginId: {} },
            viewState: {
                generatedImageUrls: [],
                selectedImageIndex: 0,
                selectedHistoryId: null,
            },
            composerState: {
                prompt: '',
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
                executionMode: 'single-turn',
            },
        });
        expect(clearResponse.status).toBe(200);
        expect(clearResponse.body.cleared).toBe(true);
        expect(fs.existsSync(path.join(outputDir, 'workspace_snapshot.json'))).toBe(false);

        const afterClearResponse = await invokeGetRoute(workspaceSnapshotHandler!);
        expect(afterClearResponse.status).toBe(200);
        expect(afterClearResponse.body.snapshot).toBeNull();
    });

    it('persists and reloads the shared queued batch space backup route', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-banana-shared-batch-space-'));
        tempDirs.push(outputDir);
        const plugin = imageSavePlugin({ outputDir, geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const queuedBatchSpaceHandler = handlers.get('/api/queued-batch-space');
        expect(queuedBatchSpaceHandler).toBeTruthy();

        const payload = {
            queuedJobs: [
                {
                    localId: 'queued-job-1',
                    name: 'batches/queued-job-1',
                    displayName: 'Persisted queued job',
                    submissionGroupId: 'submission-queued-job-1',
                    submissionItemIndex: 0,
                    submissionItemCount: 1,
                    state: 'JOB_STATE_RUNNING',
                    model: 'gemini-3.1-flash-image',
                    prompt: 'Persist this batch job',
                    generationMode: 'Text to Image',
                    aspectRatio: '1:1',
                    imageSize: '2K',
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
                    createdAt: 100,
                    updatedAt: 110,
                    startedAt: 105,
                    completedAt: null,
                    lastPolledAt: 109,
                    hasImportablePayload: true,
                    submissionPending: false,
                    importDiagnostic: null,
                    importIssues: null,
                    error: null,
                    parentHistoryId: null,
                    rootHistoryId: null,
                    sourceHistoryId: null,
                    lineageAction: 'root',
                    lineageDepth: 0,
                },
            ],
        };

        const postResponse = await invokeJsonRoute(queuedBatchSpaceHandler!, payload);
        expect(postResponse.status).toBe(200);
        expect(postResponse.body.success).toBe(true);
        expect(fs.existsSync(path.join(outputDir, 'queued_batch_space.json'))).toBe(true);

        const getResponse = await invokeGetRoute(queuedBatchSpaceHandler!);
        expect(getResponse.status).toBe(200);
        expect(getResponse.body.queuedJobs).toHaveLength(1);
        expect(getResponse.body.queuedJobs[0]?.displayName).toBe('Persisted queued job');

        const clearResponse = await invokeJsonRoute(queuedBatchSpaceHandler!, {
            queuedJobs: [],
        });
        expect(clearResponse.status).toBe(200);
        expect(clearResponse.body.cleared).toBe(true);
        expect(fs.existsSync(path.join(outputDir, 'queued_batch_space.json'))).toBe(false);

        const afterClearResponse = await invokeGetRoute(queuedBatchSpaceHandler!);
        expect(afterClearResponse.status).toBe(200);
        expect(afterClearResponse.body.snapshot).toBeNull();
    });

    it('falls back to copy-based workspace snapshot replacement when rename hits EPERM', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-banana-shared-workspace-eperm-'));
        tempDirs.push(outputDir);

        const plugin = imageSavePlugin({ outputDir, geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const workspaceSnapshotHandler = handlers.get('/api/workspace-snapshot');
        expect(workspaceSnapshotHandler).toBeTruthy();

        const initialPayload = {
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: [
                {
                    id: 'shared-turn-ep-1',
                    url: 'https://example.com/shared-ep.png',
                    prompt: 'Shared restore EPERM base',
                    aspectRatio: '1:1',
                    size: '2K',
                    style: 'None',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 20,
                },
            ],
            composerState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.composerState,
                prompt: 'Shared restore EPERM base',
            },
        } satisfies WorkspacePersistenceSnapshot;

        const updatedPayload = {
            ...initialPayload,
            composerState: {
                ...initialPayload.composerState,
                prompt: 'Shared restore EPERM updated',
            },
        } satisfies WorkspacePersistenceSnapshot;

        const initialResponse = await invokeJsonRoute(workspaceSnapshotHandler!, initialPayload);
        expect(initialResponse.status).toBe(200);
        expect(initialResponse.body.success).toBe(true);

        const originalRenameSync = fs.renameSync.bind(fs);
        const copyFileSyncSpy = vi.spyOn(fs, 'copyFileSync');
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const renameSyncSpy = vi.spyOn(fs, 'renameSync');
        let shouldThrowRenameEperm = true;

        try {
            renameSyncSpy.mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
                if (shouldThrowRenameEperm) {
                    shouldThrowRenameEperm = false;
                    const error = Object.assign(new Error('rename blocked by Windows file lock'), { code: 'EPERM' });
                    throw error;
                }

                return originalRenameSync(from, to);
            }) as typeof fs.renameSync);

            const response = await invokeJsonRoute(workspaceSnapshotHandler!, updatedPayload);

            expect(response.status).toBe(200);
            expect(response.body.success).toBe(true);
            expect(copyFileSyncSpy).toHaveBeenCalledTimes(1);
            expect(consoleErrorSpy).not.toHaveBeenCalled();

            const persistedPayload = JSON.parse(
                fs.readFileSync(path.join(outputDir, 'workspace_snapshot.json'), 'utf-8'),
            ) as WorkspacePersistenceSnapshot;

            expect(persistedPayload.composerState.prompt).toBe('Shared restore EPERM updated');
            expect(fs.existsSync(path.join(outputDir, 'workspace_snapshot.json.tmp'))).toBe(false);
        } finally {
            renameSyncSpy.mockRestore();
            copyFileSyncSpy.mockRestore();
            consoleErrorSpy.mockRestore();
        }
    });

    it('keeps the fresher temp workspace snapshot when Windows file locks block both rename and copy replacement', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-banana-shared-workspace-busy-'));
        tempDirs.push(outputDir);

        const plugin = imageSavePlugin({ outputDir, geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const workspaceSnapshotHandler = handlers.get('/api/workspace-snapshot');
        expect(workspaceSnapshotHandler).toBeTruthy();

        const initialPayload = {
            ...EMPTY_WORKSPACE_SNAPSHOT,
            history: [
                {
                    id: 'shared-turn-busy-1',
                    url: 'https://example.com/shared-busy.png',
                    prompt: 'Shared restore busy base',
                    aspectRatio: '1:1',
                    size: '2K',
                    style: 'None',
                    model: 'gemini-3.1-flash-image',
                    createdAt: 20,
                },
            ],
            composerState: {
                ...EMPTY_WORKSPACE_SNAPSHOT.composerState,
                prompt: 'Shared restore busy base',
            },
        } satisfies WorkspacePersistenceSnapshot;

        const lockedPayload = {
            ...initialPayload,
            composerState: {
                ...initialPayload.composerState,
                prompt: 'Shared restore busy temp wins',
            },
        } satisfies WorkspacePersistenceSnapshot;

        const initialResponse = await invokeJsonRoute(workspaceSnapshotHandler!, initialPayload);
        expect(initialResponse.status).toBe(200);
        expect(initialResponse.body.success).toBe(true);

        const originalRenameSync = fs.renameSync.bind(fs);
        const originalCopyFileSync = fs.copyFileSync.bind(fs);
        const originalWriteFileSync = fs.writeFileSync.bind(fs);
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const renameSyncSpy = vi.spyOn(fs, 'renameSync');
        const copyFileSyncSpy = vi.spyOn(fs, 'copyFileSync');
        const writeFileSyncSpy = vi.spyOn(fs, 'writeFileSync');

        try {
            renameSyncSpy.mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
                if (
                    String(from).endsWith('workspace_snapshot.json.tmp') &&
                    String(to).endsWith('workspace_snapshot.json')
                ) {
                    const error = Object.assign(new Error('rename blocked by Windows file lock'), { code: 'EPERM' });
                    throw error;
                }

                return originalRenameSync(from, to);
            }) as typeof fs.renameSync);

            copyFileSyncSpy.mockImplementation(((from: fs.PathLike, to: fs.PathLike, mode?: number) => {
                if (
                    String(from).endsWith('workspace_snapshot.json.tmp') &&
                    String(to).endsWith('workspace_snapshot.json')
                ) {
                    const error = Object.assign(new Error('copy blocked by Windows file lock'), { code: 'EBUSY' });
                    throw error;
                }

                return originalCopyFileSync(from, to, mode);
            }) as typeof fs.copyFileSync);

            writeFileSyncSpy.mockImplementation(((
                file: fs.PathOrFileDescriptor,
                data: string | NodeJS.ArrayBufferView,
                options?: any,
            ) => {
                if (typeof file === 'string' && file.endsWith('workspace_snapshot.json')) {
                    const error = Object.assign(new Error('final write blocked by Windows file lock'), {
                        code: 'EBUSY',
                    });
                    throw error;
                }

                return originalWriteFileSync(file, data as never, options);
            }) as typeof fs.writeFileSync);

            const response = await invokeJsonRoute(workspaceSnapshotHandler!, lockedPayload);

            expect(response.status).toBe(200);
            expect(response.body.success).toBe(true);
            expect(consoleErrorSpy).not.toHaveBeenCalled();

            const getResponse = await invokeGetRoute(workspaceSnapshotHandler!);
            expect(getResponse.status).toBe(200);
            expect(getResponse.body.composerState.prompt).toBe('Shared restore busy temp wins');
            const primaryPayload = JSON.parse(
                fs.readFileSync(path.join(outputDir, 'workspace_snapshot.json'), 'utf-8'),
            ) as WorkspacePersistenceSnapshot;
            const tempPayload = JSON.parse(
                fs.readFileSync(path.join(outputDir, 'workspace_snapshot.json.tmp'), 'utf-8'),
            ) as WorkspacePersistenceSnapshot;

            expect(primaryPayload.composerState.prompt).toBe('Shared restore busy base');
            expect(tempPayload.composerState.prompt).toBe('Shared restore busy temp wins');
            expect(fs.existsSync(path.join(outputDir, 'workspace_snapshot.json.tmp'))).toBe(true);
        } finally {
            renameSyncSpy.mockRestore();
            copyFileSyncSpy.mockRestore();
            writeFileSyncSpy.mockRestore();
            consoleErrorSpy.mockRestore();
        }
    });

    it('recovers gracefully when the shared workspace snapshot backup is corrupted', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-banana-corrupt-workspace-'));
        tempDirs.push(outputDir);
        fs.writeFileSync(path.join(outputDir, 'workspace_snapshot.json'), '{not-valid-json', 'utf-8');

        const plugin = imageSavePlugin({ outputDir, geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const workspaceSnapshotHandler = handlers.get('/api/workspace-snapshot');
        expect(workspaceSnapshotHandler).toBeTruthy();

        const response = await invokeGetRoute(workspaceSnapshotHandler!);
        expect(response.status).toBe(200);
        expect(response.body.snapshot).toBeNull();
        expect(response.body.recoveredFromError).toBe(true);
        expect(fs.existsSync(path.join(outputDir, 'workspace_snapshot.json'))).toBe(false);
    });

    it('classifies missing API key and upstream batch lookup failures without returning generic 500s', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const missingKeyHandlers = new Map<string, MiddlewareHandler>();
        const batchHandlers = new Map<string, MiddlewareHandler>();
        batchGetMock.mockRejectedValueOnce(Object.assign(new Error('Batch not found'), { status: 404 }));

        const missingKeyPlugin = imageSavePlugin();
        const configureMissingKeyServer =
            typeof missingKeyPlugin.configureServer === 'function'
                ? missingKeyPlugin.configureServer
                : missingKeyPlugin.configureServer?.handler;

        configureMissingKeyServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    missingKeyHandlers.set(route, handler);
                },
            },
        } as any);

        const batchPlugin = imageSavePlugin({ geminiApiKey: 'test-key' });
        const configureBatchServer =
            typeof batchPlugin.configureServer === 'function'
                ? batchPlugin.configureServer
                : batchPlugin.configureServer?.handler;

        configureBatchServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    batchHandlers.set(route, handler);
                },
            },
        } as any);

        const promptEnhanceHandler = missingKeyHandlers.get('/api/prompt/enhance');
        const promptImageToPromptHandler = missingKeyHandlers.get('/api/prompt/image-to-prompt');
        const batchGetHandler = batchHandlers.get('/api/batches/get');

        expect(promptEnhanceHandler).toBeTruthy();
        expect(promptImageToPromptHandler).toBeTruthy();
        expect(batchGetHandler).toBeTruthy();

        const promptResponse = await invokeJsonRoute(promptEnhanceHandler!, {
            currentPrompt: 'Refine this prompt',
            lang: 'en',
        });
        expect(promptResponse.status).toBe(503);
        expect(promptResponse.body.error).toContain('Missing GEMINI_API_KEY');

        const imageToPromptResponse = await invokeJsonRoute(promptImageToPromptHandler!, {
            imageDataUrl: `data:image/png;base64,${ONE_BY_ONE_PNG_BASE64}`,
            lang: 'en',
        });
        expect(imageToPromptResponse.status).toBe(503);
        expect(imageToPromptResponse.body.error).toContain('Missing GEMINI_API_KEY');

        const batchResponse = await invokeJsonRoute(batchGetHandler!, {
            name: 'batches/missing-job',
        });
        expect(batchResponse.status).toBe(404);
        expect(batchResponse.body.error).toBe('Batch not found');
    });

    it('registers direct rich enhance and random prompt routes with prompt-only segmentation support', async () => {
        generateContentMock
            .mockResolvedValueOnce({
                text: 'A lone traveler with a weathered face and rain-soaked dark trench coat stands in profile on a neon-lit dusk street, framed in a cinematic medium portrait with reflective puddles and drifting mist.\nCool backlight, warm rim highlights, teal and amber tones, wet fabric texture, slick pavement, atmospheric haze, moody realism, and polished layered depth.',
            })
            .mockResolvedValueOnce({
                text: 'A futuristic courier races through a dense cyberpunk alley with a glowing visor, wind-swept hair, and luminous techwear, captured in a low-angle cinematic shot with diagonal framing.\nTowering holograms, reflective pavement, layered signage, steam vents, electric cyan and magenta highlights, wet concrete, brushed metal, glossy holograms, high contrast, and immersive sci-fi atmosphere.',
            });

        const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const promptEnhanceHandler = handlers.get('/api/prompt/enhance');
        const promptRandomHandler = handlers.get('/api/prompt/random');

        expect(promptEnhanceHandler).toBeTruthy();
        expect(promptRandomHandler).toBeTruthy();

        const enhanceResponse = await invokeJsonRoute(promptEnhanceHandler!, {
            currentPrompt: 'a lone traveler in the rain',
            lang: 'en',
        });
        const randomResponse = await invokeJsonRoute(promptRandomHandler!, {
            lang: 'en',
        });

        expect(enhanceResponse.status).toBe(200);
        expect(enhanceResponse.body.text).toContain('lone traveler');
        expect(enhanceResponse.body.text).toContain('\n');
        expect(enhanceResponse.body.text).toContain('neon-lit dusk street');
        expect(randomResponse.status).toBe(200);
        expect(randomResponse.body.text).toContain('futuristic courier');
        expect(randomResponse.body.text).toContain('\n');
        expect(randomResponse.body.text).toContain('cyberpunk alley');
        expect(generateContentMock).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({
                model: 'gemini-4-hydrogen',
                config: expect.objectContaining({
                    httpOptions: {
                        extraBody: {
                            cacheControl: { mode: 'OFF' },
                        },
                    },
                    systemInstruction: expect.stringContaining('2-4 short prompt-only blocks separated by line breaks'),
                    thinkingConfig: {
                        thinkingLevel: 'LOW',
                    },
                }),
                contents: expect.stringContaining('Original prompt to rewrite: "a lone traveler in the rain"'),
            }),
        );
        const randomCall = generateContentMock.mock.calls[1]?.[0];

        expect(randomCall).toEqual(
            expect.objectContaining({
                model: 'gemini-4-hydrogen',
                config: expect.objectContaining({
                    httpOptions: {
                        extraBody: {
                            cacheControl: { mode: 'OFF' },
                        },
                    },
                    systemInstruction: expect.stringContaining(
                        'Treat the scaffold as structure only and invent every subject, environment, prop, mood, style blend, and twist yourself.',
                    ),
                    thinkingConfig: {
                        thinkingLevel: 'LOW',
                    },
                }),
                contents: expect.stringContaining('Generate a completely random and creative image prompt.'),
            }),
        );
        expect(String(randomCall?.contents || '')).not.toContain('Theme:');
        expect(String(randomCall?.contents || '')).toContain('surprise the user with something unexpected');

        randomSpy.mockRestore();
    });

    it('registers the image-to-prompt route, forwards inline image content, and asks Gemini for the restored structured brief format', async () => {
        generateContentMock.mockResolvedValueOnce({
            text: 'A full-body studio fashion portrait of a poised young East Asian woman standing in a strong wide-legged stance against a saturated solid red backdrop, centered in a vertical frame. Crisp white button-down shirt with rolled sleeves, short black mini skirt, sheer skin-toned hosiery, and black pointed high heels, clean silhouette, structured fabric folds, bright even studio lighting, bold red-white-black color blocking, minimalist editorial staging, modern assertive energy, polished contemporary fashion photography.',
        });

        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const promptImageToPromptHandler = handlers.get('/api/prompt/image-to-prompt');

        expect(promptImageToPromptHandler).toBeTruthy();

        const response = await invokeJsonRoute(promptImageToPromptHandler!, {
            imageDataUrl: `data:image/png;base64,${ONE_BY_ONE_PNG_BASE64}`,
            lang: 'zh_TW',
        });

        expect(response.status).toBe(200);
        expect(response.body.text).toContain('studio fashion portrait');
        expect(response.body.text).toContain('red backdrop');
        expect(response.body.text).toContain('pointed high heels');
        expect(response.body.text).toContain('color blocking');
        const imageToPromptCall = generateContentMock.mock.calls[0]?.[0];

        expect(imageToPromptCall).toEqual(
            expect.objectContaining({
                model: 'gemini-4-hydrogen',
                config: expect.objectContaining({
                    httpOptions: {
                        extraBody: {
                            cacheControl: { mode: 'OFF' },
                        },
                    },
                    systemInstruction: expect.stringContaining(
                        'translate every visible element into a highly comprehensive, extremely detailed, and generation-ready image prompt',
                    ),
                    thinkingConfig: {
                        thinkingLevel: 'LOW',
                    },
                }),
            }),
        );
        expect(String(imageToPromptCall?.config?.systemInstruction || '')).toContain(
            'Output ONLY the final raw image prompt text in Traditional Chinese.',
        );
        expect(String(imageToPromptCall?.config?.systemInstruction || '')).toContain(
            'Do NOT output any headings, section labels, numbering, bullets, conversational preambles, or markdown formatting.',
        );
        expect(imageToPromptCall?.contents?.[0]).toEqual(
            expect.objectContaining({
                inlineData: expect.objectContaining({
                    mimeType: 'image/png',
                    data: ONE_BY_ONE_PNG_BASE64,
                }),
                mediaResolution: {
                    level: 'MEDIA_RESOLUTION_ULTRA_HIGH',
                },
            }),
        );
        expect(imageToPromptCall?.contents?.[1]).toEqual(
            expect.objectContaining({
                text: expect.stringContaining(
                    'Analyze this image carefully and generate a highly detailed, extremely accurate image prompt in the requested language describing it.',
                ),
            }),
        );
    });

    it('treats malformed local image payloads as 400 and removes prompt-history endpoints', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-banana-local-errors-'));
        tempDirs.push(outputDir);
        const plugin = imageSavePlugin({ outputDir, geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const saveImageHandler = handlers.get('/api/save-image');
        const savePromptsHandler = handlers.get('/api/save-prompts');

        expect(saveImageHandler).toBeTruthy();
        expect(savePromptsHandler).toBeUndefined();

        const badImagePayload = await invokeRawRoute(saveImageHandler!, '{bad-json');
        expect(badImagePayload.status).toBe(400);
        expect(badImagePayload.body.success).toBe(false);
    });

    it('includes editing input when creating queued batch jobs without enabling conversation-native continuation', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiApiKey: 'test-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const createHandler = handlers.get('/api/batches/create');
        expect(createHandler).toBeTruthy();

        const response = await invokeJsonRoute(createHandler!, {
            prompt: 'Queue a staged follow-up edit',
            model: 'gemini-3.1-flash-image',
            aspectRatio: '1:1',
            imageSize: '1K',
            editingInput: 'data:image/png;base64,EDITAAA',
            objectImageInputs: ['data:image/png;base64,OBJAAA'],
            characterImageInputs: ['data:image/png;base64,CHARAAA'],
            outputFormat: 'images-only',
            temperature: 1,
            thinkingLevel: 'minimal',
            includeThoughts: true,
            googleSearch: false,
            imageSearch: false,
            requestCount: 1,
        });

        expect(response.status).toBe(200);
        expect(batchCreateMock).toHaveBeenCalledTimes(1);
        expect(uploadedBatchManifestContents).toHaveLength(1);
        const [manifestRequest] = uploadedBatchManifestContents[0].split(/\r?\n/u).map((line) => JSON.parse(line));
        expect(batchCreateMock).toHaveBeenCalledWith(
            expect.objectContaining({
                src: expect.stringMatching(/^files\//),
            }),
        );
        expect(manifestRequest.request.contents[0].parts).toEqual([
            { text: '[Edit_1]' },
            {
                fileData: {
                    fileUri: expect.stringContaining('https://example.com/uploaded/'),
                    mimeType: 'image/png',
                },
            },
            { text: '[Obj_1]' },
            {
                fileData: {
                    fileUri: expect.stringContaining('https://example.com/uploaded/'),
                    mimeType: 'image/png',
                },
            },
            { text: '[Char_1]' },
            {
                fileData: {
                    fileUri: expect.stringContaining('https://example.com/uploaded/'),
                    mimeType: 'image/png',
                },
            },
            { text: 'Queue a staged follow-up edit' },
        ]);
        expect(manifestRequest.request.contents[0].parts).not.toContainEqual(
            expect.objectContaining({ inlineData: expect.anything() }),
        );
    });

    it('returns requested and actual output dimensions for grounded image generation and persists actual dimensions in sidecars', async () => {
        generateContentMock.mockResolvedValueOnce({
            candidates: [
                {
                    content: {
                        parts: [
                            {
                                inlineData: {
                                    mimeType: 'image/png',
                                    data: ONE_BY_ONE_PNG_BASE64,
                                },
                            },
                            {
                                text: 'Grounded response text',
                            },
                        ],
                    },
                    groundingMetadata: {
                        webSearchQueries: ['taipei night market'],
                        imageSearchQueries: ['lantern reference'],
                    },
                },
            ],
            promptFeedback: {},
            usageMetadata: {
                promptTokenCount: 2240,
                candidatesTokenCount: 1290,
                thoughtsTokenCount: 310,
                totalTokenCount: 3840,
                cachedContentTokenCount: 0,
            },
        });

        const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-banana-plugin-'));
        tempDirs.push(outputDir);

        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiApiKey: 'test-key', outputDir });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const generateHandler = handlers.get('/api/images/generate');
        const saveHandler = handlers.get('/api/save-image');
        expect(generateHandler).toBeTruthy();
        expect(saveHandler).toBeTruthy();

        const response = await invokeJsonRoute(generateHandler!, {
            prompt: 'Generate a grounded 4K test image',
            model: 'gemini-3.1-flash-image',
            aspectRatio: '1:1',
            imageSize: '4K',
            outputFormat: 'images-only',
            temperature: 1,
            thinkingLevel: 'high',
            includeThoughts: true,
            googleSearch: true,
            imageSearch: true,
        });

        expect(response.status).toBe(200);
        expect(response.body.metadata).toEqual(
            expect.objectContaining({
                requestedImageSize: '4K',
                requestedAspectRatio: '1:1',
                actualOutput: {
                    width: 1,
                    height: 1,
                    mimeType: 'image/png',
                },
                tokenUsage: {
                    promptTokenCount: 2240,
                    candidatesTokenCount: 1290,
                    thoughtsTokenCount: 310,
                    totalTokenCount: 3840,
                    cachedContentTokenCount: 0,
                },
                mediaResolutionOptimization: expect.objectContaining({
                    perPartEnabled: true,
                    supportsPerPartMediaResolution: true,
                }),
            }),
        );
        expect(response.body.sessionHints).toEqual(
            expect.objectContaining({
                imageSizeRequested: '4K',
                actualImageWidth: 1,
                actualImageHeight: 1,
                actualImageDimensions: '1x1',
                responseModalitiesActual: 'IMAGE+TEXT',
                tokenUsage: {
                    promptTokenCount: 2240,
                    candidatesTokenCount: 1290,
                    thoughtsTokenCount: 310,
                    totalTokenCount: 3840,
                    cachedContentTokenCount: 0,
                },
            }),
        );

        const saveResponse = await invokeJsonRoute(saveHandler!, {
            data: `data:image/png;base64,${ONE_BY_ONE_PNG_BASE64}`,
            filename: 'grounded-proof.png',
            metadata: {
                prompt: 'Generate a grounded 4K test image',
                size: '4K',
            },
        });

        expect(saveResponse.status).toBe(200);
        const sidecar = JSON.parse(fs.readFileSync(path.join(outputDir, 'grounded-proof.json'), 'utf8'));
        expect(sidecar).toEqual(
            expect.objectContaining({
                size: '4K',
                actualOutput: {
                    width: 1,
                    height: 1,
                    mimeType: 'image/png',
                },
            }),
        );
    });

    it('routes prompt tools with executionMeta based on optimizationMode and handles 503 fallback', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiPaidApiKey: 'test-paid-key', geminiFreeApiKey: 'test-free-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const enhanceHandler = handlers.get('/api/prompt/enhance')!;

        // Test 1: Quality mode returns executionMeta with paid tier
        generateContentMock.mockResolvedValueOnce({ text: 'Enhanced quality prompt' });
        const qualityResponse = await invokeJsonRoute(enhanceHandler, {
            currentPrompt: 'a concept',
            lang: 'en',
            optimizationMode: 'quality',
        });

        expect(qualityResponse.status).toBe(200);
        expect(qualityResponse.body.text).toBe('Enhanced quality prompt');
        expect(qualityResponse.body.executionMeta).toEqual({
            optimizationMode: 'quality',
            model: 'gemini-4-hydrogen',
            effectiveTier: 'paid',
            requestedTier: 'paid',
            isFallback: false,
            fallbackReason: 'none',
        });

        // Test 2: Eco mode with 503 error falls back to gemini-3.5-flash-lite
        generateContentMock
            .mockRejectedValueOnce({ status: 503, message: 'This model is currently experiencing high demand.' })
            .mockResolvedValueOnce({ text: 'Enhanced eco fallback prompt' });

        const ecoFallbackResponse = await invokeJsonRoute(enhanceHandler, {
            currentPrompt: 'a concept',
            lang: 'en',
            optimizationMode: 'eco',
        });

        expect(ecoFallbackResponse.status).toBe(200);
        expect(ecoFallbackResponse.body.text).toBe('Enhanced eco fallback prompt');
        expect(ecoFallbackResponse.body.executionMeta).toEqual({
            optimizationMode: 'eco',
            model: 'gemini-3.5-flash-lite',
            effectiveTier: 'free',
            requestedTier: 'free',
            isFallback: true,
            fallbackReason: 'model-fallback',
        });

        // Quality primary call (call 0) & Eco primary attempt (call 1) inject cacheControl OFF,
        // while Eco fallback call to gemini-3.5-flash-lite (call 2) omits httpOptions
        expect(generateContentMock.mock.calls[0]?.[0]?.config?.httpOptions).toEqual({
            extraBody: { cacheControl: { mode: 'OFF' } },
        });
        expect(generateContentMock.mock.calls[1]?.[0]?.config?.httpOptions).toEqual({
            extraBody: { cacheControl: { mode: 'OFF' } },
        });
        expect(generateContentMock.mock.calls[2]?.[0]?.model).toBe('gemini-3.5-flash-lite');
        expect(generateContentMock.mock.calls[2]?.[0]?.config?.httpOptions).toBeUndefined();
    });

    it('applies cacheControl OFF on Gemini 4 and omits it on Eco fallback across random and image-to-prompt routes', async () => {
        const { imageSavePlugin } = await import('../plugins/imageSavePlugin');
        const handlers = new Map<string, MiddlewareHandler>();
        const plugin = imageSavePlugin({ geminiPaidApiKey: 'test-paid-key', geminiFreeApiKey: 'test-free-key' });
        const configureServer =
            typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer?.handler;

        configureServer?.({
            middlewares: {
                use(route: string, handler: MiddlewareHandler) {
                    handlers.set(route, handler);
                },
            },
        } as any);

        const randomHandler = handlers.get('/api/prompt/random')!;
        const imageToPromptHandler = handlers.get('/api/prompt/image-to-prompt')!;

        // /api/prompt/random: stage 1 (free gemini-4-hydrogen) 503 -> stage 2 (free gemini-3.5-flash-lite) succeeds
        generateContentMock
            .mockRejectedValueOnce({ status: 503, message: 'high demand' })
            .mockResolvedValueOnce({ text: 'Eco fallback random prompt' });

        const randomFallbackRes = await invokeJsonRoute(randomHandler, {
            lang: 'en',
            optimizationMode: 'eco',
        });

        expect(randomFallbackRes.status).toBe(200);
        expect(randomFallbackRes.body.executionMeta.model).toBe('gemini-3.5-flash-lite');
        expect(generateContentMock.mock.calls[0]?.[0]?.model).toBe('gemini-4-hydrogen');
        expect(generateContentMock.mock.calls[0]?.[0]?.config?.httpOptions).toEqual({
            extraBody: { cacheControl: { mode: 'OFF' } },
        });
        expect(generateContentMock.mock.calls[1]?.[0]?.model).toBe('gemini-3.5-flash-lite');
        expect(generateContentMock.mock.calls[1]?.[0]?.config?.httpOptions).toBeUndefined();

        clearPromptToolCongestionCooldowns();
        generateContentMock.mockReset();

        // /api/prompt/image-to-prompt: stage 1 (free gemini-4-hydrogen) 503 -> stage 2 (free gemini-3.5-flash-lite) 503 -> stage 3 (paid gemini-4-hydrogen rescue) succeeds
        generateContentMock
            .mockRejectedValueOnce({ status: 503, message: 'high demand' })
            .mockRejectedValueOnce({ status: 503, message: 'high demand' })
            .mockResolvedValueOnce({ text: 'Paid rescued image prompt' });

        const imageToPromptRescueRes = await invokeJsonRoute(imageToPromptHandler, {
            imageDataUrl: `data:image/png;base64,${ONE_BY_ONE_PNG_BASE64}`,
            lang: 'en',
            optimizationMode: 'eco',
        });

        expect(imageToPromptRescueRes.status).toBe(200);
        expect(imageToPromptRescueRes.body.executionMeta).toEqual({
            optimizationMode: 'eco',
            model: 'gemini-4-hydrogen',
            effectiveTier: 'paid',
            requestedTier: 'free',
            isFallback: true,
            fallbackReason: 'tier-fallback',
        });
        expect(generateContentMock).toHaveBeenCalledTimes(3);
        expect(generateContentMock.mock.calls[0]?.[0]?.model).toBe('gemini-4-hydrogen');
        expect(generateContentMock.mock.calls[0]?.[0]?.config?.httpOptions).toEqual({
            extraBody: { cacheControl: { mode: 'OFF' } },
        });
        expect(generateContentMock.mock.calls[1]?.[0]?.model).toBe('gemini-3.5-flash-lite');
        expect(generateContentMock.mock.calls[1]?.[0]?.config?.httpOptions).toBeUndefined();
        expect(generateContentMock.mock.calls[2]?.[0]?.model).toBe('gemini-4-hydrogen');
        expect(generateContentMock.mock.calls[2]?.[0]?.config?.httpOptions).toEqual({
            extraBody: { cacheControl: { mode: 'OFF' } },
        });
    });
});
