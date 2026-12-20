export type GenerationModeKind =
    | 'text-to-image'
    | 'reference-image-generation'
    | 'follow-up-edit'
    | 'editor-edit'
    | 'retouch'
    | 'reframe'
    | 'revolve'
    | 'upscale'
    | 'layer-decomposition'
    | 'transparent-cutout'
    | 'svg-layering'
    | 'unknown';

const normalizeModeValue = (mode?: string | null): string => mode?.trim().toLowerCase() || '';

const includesAny = (value: string, candidates: string[]): boolean =>
    candidates.some((candidate) => value.includes(candidate));

export type CanonicalEditorMode =
    | 'Magic Erase'
    | 'Object Reposition'
    | 'Layer Harmonize'
    | 'Revolve Hard Mask';

export const normalizeEditorModeLabel = (mode?: string | null): CanonicalEditorMode | string => {
    const raw = mode?.trim() || '';
    const lower = raw.toLowerCase();
    if (lower === 'magic erase' || lower === 'magic-erase') return 'Magic Erase';
    if (lower === 'object reposition' || lower === 'object-reposition') return 'Object Reposition';
    if (lower === 'layer harmonize' || lower === 'layer-harmonize') return 'Layer Harmonize';
    if (lower === 'revolve hard mask' || lower === 'revolve-hard-mask') return 'Revolve Hard Mask';
    return raw;
};

export const normalizeGenerationModeKind = (mode?: string | null): GenerationModeKind => {
    const normalizedMode = normalizeModeValue(mode);

    if (!normalizedMode) {
        return 'text-to-image';
    }

    if (includesAny(normalizedMode, ['editor edit', 'editor-edit', 'editor re-render', 'editor rerender'])) {
        return 'editor-edit';
    }

    if (includesAny(normalizedMode, ['follow-up', 'follow up', 'followup'])) {
        return 'follow-up-edit';
    }

    if (includesAny(normalizedMode, ['image to image', 'img2img', 'mixing', 'reference image'])) {
        return 'reference-image-generation';
    }

    if (includesAny(normalizedMode, ['text to image', 'text-to-image', 'txt2img'])) {
        return 'text-to-image';
    }

    if (includesAny(normalizedMode, ['direct upscale', 'direct-upscale'])) {
        return 'upscale';
    }

    if (includesAny(normalizedMode, ['layer decomposition', 'layer-decomposition'])) {
        return 'layer-decomposition';
    }

    if (includesAny(normalizedMode, ['transparent cutout', 'transparent-cutout'])) {
        return 'transparent-cutout';
    }

    if (includesAny(normalizedMode, ['svg layering', 'svg-layering'])) {
        return 'svg-layering';
    }

    if (
        includesAny(normalizedMode, [
            'inpaint',
            'inpainting',
            'retouch',
            'magic erase',
            'magic-erase',
            'object reposition',
            'object-reposition',
            'layer harmonize',
            'layer-harmonize',
        ])
    ) {
        return 'retouch';
    }

    if (includesAny(normalizedMode, ['outpaint', 'outpainting', 'reframe', 'reposition', 'upscale', 'refine'])) {
        return 'reframe';
    }

    if (
        includesAny(normalizedMode, [
            'revolve',
            'orbit',
            '3d',
            'novel-view',
            'camera-angle',
            'gaussian',
            'revolve hard mask',
            'revolve-hard-mask',
        ])
    ) {
        return 'revolve';
    }

    return 'unknown';
};

export const getGenerationModeTranslationKey = (mode?: string | null): string | null => {
    switch (normalizeGenerationModeKind(mode)) {
        case 'text-to-image':
            return 'generationModeTextToImage';
        case 'reference-image-generation':
            return 'generationModeReferenceImage';
        case 'follow-up-edit':
            return 'workspaceViewerFollowUpEdit';
        case 'editor-edit':
            return 'generationModeEditorEdit';
        case 'retouch':
            return 'modeInpaint';
        case 'reframe':
            return 'modeOutpaint';
        case 'revolve':
            return 'modeRevolve';
        case 'upscale':
            return 'generationModeDirectUpscale';
        case 'layer-decomposition':
            return 'generationModeLayerDecomposition';
        case 'transparent-cutout':
            return 'generationModeTransparentCutout';
        case 'svg-layering':
            return 'generationModeSvgLayering';
        default:
            return null;
    }
};

export const resolveGenerationModeLabel = (
    mode: string | null | undefined,
    translate: (key: string) => string,
): string => {
    const translationKey = getGenerationModeTranslationKey(mode);
    return translationKey ? translate(translationKey) : mode?.trim() || '';
};

export const isEditingGenerationMode = (mode?: string | null, editingInput?: string | null): boolean => {
    if (editingInput) {
        return true;
    }

    const kind = normalizeGenerationModeKind(mode);
    return (
        kind === 'editor-edit' ||
        kind === 'retouch' ||
        kind === 'reframe' ||
        kind === 'revolve' ||
        kind === 'upscale' ||
        kind === 'layer-decomposition' ||
        kind === 'transparent-cutout' ||
        kind === 'svg-layering'
    );
};
