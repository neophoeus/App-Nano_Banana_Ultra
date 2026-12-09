import { AspectRatio, ImageModel, ImageSize, OutputFormat, ThinkingLevel } from '../types';

export interface ModelCapability {
    supportedSizes: ImageSize[];
    nativeSizes?: ImageSize[];
    preferredSize?: ImageSize;
    supportedRatios: AspectRatio[];
    maxObjects: number;
    maxCharacters: number;
    maxStyles: number;
    supportsVideo: boolean;
    outputFormats: OutputFormat[];
    supportsTemperature: boolean;
    thinkingLevels: ThinkingLevel[];
    supportsIncludeThoughts: boolean;
    supportsGoogleSearch: boolean;
    supportsImageSearch: boolean;
    supportsPerPartMediaResolution?: boolean;
    supportsNativeAlpha?: boolean;
    supportsCreativeDirectives?: boolean;
}

export const IMAGE_MODELS: ImageModel[] = [
    'gemini-nano-banana-3',
    'gemini-nano-banana-2.1',
    'gemini-3.1-flash-image',
    'gemini-3.1-flash-lite-image',
    'gemini-3-pro-image',
    'gemini-2.5-flash-image',
];

export const VALID_IMAGE_MODELS = new Set<ImageModel>(IMAGE_MODELS);

export const VALID_IMAGE_SIZES = new Set<ImageSize>(['512', '512px', '1K', '2K', '4K', '8K']);

export const normalizeSavedImageModel = (
    value: unknown,
    fallback: ImageModel = 'gemini-3.1-flash-image',
): ImageModel => {
    if (typeof value !== 'string') {
        return fallback;
    }

    const trimmed = value.trim();
    if (!trimmed) {
        return fallback;
    }

    const normalized = trimmed.replace(/-preview$/i, '') as ImageModel;
    if (VALID_IMAGE_MODELS.has(normalized)) {
        return normalized;
    }

    return fallback;
};

export function normalizeImageSizeValue(value: unknown): ImageSize | null;
export function normalizeImageSizeValue(value: unknown, fallback: ImageSize): ImageSize;
export function normalizeImageSizeValue(value: unknown, fallback: ImageSize | null = null): ImageSize | null {
    if (typeof value !== 'string') {
        return fallback;
    }

    const trimmed = value.trim();
    if (trimmed === '512px') {
        return '512';
    }

    if (trimmed === '512' || trimmed === '1K' || trimmed === '2K' || trimmed === '4K' || trimmed === '8K') {
        return trimmed;
    }

    return fallback;
}

export function resolveFallbackModelSize(capability: ModelCapability, previousSize?: ImageSize | null): ImageSize {
    const normalizedPrevious = previousSize === '512px' ? '512' : previousSize;
    if (normalizedPrevious && capability.supportedSizes.includes(normalizedPrevious)) {
        return normalizedPrevious;
    }

    if (normalizedPrevious === '8K' && capability.supportedSizes.includes('4K')) {
        return '4K';
    }

    if (capability.preferredSize && capability.supportedSizes.includes(capability.preferredSize)) {
        return capability.preferredSize;
    }

    if (capability.supportedSizes.includes('1K')) {
        return '1K';
    }

    return capability.supportedSizes[0] || '1K';
}

