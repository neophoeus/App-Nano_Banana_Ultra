import fs from 'fs';
import path from 'path';
import type { Plugin } from 'vite';
import {
    createApiRequestContext,
    enforceSameOriginRequest,
    logApiRequest,
    logApiResponse,
    readJsonBody,
    sendClassifiedApiError,
    sendJson,
} from './utils/apiHelpers';
import { createApiClientRouter } from './utils/apiKeyRouter';
import { extractImageDetailsFromDataUrl } from './utils/imageDimensions';
import { registerBatchRoutes } from './routes/batchRoutes';
import { registerGenerateRoutes } from './routes/generateRoutes';
import { registerPromptRoutes } from './routes/promptRoutes';
import { registerVideoRoutes } from './routes/videoRoutes';
import { registerWorkspaceRoutes } from './routes/workspaceRoutes';
import type { ImageModel } from '../types';
import { MODEL_CAPABILITIES } from '../utils/modelCapabilities';
import { normalizeImageSidecarMetadata } from '../utils/imageSidecarMetadata';
import { embedImageMetadata } from './utils/imageMetadataEmbedder';

type ImageSavePluginOptions = {
    outputDir?: string;
    geminiApiKey?: string;
    geminiPaidApiKey?: string;
    geminiFreeApiKey?: string;
    freeTierModels?: string[] | string;
};

const resolveSafeOutputFilePath = (resolvedDir: string, filename: string) =>
    path.join(resolvedDir, path.basename(filename));

const resolveSidecarPath = (filePath: string) => {
    const parsedPath = path.parse(filePath);
    return path.join(parsedPath.dir, `${parsedPath.name}.json`);
};

const resolveAvailableOutputFilename = (resolvedDir: string, filename: string): string => {
    const parsedFilename = path.parse(path.basename(filename));
    const baseName = parsedFilename.name || 'image';
    const extension = parsedFilename.ext || '.png';
    let candidate = `${baseName}${extension}`;
    let index = 1;

    while (true) {
        const candidatePath = resolveSafeOutputFilePath(resolvedDir, candidate);
        if (!fs.existsSync(candidatePath) && !fs.existsSync(resolveSidecarPath(candidatePath))) {
            return candidate;
        }

        candidate = `${baseName}-${index}${extension}`;
        index += 1;
    }
};

