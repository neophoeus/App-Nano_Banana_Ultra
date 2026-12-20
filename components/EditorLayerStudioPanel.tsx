import React from 'react';
import type { EditorLayerItem, Nb3TextEditSpec } from '../types';
import { normalizeHexColorCode } from '../utils/creativeDirectives';
import { EditorSvgInspectorPanel } from './EditorSvgInspectorPanel';

const FONT_PRESETS = ['Inter', 'Playfair Display', 'Bebas Neue', 'Space Grotesk', 'Noto Sans'] as const;

const SAFE_LAYER_DOWNLOAD_HREF_PATTERN =
    /^(?:data:image\/(?:png|jpeg|webp|gif|svg\+xml)[;,]|blob:|\/api\/load-image\?|https?:\/\/)/i;

function isSafeLayerDownloadHref(url: string): boolean {
    return typeof url === 'string' && SAFE_LAYER_DOWNLOAD_HREF_PATTERN.test(url.trim());
}

interface EditorTextRetouchInspectorProps {
    spec: Nb3TextEditSpec;
    onChange: (next: Nb3TextEditSpec) => void;
    onClose: () => void;
    disabled?: boolean;
    t: (key: string) => string;
}

export const EditorTextRetouchInspector: React.FC<EditorTextRetouchInspectorProps> = ({
    spec,
    onChange,
    onClose,
    disabled = false,
    t,
}) => {
    const rawHex = spec.brandHex || '';
    const trimmedHex = rawHex.trim();
    const normalizedHex = trimmedHex ? normalizeHexColorCode(trimmedHex) : null;
    const isHexInvalid = trimmedHex.length > 0 && normalizedHex === null;

    return (
        <div
            data-testid="nb3-text-retouch-inspector"
            className="nbu-toolbar-shell pointer-events-auto flex w-72 flex-col gap-3 rounded-2xl p-3.5 text-xs text-gray-800 shadow-2xl backdrop-blur-md dark:text-gray-100"
        >
            <div className="flex items-start justify-between gap-2">
                <div>
                    <div className="flex items-center gap-1.5 font-bold text-gray-900 dark:text-white">
                        <svg
                            className="h-4 w-4 text-amber-500"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <path d="M4 7V4h16v3" />
                            <path d="M9 20h6" />
                            <path d="M12 4v16" />
                        </svg>
                        <span>{t('nb3TextRetouchTitle')}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
                        {t('nb3TextRetouchHint')}
                    </p>
                </div>
                <button
                    type="button"
                    data-testid="nb3-text-retouch-close"
                    onClick={onClose}
                    className="rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-200/70 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"
                    aria-label={t('editorKeep')}
                >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                </button>
            </div>

            <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                    {t('nb3TextRetouchTargetLabel')}
                </label>
                <input
                    data-testid="nb3-text-retouch-target"
                    type="text"
                    value={spec.targetText}
                    disabled={disabled}
                    onChange={(event) => onChange({ ...spec, targetText: event.target.value })}
                    placeholder={t('nb3TextRetouchTargetPlaceholder')}
                    className="rounded-lg border border-gray-300 bg-white/90 px-2.5 py-1.5 text-xs text-gray-900 outline-none focus:border-amber-500 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900/90 dark:text-gray-100"
                />
            </div>

            <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                    {t('nb3TextRetouchOriginalLabel')}
                </label>
                <input
                    data-testid="nb3-text-retouch-original"
                    type="text"
                    value={spec.originalText || ''}
                    disabled={disabled}
                    onChange={(event) => onChange({ ...spec, originalText: event.target.value })}
                    placeholder={t('nb3TextRetouchOriginalPlaceholder')}
                    className="rounded-lg border border-gray-300 bg-white/90 px-2.5 py-1.5 text-xs text-gray-900 outline-none focus:border-amber-500 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900/90 dark:text-gray-100"
                />
            </div>

            <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                    {t('nb3TextRetouchFontLabel')}
                </label>
                <div className="flex flex-wrap gap-1">
                    {FONT_PRESETS.map((preset) => {
                        const isSelected = (spec.fontFamily || '').trim().toLowerCase() === preset.toLowerCase();
                        return (
                            <button
                                key={preset}
                                type="button"
                                disabled={disabled}
                                onClick={() => onChange({ ...spec, fontFamily: isSelected ? '' : preset })}
                                className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors disabled:opacity-50 ${
                                    isSelected
                                        ? 'border-amber-500 bg-amber-500 text-black'
                                        : 'border-gray-300 bg-white/70 text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800/70 dark:text-gray-300 dark:hover:bg-gray-700'
                                }`}
                            >
                                {preset}
                            </button>
                        );
                    })}
                </div>
                <input
                    data-testid="nb3-text-retouch-font"
                    type="text"
                    value={spec.fontFamily || ''}
                    disabled={disabled}
                    onChange={(event) => onChange({ ...spec, fontFamily: event.target.value })}
                    placeholder={t('nb3TextRetouchFontCustomPlaceholder')}
                    className="rounded-lg border border-gray-300 bg-white/90 px-2.5 py-1.5 text-xs text-gray-900 outline-none focus:border-amber-500 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900/90 dark:text-gray-100"
                />
            </div>

            <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                    {t('nb3TextRetouchColorLabel')}
                </label>
                <div className="flex items-center gap-2">
                    <span
                        className="h-6 w-6 shrink-0 rounded-md border border-gray-300 dark:border-gray-600"
                        style={{ backgroundColor: normalizedHex || 'transparent' }}
                        aria-hidden="true"
                    />
                    <input
                        data-testid="nb3-text-retouch-color"
                        type="text"
                        value={rawHex}
                        disabled={disabled}
                        onChange={(event) => onChange({ ...spec, brandHex: event.target.value })}
                        placeholder="#FF00AA"
                        className={`min-w-0 flex-1 rounded-lg border bg-white/90 px-2.5 py-1.5 font-mono text-xs text-gray-900 outline-none disabled:opacity-50 dark:bg-gray-900/90 dark:text-gray-100 ${
                            isHexInvalid
                                ? 'border-red-500 focus:border-red-500'
                                : 'border-gray-300 focus:border-amber-500 dark:border-gray-700'
                        }`}
                    />
                </div>
                {isHexInvalid ? (
                    <span className="text-[10px] font-medium text-red-500 dark:text-red-400">
                        {t('nb3TextRetouchColorInvalid')}
                    </span>
                ) : null}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-gray-700 dark:text-gray-300">
                <input
                    data-testid="nb3-text-retouch-preserve-style"
                    type="checkbox"
                    checked={spec.preserveSceneStyle !== false}
                    disabled={disabled}
                    onChange={(event) => onChange({ ...spec, preserveSceneStyle: event.target.checked })}
                    className="h-3.5 w-3.5 rounded border-gray-300 text-amber-500 accent-amber-500"
                />
                <span>{t('nb3TextRetouchPreserveStyle')}</span>
            </label>

            <div className="flex justify-end border-t border-gray-200 pt-2 dark:border-gray-700/70">
                <button
                    type="button"
                    data-testid="nb3-text-retouch-clear"
                    disabled={disabled}
                    onClick={() =>
                        onChange({
                            targetText: '',
                            originalText: '',
                            fontFamily: '',
                            brandHex: '',
                            preserveSceneStyle: true,
                        })
                    }
                    className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-gray-600 transition-colors hover:bg-gray-200/70 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-800"
                >
                    {t('nb3TextRetouchClear')}
                </button>
            </div>
        </div>
    );
};

interface EditorLayerStudioPanelProps {
    layers: EditorLayerItem[];
    selectedLayerId: string | null;
    onSelectLayer: (layerId: string) => void;
    onToggleLayerVisibility: (layerId: string) => void;
    onMoveLayer?: (layerId: string, direction: 'up' | 'down') => void;
    onDeleteLayer?: (layerId: string) => void;
    onUpdateLayer?: (layerId: string, patch: Partial<EditorLayerItem>) => void;
    onResetLayerTransform?: (layerId: string) => void;
    onFlattenLayers?: () => void;
    onHarmonizeLayers?: () => void;
    onEditLayerInRetouch: (layer: EditorLayerItem) => void;
    showCheckerboard: boolean;
    onToggleCheckerboard: () => void;
    onRunStudioTask: (task: 'layer_decomposition' | 'transparent_cutout' | 'svg_layering') => void;
    isNb3Model: boolean;
    isGenerating: boolean;
    t: (key: string) => string;
}

function resolveDownloadExtension(mimeType: string): string {
    const normalized = mimeType.toLowerCase();
    if (normalized === 'image/svg+xml') return 'svg';
    if (normalized === 'image/jpeg') return 'jpg';
    if (normalized === 'image/webp') return 'webp';
    return 'png';
}

export const EditorLayerStudioPanel: React.FC<EditorLayerStudioPanelProps> = ({
    layers,
    selectedLayerId,
    onSelectLayer,
    onToggleLayerVisibility,
    onMoveLayer,
    onDeleteLayer,
    onUpdateLayer,
    onResetLayerTransform,
    onFlattenLayers,
    onHarmonizeLayers,
    onEditLayerInRetouch,
    showCheckerboard,
    onToggleCheckerboard,
    onRunStudioTask,
    isNb3Model,
    isGenerating,
    t,
}) => {
    const selectedLayer = layers.find((layer) => layer.id === selectedLayerId) || layers[0] || null;
    const isSelectedSvg = selectedLayer?.mimeType.toLowerCase() === 'image/svg+xml';

    return (
        <aside
            data-testid="editor-layers-panel"
            className="nbu-toolbar-shell pointer-events-auto flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-2xl p-3.5 text-xs text-gray-800 shadow-2xl backdrop-blur-md dark:text-gray-100"
        >
            <div className="flex items-start justify-between gap-2">
                <div>
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-gray-900 dark:text-white">
                        <svg
                            className="h-4 w-4 text-amber-500"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
                            <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
                            <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
                        </svg>
                        <span>{t('nb3LayersTitle')}</span>
                    </h3>
                    <p className="mt-0.5 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
                        {t('nb3LayersSubtitle')}
                    </p>
                </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-gray-200 bg-white/60 px-2.5 py-2 text-[11px] font-semibold dark:border-gray-700/80 dark:bg-gray-900/50">
                <span>{t('nb3LayersCheckerboard')}</span>
                <input
                    data-testid="editor-layers-checkerboard-toggle"
                    type="checkbox"
                    checked={showCheckerboard}
                    onChange={onToggleCheckerboard}
                    className="h-3.5 w-3.5 accent-amber-500"
                />
            </label>

            <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-0.5 nbu-scrollbar-subtle">
                {layers.length === 0 ? (
                    <div
                        data-testid="editor-layers-empty"
                        className="rounded-xl border border-dashed border-gray-300 px-3 py-5 text-center text-[11px] leading-relaxed text-gray-500 dark:border-gray-700 dark:text-gray-400"
                    >
                        {t('nb3LayersEmpty')}
                    </div>
                ) : (
                    layers.map((layer, index) => {
                        const isSelected = selectedLayer?.id === layer.id;
                        const ext = resolveDownloadExtension(layer.mimeType);
                        const formatBadge = ext.toUpperCase();
                        return (
                            <div
                                key={layer.id}
                                data-testid={`editor-layer-item-${layer.id}`}
                                className={`flex items-center gap-2 rounded-xl border p-1.5 transition-colors ${
                                    isSelected
                                        ? 'border-amber-500 bg-amber-50/80 dark:bg-amber-950/30'
                                        : 'border-gray-200 bg-white/70 hover:bg-gray-50 dark:border-gray-700/80 dark:bg-gray-900/60 dark:hover:bg-gray-800/80'
                                }`}
                            >
                                <button
                                    type="button"
                                    onClick={() => onSelectLayer(layer.id)}
                                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                >
                                    <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-gray-300 bg-checkerboard dark:border-gray-600">
                                        <img
                                            src={layer.imageUrl}
                                            alt={layer.label}
                                            className={`h-full w-full object-contain ${layer.visible ? '' : 'opacity-30'}`}
                                        />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate text-[11px] font-bold text-gray-900 dark:text-gray-100">
                                            {layer.label}
                                        </div>
                                        <span className="inline-block rounded bg-gray-200 px-1 py-0.5 font-mono text-[9px] font-bold text-gray-700 dark:bg-gray-700 dark:text-gray-200">
                                            {formatBadge}
                                        </span>
                                    </div>
                                </button>

                                <div className="flex shrink-0 items-center gap-0.5">
                                    {onMoveLayer ? (
                                        <>
                                            <button
                                                type="button"
                                                data-testid={`editor-layer-up-${layer.id}`}
                                                aria-label={t('nb3LayersMoveUp')}
                                                title={t('nb3LayersMoveUp')}
                                                disabled={index === layers.length - 1}
                                                onClick={() => onMoveLayer(layer.id, 'up')}
                                                className="rounded-md p-1 text-gray-500 transition-colors hover:bg-gray-200 hover:text-gray-900 disabled:opacity-30 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-white"
                                            >
                                                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="m18 15-6-6-6 6" />
                                                </svg>
                                            </button>
                                            <button
                                                type="button"
                                                data-testid={`editor-layer-down-${layer.id}`}
                                                aria-label={t('nb3LayersMoveDown')}
                                                title={t('nb3LayersMoveDown')}
                                                disabled={index === 0}
                                                onClick={() => onMoveLayer(layer.id, 'down')}
                                                className="rounded-md p-1 text-gray-500 transition-colors hover:bg-gray-200 hover:text-gray-900 disabled:opacity-30 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-white"
                                            >
                                                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
                                                </svg>
                                            </button>
                                        </>
                                    ) : null}

                                    <button
                                        type="button"
                                        data-testid={`editor-layer-toggle-${layer.id}`}
                                        aria-label={layer.visible ? t('nb3LayersHideLayer') : t('nb3LayersShowLayer')}
                                        aria-pressed={layer.visible}
                                        onClick={() => onToggleLayerVisibility(layer.id)}
                                        className={`rounded-lg p-1 transition-colors ${
                                            layer.visible
                                                ? 'text-amber-600 hover:bg-amber-100 dark:text-amber-400 dark:hover:bg-amber-900/40'
                                                : 'text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
                                        }`}
                                    >
                                        {layer.visible ? (
                                            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                                                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                                                <circle cx="12" cy="12" r="3" />
                                            </svg>
                                        ) : (
                                            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                                                <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                                                <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                                                <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                                                <line x1="2" x2="22" y1="2" y2="22" />
                                            </svg>
                                        )}
                                    </button>

                                    {isSafeLayerDownloadHref(layer.imageUrl) ? (
                                        <a
                                            data-testid={`editor-layer-download-${layer.id}`}
                                            href={layer.imageUrl}
                                            download={`layer-${index + 1}.${ext}`}
                                            title={t('nb3LayersDownload')}
                                            aria-label={t('nb3LayersDownload')}
                                            className="rounded-lg p-1 text-gray-500 transition-colors hover:bg-gray-200 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-white"
                                        >
                                            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                                <polyline points="7 10 12 15 17 10" />
                                                <line x1="12" x2="12" y1="15" y2="3" />
                                            </svg>
                                        </a>
                                    ) : (
                                        <span
                                            data-testid={`editor-layer-download-${layer.id}`}
                                            aria-disabled="true"
                                            title={t('nb3LayersDownload')}
                                            className="cursor-not-allowed rounded-lg p-1 text-gray-300 dark:text-gray-600"
                                        >
                                            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                                <polyline points="7 10 12 15 17 10" />
                                                <line x1="12" x2="12" y1="15" y2="3" />
                                            </svg>
                                        </span>
                                    )}

                                    {onDeleteLayer ? (
                                        <button
                                            type="button"
                                            data-testid={`editor-layer-delete-${layer.id}`}
                                            aria-label={t('nb3LayersDelete')}
                                            title={t('nb3LayersDelete')}
                                            onClick={() => onDeleteLayer(layer.id)}
                                            className="rounded-md p-1 text-gray-400 transition-colors hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-900/40 dark:hover:text-red-300"
                                        >
                                            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                                            </svg>
                                        </button>
                                    ) : null}
                                </div>
                            </div>
                        );
                    })
                )}
            </div>

            {selectedLayer ? (
                <div className="flex flex-col gap-2">
                    {onUpdateLayer ? (
                        <div className="flex flex-col gap-1.5 rounded-xl border border-gray-200 bg-white/60 p-2 text-[10px] dark:border-gray-700/80 dark:bg-gray-900/50">
                            <div className="flex items-center justify-between">
                                <span className="font-bold uppercase tracking-[0.14em] text-gray-500 dark:text-gray-400">
                                    {t('nb3LayersTransformTitle')}
                                </span>
                                {onResetLayerTransform ? (
                                    <button
                                        type="button"
                                        data-testid="editor-layer-reset-transform"
                                        onClick={() => onResetLayerTransform(selectedLayer.id)}
                                        className="font-semibold text-amber-600 hover:underline dark:text-amber-400"
                                    >
                                        {t('nb3LayersResetTransform')}
                                    </button>
                                ) : null}
                            </div>
                            <label className="flex items-center gap-2">
                                <span className="w-14 shrink-0 text-gray-600 dark:text-gray-300">
                                    {t('nb3LayersOpacity')}
                                </span>
                                <input
                                    data-testid="editor-layer-opacity-slider"
                                    type="range"
                                    min={0}
                                    max={100}
                                    step={1}
                                    value={Math.round((selectedLayer.opacity ?? 1) * 100)}
                                    onChange={(e) =>
                                        onUpdateLayer(selectedLayer.id, { opacity: Number(e.target.value) / 100 })
                                    }
                                    className="flex-1 accent-amber-500"
                                />
                                <span className="w-8 text-right font-mono">
                                    {Math.round((selectedLayer.opacity ?? 1) * 100)}%
                                </span>
                            </label>
                            <label className="flex items-center gap-2">
                                <span className="w-14 shrink-0 text-gray-600 dark:text-gray-300">
                                    {t('nb3LayersScale')}
                                </span>
                                <input
                                    data-testid="editor-layer-scale-slider"
                                    type="range"
                                    min={0.25}
                                    max={3}
                                    step={0.05}
                                    value={selectedLayer.scale ?? 1}
                                    onChange={(e) => onUpdateLayer(selectedLayer.id, { scale: Number(e.target.value) })}
                                    className="flex-1 accent-amber-500"
                                />
                                <span className="w-8 text-right font-mono">
                                    {(selectedLayer.scale ?? 1).toFixed(2)}x
                                </span>
                            </label>
                            <label className="flex items-center gap-2">
                                <span className="w-14 shrink-0 text-gray-600 dark:text-gray-300">
                                    {t('nb3LayersRotation')}
                                </span>
                                <input
                                    data-testid="editor-layer-rotation-slider"
                                    type="range"
                                    min={-180}
                                    max={180}
                                    step={1}
                                    value={Math.round(selectedLayer.rotation ?? 0)}
                                    onChange={(e) =>
                                        onUpdateLayer(selectedLayer.id, { rotation: Number(e.target.value) })
                                    }
                                    className="flex-1 accent-amber-500"
                                />
                                <span className="w-8 text-right font-mono">
                                    {Math.round(selectedLayer.rotation ?? 0)}°
                                </span>
                            </label>
                        </div>
                    ) : null}

                    {isSelectedSvg && onUpdateLayer ? (
                        <EditorSvgInspectorPanel
                            svgDataUrl={selectedLayer.imageUrl}
                            layerLabel={selectedLayer.label}
                            onChangeSvgDataUrl={(nextDataUrl) =>
                                onUpdateLayer(selectedLayer.id, { imageUrl: nextDataUrl })
                            }
                            disabled={isGenerating}
                            t={t}
                        />
                    ) : null}

                    <button
                        type="button"
                        data-testid={`editor-layer-retouch-${selectedLayer.id}`}
                        disabled={isGenerating}
                        onClick={() => onEditLayerInRetouch(selectedLayer)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-[11px] font-bold text-amber-700 transition-colors hover:bg-amber-500/25 disabled:opacity-50 dark:text-amber-300"
                    >
                        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                        </svg>
                        <span>{t('nb3LayersEditInRetouch')}</span>
                    </button>
                </div>
            ) : null}

            {layers.length > 0 && (onFlattenLayers || onHarmonizeLayers) ? (
                <div className="flex gap-1.5">
                    {onFlattenLayers ? (
                        <button
                            type="button"
                            data-testid="editor-layers-flatten-btn"
                            disabled={isGenerating}
                            onClick={onFlattenLayers}
                            className="flex-1 rounded-xl border border-gray-300 bg-white/80 px-2.5 py-2 text-[11px] font-bold text-gray-800 transition-colors hover:border-amber-500 hover:bg-amber-50 disabled:opacity-45 dark:border-gray-700 dark:bg-gray-800/80 dark:text-gray-100"
                        >
                            {t('nb3LayersFlattenPng')}
                        </button>
                    ) : null}
                    {onHarmonizeLayers ? (
                        <button
                            type="button"
                            data-testid="editor-nb3-action-harmonize"
                            disabled={isGenerating || !isNb3Model}
                            onClick={onHarmonizeLayers}
                            className="flex-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2.5 py-2 text-[11px] font-bold text-amber-800 transition-colors hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-45 dark:text-amber-200"
                        >
                            {t('nb3LayersHarmonize')}
                        </button>
                    ) : null}
                </div>
            ) : null}

            <div className="border-t border-gray-200 pt-2.5 dark:border-gray-700/70">
                <div className="mb-2 text-[10px] font-black uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                    {t('nb3LayersActionsTitle')}
                </div>
                {!isNb3Model ? (
                    <div
                        data-testid="editor-layers-model-notice"
                        className="mb-2 rounded-lg border border-amber-500/30 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                    >
                        {t('nb3RequiresModelNotice')}
                    </div>
                ) : null}
                <div className="flex flex-col gap-1.5">
                    <button
                        type="button"
                        data-testid="editor-nb3-action-decompose"
                        disabled={isGenerating || !isNb3Model}
                        onClick={() => onRunStudioTask('layer_decomposition')}
                        className="flex w-full items-center justify-between rounded-xl border border-gray-300 bg-white/80 px-3 py-2 text-[11px] font-bold text-gray-800 transition-colors hover:border-amber-500 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-gray-700 dark:bg-gray-800/80 dark:text-gray-100 dark:hover:border-amber-500/60 dark:hover:bg-gray-800"
                    >
                        <span>{t('nb3LayersDecompose')}</span>
                        <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400">PNG x3-6</span>
                    </button>
                    <button
                        type="button"
                        data-testid="editor-nb3-action-cutout"
                        disabled={isGenerating || !isNb3Model}
                        onClick={() => onRunStudioTask('transparent_cutout')}
                        className="flex w-full items-center justify-between rounded-xl border border-gray-300 bg-white/80 px-3 py-2 text-[11px] font-bold text-gray-800 transition-colors hover:border-amber-500 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-gray-700 dark:bg-gray-800/80 dark:text-gray-100 dark:hover:border-amber-500/60 dark:hover:bg-gray-800"
                    >
                        <span>{t('nb3LayersCutout')}</span>
                        <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400">RGBA</span>
                    </button>
                    <button
                        type="button"
                        data-testid="editor-nb3-action-svg"
                        disabled={isGenerating || !isNb3Model}
                        onClick={() => onRunStudioTask('svg_layering')}
                        className="flex w-full items-center justify-between rounded-xl border border-gray-300 bg-white/80 px-3 py-2 text-[11px] font-bold text-gray-800 transition-colors hover:border-amber-500 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-gray-700 dark:bg-gray-800/80 dark:text-gray-100 dark:hover:border-amber-500/60 dark:hover:bg-gray-800"
                    >
                        <span>{t('nb3LayersSvg')}</span>
                        <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400">SVG+PNG</span>
                    </button>
                </div>
            </div>
        </aside>
    );
};