export const MODEL_CAPABILITIES: Record<ImageModel, ModelCapability> = {
    'gemini-nano-banana-3': {
        supportedSizes: ['1K', '2K', '4K', '8K'],
        nativeSizes: ['1K', '2K'],
        preferredSize: '2K',
        supportedRatios: [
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
        ],
        maxObjects: 10,
        maxCharacters: 4,
        maxStyles: 0,
        supportsVideo: true,
        outputFormats: ['images-and-text', 'images-only'],
        supportsTemperature: false,
        thinkingLevels: ['minimal', 'medium', 'high'],
        supportsIncludeThoughts: true,
        supportsGoogleSearch: true,
        supportsImageSearch: true,
        supportsPerPartMediaResolution: true,
        supportsNativeAlpha: true,
        supportsCreativeDirectives: true,
    },
    'gemini-nano-banana-2.1': {
        supportedSizes: ['1K', '2K', '4K'],
        supportedRatios: [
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
        ],
        maxObjects: 10,
        maxCharacters: 4,
        maxStyles: 0,
        supportsVideo: true,
        outputFormats: ['images-and-text', 'images-only'],
        // Nano Banana 2.1 (gemini-nano-banana-2.1) has removed temperature parameter support upstream
        supportsTemperature: false,
        thinkingLevels: ['minimal', 'medium', 'high'],
        supportsIncludeThoughts: true,
        supportsGoogleSearch: true,
        supportsImageSearch: true,
        supportsPerPartMediaResolution: true,
    },
    'gemini-3.1-flash-image': {
        supportedSizes: ['512', '1K', '2K', '4K'],
        supportedRatios: [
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
        ],
        maxObjects: 10,
        maxCharacters: 4,
        maxStyles: 0,
        supportsVideo: true,
        outputFormats: ['images-and-text', 'images-only'],
        supportsTemperature: true,
        thinkingLevels: ['minimal', 'high'],
        supportsIncludeThoughts: true,
        supportsGoogleSearch: true,
        supportsImageSearch: true,
        supportsPerPartMediaResolution: true,
    },
    'gemini-3.1-flash-lite-image': {
        supportedSizes: ['1K'],
        supportedRatios: [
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
        ],
        maxObjects: 14,
        maxCharacters: 0,
        maxStyles: 0,
        supportsVideo: true,
        outputFormats: ['images-and-text', 'images-only'],
        supportsTemperature: true,
        thinkingLevels: ['minimal', 'high'],
        supportsIncludeThoughts: true,
        supportsGoogleSearch: false,
        supportsImageSearch: false,
        supportsPerPartMediaResolution: true,
    },
    'gemini-3-pro-image': {
        supportedSizes: ['1K', '2K', '4K'],
        supportedRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '2:3', '3:2', '21:9', '4:5', '5:4'],
        maxObjects: 6,
        maxCharacters: 5,
        maxStyles: 3,
        supportsVideo: false,
        outputFormats: ['images-and-text', 'images-only'],
        supportsTemperature: true,
        thinkingLevels: ['disabled'],
        supportsIncludeThoughts: true,
        supportsGoogleSearch: true,
        supportsImageSearch: false,
        supportsPerPartMediaResolution: true,
    },
    'gemini-2.5-flash-image': {
        supportedSizes: [],
        supportedRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '2:3', '3:2', '21:9', '4:5', '5:4'],
        maxObjects: 3,
        maxCharacters: 0,
        maxStyles: 0,
        supportsVideo: false,
        outputFormats: ['images-and-text', 'images-only'],
        supportsTemperature: true,
        thinkingLevels: ['disabled'],
        supportsIncludeThoughts: false,
        supportsGoogleSearch: false,
        supportsImageSearch: false,
        supportsPerPartMediaResolution: false,
    },
};

export interface ModelQuotaSpec {
    defaultRpm: number;
    defaultTpm: number;
    recommendedStaggerMs: number;
}

export const MODEL_QUOTA_SPECS: Record<ImageModel, ModelQuotaSpec> = {
    'gemini-nano-banana-3': {
        defaultRpm: 15,
        defaultTpm: 200000,
        recommendedStaggerMs: 1200,
    },
    'gemini-nano-banana-2.1': {
        defaultRpm: 15,
        defaultTpm: 200000,
        recommendedStaggerMs: 1200,
    },
    'gemini-3.1-flash-image': {
        defaultRpm: 15,
        defaultTpm: 200000,
        recommendedStaggerMs: 1200,
    },
    'gemini-3.1-flash-lite-image': {
        defaultRpm: 15,
        defaultTpm: 200000,
        recommendedStaggerMs: 800,
    },
    'gemini-3-pro-image': {
        defaultRpm: 2,
        defaultTpm: 32000,
        recommendedStaggerMs: 5000,
    },
    'gemini-2.5-flash-image': {
        defaultRpm: 15,
        defaultTpm: 200000,
        recommendedStaggerMs: 1200,
    },
};

export const getModelQuotaSpec = (model?: string | null): ModelQuotaSpec => {
    if (!model) {
        return MODEL_QUOTA_SPECS['gemini-nano-banana-3'];
    }
    const normalizedModel = model.replace(/-preview$/i, '') as ImageModel;
    if (MODEL_QUOTA_SPECS[normalizedModel]) {
        return MODEL_QUOTA_SPECS[normalizedModel];
    }
    if (model.toLowerCase().includes('pro')) {
        return MODEL_QUOTA_SPECS['gemini-3-pro-image'];
    }
    return MODEL_QUOTA_SPECS['gemini-nano-banana-3'];
};

// Legacy model aliases for backwards compatibility with deprecated preview strings
const legacyModelCapabilities = MODEL_CAPABILITIES as Record<string, ModelCapability>;
legacyModelCapabilities['gemini-nano-banana-3-preview'] = MODEL_CAPABILITIES['gemini-nano-banana-3'];
legacyModelCapabilities['gemini-nano-banana-2.1-preview'] = MODEL_CAPABILITIES['gemini-nano-banana-2.1'];
legacyModelCapabilities['gemini-3.1-flash-image-preview'] = MODEL_CAPABILITIES['gemini-3.1-flash-image'];
legacyModelCapabilities['gemini-3.1-flash-lite-image-preview'] = MODEL_CAPABILITIES['gemini-3.1-flash-lite-image'];
legacyModelCapabilities['gemini-3-pro-image-preview'] = MODEL_CAPABILITIES['gemini-3-pro-image'];