function registerMiddlewares(server: any, resolvedDir: string, options?: ImageSavePluginOptions): void {
    // Each route asks for a client by model/feature so free-eligible calls use the Free Tier key
    // and paid-only calls (image models, grounding, batch, files) use the Paid Tier key.
    const { getAIClient, getConfig } = createApiClientRouter({
        geminiApiKey: options?.geminiApiKey,
        geminiPaidApiKey: options?.geminiPaidApiKey,
        geminiFreeApiKey: options?.geminiFreeApiKey,
        freeTierModels: options?.freeTierModels,
    });

    if (!fs.existsSync(resolvedDir)) {
        fs.mkdirSync(resolvedDir, { recursive: true });
    }

    const guardedServer = {
        ...server,
        use(route: string, handler: (req: any, res: any, next?: any) => void | Promise<void>) {
            server.use(route, (req: any, res: any, next?: any) => {
                const requestContext = createApiRequestContext(req, route);
                if (!enforceSameOriginRequest(req, res, requestContext)) {
                    return;
                }
                return handler(req, res, next);
            });
        },
    };

    registerWorkspaceRoutes(guardedServer, {
        geminiApiKey: options?.geminiApiKey,
        resolvedDir,
        getApiKeyConfig: getConfig,
    });
    registerPromptRoutes(guardedServer, { getAIClient });
    registerGenerateRoutes(guardedServer, { getAIClient, resolvedDir });
    registerBatchRoutes(guardedServer, { getAIClient, resolvedDir });
    registerVideoRoutes(guardedServer, { getAIClient });

    guardedServer.use('/api/save-image', async (req: any, res: any) => {
        const requestContext = createApiRequestContext(req, '/api/save-image');

        if (req.method !== 'POST') {
            sendJson(
                res,
                405,
                { success: false, error: 'Method not allowed' },
                {
                    requestContext,
                    summary: 'Method not allowed',
                },
            );
            return;
        }

        try {
            const { data, filename, metadata, dedupe } = await readJsonBody<{
                data?: string;
                filename?: string;
                metadata?: Record<string, any>;
                dedupe?: boolean;
            }>(req);
            logApiRequest(requestContext, {
                source: 'image-file',
                filename: typeof filename === 'string' ? path.basename(filename) : null,
                dedupe: dedupe === true,
                hasMetadata: Boolean(metadata && typeof metadata === 'object'),
            });

            if (!data || !filename) {
                sendJson(
                    res,
                    400,
                    { success: false, error: 'Missing data or filename' },
                    {
                        requestContext,
                        summary: 'Missing data or filename',
                        details: { source: 'image-file' },
                    },
                );
                return;
            }

            // Extract raw base64 from data URL
            const match = data.match(/^data:image\/([\w.+-]+)(?:;[^,]*)?;base64,(.+)$/i);
            if (!match) {
                sendJson(
                    res,
                    400,
                    { success: false, error: 'Invalid data URL format' },
                    {
                        requestContext,
                        summary: 'Invalid data URL format',
                        details: { source: 'image-file', filename: path.basename(filename) },
                    },
                );
                return;
            }

            const buffer = Buffer.from(match[2], 'base64');
            const imageDetails = extractImageDetailsFromDataUrl(data);
            // Prevent directory traversal attacks
            const requestedFilename = path.basename(filename);
            const safeFilename =
                dedupe === true ? resolveAvailableOutputFilename(resolvedDir, requestedFilename) : requestedFilename;
            const filePath = resolveSafeOutputFilePath(resolvedDir, safeFilename);

            let finalBuffer = buffer;
            if (
                metadata &&
                typeof metadata === 'object' &&
                !safeFilename.includes('-thumbnail') &&
                imageDetails?.mimeType !== 'image/svg+xml'
            ) {
                try {
                    finalBuffer = embedImageMetadata(buffer, {
                        id: metadata.id || safeFilename,
                        prompt: metadata.prompt || '',
                        model: metadata.model || '',
                        aspectRatio: metadata.aspectRatio || '',
                        size: metadata.size || metadata.requestedImageSize || '',
                        style: metadata.style || '',
                        mode: metadata.mode || metadata.generationMode || '',
                        executionMode: metadata.executionMode,
                        lineageAction: metadata.lineageAction,
                        outputFormat: metadata.outputFormat,
                        actualOutput: imageDetails?.dimensions
                            ? `${imageDetails.dimensions.width}x${imageDetails.dimensions.height}`
                            : undefined,
                        groundingMode: metadata.groundingMode,
                        groundingSources: metadata.groundingSources,
                        temperature: metadata.temperature,
                        thinkingLevel: metadata.thinkingLevel,
                        includeThoughts: metadata.includeThoughts,
                        googleSearch: metadata.googleSearch,
                        imageSearch: metadata.imageSearch,
                        status: metadata.status || 'success',
                        text: metadata.text,
                        thoughts: metadata.thoughts,
                        createdAt: metadata.createdAt || metadata.timestamp || new Date().toISOString(),
                        exportSourceType: metadata.kind === 'thought-image' ? 'thought' : 'product',
                        parentHistoryId: metadata.parentHistoryId,
                    });
                } catch {
                    finalBuffer = buffer;
                }
            }

            fs.writeFileSync(filePath, finalBuffer);

            // F5: Write metadata sidecar JSON if provided
            if (metadata && typeof metadata === 'object') {
                const jsonPath = resolveSidecarPath(filePath);
                const rawMetadataModel = typeof metadata.model === 'string' ? metadata.model.trim() : '';
                const modelSupportsNativeAlpha = Boolean(
                    rawMetadataModel &&
                        Object.prototype.hasOwnProperty.call(MODEL_CAPABILITIES, rawMetadataModel) &&
                        MODEL_CAPABILITIES[rawMetadataModel as ImageModel]?.supportsNativeAlpha,
                );
                const actualOutput = imageDetails?.dimensions
                    ? {
                          width: imageDetails.dimensions.width,
                          height: imageDetails.dimensions.height,
                          mimeType: imageDetails.mimeType,
                          ...(modelSupportsNativeAlpha && imageDetails.hasAlpha === true ? { hasAlpha: true } : {}),
                      }
                    : null;
                const sidecar = normalizeImageSidecarMetadata({
                    ...metadata,
                    actualOutput,
                    filename: safeFilename,
                    timestamp: new Date().toISOString(),
                }) || {
                    ...metadata,
                    actualOutput,
                    filename: safeFilename,
                    timestamp: new Date().toISOString(),
                };
                fs.writeFileSync(jsonPath, JSON.stringify(sidecar, null, 2), 'utf-8');
            }

            sendJson(
                res,
                200,
                { success: true, path: filePath, filename: safeFilename },
                {
                    requestContext,
                    summary: safeFilename,
                    details: {
                        source: 'image-file',
                        filename: safeFilename,
                        size: buffer.length,
                        hasMetadata: Boolean(metadata && typeof metadata === 'object'),
                    },
                },
            );
        } catch (err: any) {
            sendClassifiedApiError(res, '/api/save-image', err, 'Failed to save image', {
                basePayload: { success: false },
                defaultStatus: 500,
                requestContext,
                details: {
                    source: 'image-file',
                },
            });
        }
    });

    // F8: Load full image endpoint
    guardedServer.use('/api/load-image', (req: any, res: any) => {
        const requestContext = createApiRequestContext(req, '/api/load-image');

        if (req.method !== 'GET') {
            sendJson(
                res,
                405,
                { success: false, error: 'Method not allowed' },
                {
                    requestContext,
                    summary: 'Method not allowed',
                },
            );
            return;
        }

        const url = new URL(req.url!, `http://${req.headers.host}`);
        const filename = url.searchParams.get('filename');
        logApiRequest(requestContext, {
            source: 'image-file',
            filename,
        });

        if (!filename) {
            sendJson(
                res,
                400,
                { success: false, error: 'Missing filename' },
                {
                    requestContext,
                    summary: 'Missing filename',
                    details: { source: 'image-file' },
                },
            );
            return;
        }

        // Security: Prevent directory traversal
        const safeFilename = path.basename(filename);
        const filePath = resolveSafeOutputFilePath(resolvedDir, safeFilename);

        // Ensure file exists and is within output dir
        if (!fs.existsSync(filePath) || !filePath.startsWith(resolvedDir)) {
            sendJson(
                res,
                404,
                { success: false, error: 'File not found' },
                {
                    requestContext,
                    summary: 'File not found',
                    details: { source: 'image-file', filename: safeFilename },
                },
            );
            return;
        }

        try {
            const ext = path.extname(filePath).toLowerCase().replace('.', '');
            const mimeType =
                ext === 'png'
                    ? 'image/png'
                    : ext === 'jpg' || ext === 'jpeg'
                      ? 'image/jpeg'
                      : ext === 'svg'
                        ? 'image/svg+xml'
                        : 'image/webp';
            const fileBuffer = fs.readFileSync(filePath);

            const headers: Record<string, string | number> = {
                'Content-Type': mimeType,
                'Content-Length': fileBuffer.length,
                ...(requestContext.requestId ? { 'X-NBU-Debug-Request-ID': requestContext.requestId } : {}),
            };
            if (mimeType === 'image/svg+xml') {
                headers['Content-Security-Policy'] =
                    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";
                headers['X-Content-Type-Options'] = 'nosniff';
            }

            res.writeHead(200, headers);
            res.end(fileBuffer);
            logApiResponse(requestContext, 200, {
                source: 'image-file',
                filename: safeFilename,
                mimeType,
                size: fileBuffer.length,
            });
        } catch (err: any) {
            sendClassifiedApiError(res, '/api/load-image', err, 'Failed to load image', {
                basePayload: { success: false },
                defaultStatus: 500,
                requestContext,
                details: {
                    source: 'image-file',
                    filename: safeFilename,
                },
            });
        }
    });

    guardedServer.use('/api/load-image-metadata', (req: any, res: any) => {
        const requestContext = createApiRequestContext(req, '/api/load-image-metadata');

        if (req.method !== 'GET') {
            sendJson(
                res,
                405,
                { success: false, error: 'Method not allowed' },
                {
                    requestContext,
                    summary: 'Method not allowed',
                },
            );
            return;
        }

        const url = new URL(req.url!, `http://${req.headers.host}`);
        const filename = url.searchParams.get('filename');
        logApiRequest(requestContext, {
            source: 'image-file',
            filename,
        });

        if (!filename) {
            sendJson(
                res,
                400,
                { success: false, error: 'Missing filename' },
                {
                    requestContext,
                    summary: 'Missing filename',
                    details: { source: 'image-file' },
                },
            );
            return;
        }

        const safeFilename = path.basename(filename);
        const filePath = resolveSafeOutputFilePath(resolvedDir, safeFilename);
        let sidecarPath = resolveSidecarPath(filePath);
        if (!fs.existsSync(sidecarPath) && safeFilename.endsWith('.json')) {
            sidecarPath = filePath;
        }

        if (!fs.existsSync(sidecarPath) || !sidecarPath.startsWith(resolvedDir)) {
            sendJson(
                res,
                404,
                { success: false, error: 'Metadata not found' },
                {
                    requestContext,
                    summary: 'Metadata not found',
                    details: { source: 'image-file', filename: safeFilename },
                },
            );
            return;
        }

        try {
            let sidecar = JSON.parse(fs.readFileSync(sidecarPath, 'utf-8'));
            const stem = path.parse(safeFilename).name;
            const partMatch = stem.match(/^(.+)-part-\d+$/);
            if (partMatch) {
                const parentPath = path.join(resolvedDir, `${partMatch[1]}.json`);
                if (fs.existsSync(parentPath)) {
                    try {
                        const parentSidecar = JSON.parse(fs.readFileSync(parentPath, 'utf-8'));
                        if (parentSidecar && typeof parentSidecar === 'object') {
                            sidecar = {
                                ...parentSidecar,
                                ...sidecar,
                                actualOutput: sidecar.actualOutput || parentSidecar.actualOutput,
                                kind: sidecar.kind || parentSidecar.kind,
                                sequence: sidecar.sequence !== undefined ? sidecar.sequence : parentSidecar.sequence,
                                slotIndex:
                                    sidecar.slotIndex !== undefined ? sidecar.slotIndex : parentSidecar.slotIndex,
                                filename: sidecar.filename || safeFilename,
                            };
                        }
                    } catch {
                        // ignore parent read error
                    }
                }
            }
            sendJson(res, 200, sidecar, {
                requestContext,
                summary: safeFilename,
                details: {
                    source: 'image-file',
                    filename: safeFilename,
                    metadataKeys: sidecar && typeof sidecar === 'object' ? Object.keys(sidecar).slice(0, 8) : [],
                },
            });
        } catch (err: any) {
            sendClassifiedApiError(res, '/api/load-image-metadata', err, 'Failed to load image metadata', {
                basePayload: { success: false },
                defaultStatus: 500,
                requestContext,
                details: {
                    source: 'image-file',
                    filename: safeFilename,
                },
            });
        }
    });
}

/**
 * Vite plugin that provides a server endpoint for saving generated images
 * directly to the local filesystem, bypassing browser download dialogs.
 *
 * POST /api/save-image
 * Body: JSON { data: string (base64 data URL), filename: string }
 * Response: JSON { success: boolean, path?: string, error?: string }
 */
export function imageSavePlugin(options?: ImageSavePluginOptions): Plugin {
    const resolvedDir = options?.outputDir || path.resolve(process.cwd(), 'output');

    return {
        name: 'vite-plugin-image-save',
        configureServer(server) {
            registerMiddlewares(server.middlewares, resolvedDir, options);

            console.log(`\n  🍌 Image auto-save enabled → ${resolvedDir}\n`);
            console.log('  🍌 Health check → /api/health');
        },
        configurePreviewServer(server) {
            registerMiddlewares(server.middlewares, resolvedDir, options);
        },
    };
}
