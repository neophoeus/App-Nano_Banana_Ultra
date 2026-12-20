import React, { useEffect, useMemo, useState } from 'react';
import { normalizeHexColorCode } from '../utils/creativeDirectives';
import {
    applySvgInspectorEdits,
    inspectSvgDataUrl,
    rasterizeSvgDataUrlToPng,
} from '../utils/nb3SvgInspector';

interface EditorSvgInspectorPanelProps {
    svgDataUrl: string;
    layerLabel: string;
    onChangeSvgDataUrl: (nextDataUrl: string) => void;
    disabled?: boolean;
    t: (key: string) => string;
}

function triggerPngDownload(pngDataUrl: string, filename: string): void {
    const link = document.createElement('a');
    link.href = pngDataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
}

export const EditorSvgInspectorPanel: React.FC<EditorSvgInspectorPanelProps> = ({
    svgDataUrl,
    layerLabel,
    onChangeSvgDataUrl,
    disabled = false,
    t,
}) => {
    const [isExporting, setIsExporting] = useState(false);
    const [exportError, setExportError] = useState<string | null>(null);
    const [textColorDrafts, setTextColorDrafts] = useState<Record<number, string>>({});
    const [textSizeDrafts, setTextSizeDrafts] = useState<Record<number, string>>({});
    const [groupColorDrafts, setGroupColorDrafts] = useState<Record<number, string>>({});

    useEffect(() => {
        setTextColorDrafts({});
        setTextSizeDrafts({});
        setGroupColorDrafts({});
    }, [layerLabel]);

    const parsed = useMemo(() => inspectSvgDataUrl(svgDataUrl), [svgDataUrl]);

    if (!parsed) {
        return (
            <div
                data-testid="nb3-svg-inspector"
                className="rounded-xl border border-red-400/40 bg-red-50/70 p-2.5 text-[11px] text-red-700 dark:bg-red-950/30 dark:text-red-300"
            >
                {t('nb3SvgInspectorInvalid')}
            </div>
        );
    }

    const handleExportPng = async () => {
        if (isExporting || disabled) return;
        setExportError(null);
        setIsExporting(true);
        try {
            const pngUrl = await rasterizeSvgDataUrlToPng(parsed.sanitizedDataUrl, parsed.width, parsed.height);
            const safeName = layerLabel.toLowerCase().replace(/[^a-z0-9-_]+/gi, '-') || 'svg-layer';
            triggerPngDownload(pngUrl, `${safeName}.png`);
        } catch (err) {
            setExportError(err instanceof Error ? err.message : t('nb3SvgInspectorExportFailed'));
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <div
            data-testid="nb3-svg-inspector"
            className="flex flex-col gap-2.5 rounded-xl border border-amber-500/35 bg-amber-50/50 p-2.5 text-[11px] dark:bg-amber-950/20"
        >
            <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-gray-900 dark:text-amber-100">{t('nb3SvgInspectorTitle')}</div>
                <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">
                    {parsed.width}x{parsed.height}
                </span>
            </div>

            {parsed.textNodes.length > 0 ? (
                <div className="flex flex-col gap-2">
                    <div className="text-[10px] font-black uppercase tracking-[0.16em] text-gray-500 dark:text-gray-400">
                        {t('nb3SvgInspectorTextSection')}
                    </div>
                    {parsed.textNodes.map((node) => (
                        <div
                            key={`text-${node.index}`}
                            className="flex flex-col gap-1.5 rounded-lg border border-gray-200 bg-white/80 p-2 dark:border-gray-700/80 dark:bg-gray-900/70"
                        >
                            <input
                                data-testid={`nb3-svg-text-input-${node.index}`}
                                type="text"
                                value={node.text}
                                disabled={disabled}
                                onChange={(event) => {
                                    const updated = applySvgInspectorEdits(svgDataUrl, {
                                        textEdits: [{ index: node.index, text: event.target.value }],
                                    });
                                    if (updated) onChangeSvgDataUrl(updated);
                                }}
                                className="w-full rounded-md border border-gray-300 bg-white px-2 py-1 text-[11px] text-gray-900 outline-none focus:border-amber-500 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
                            />
                            <div className="flex items-center gap-2">
                                <label className="flex items-center gap-1 text-[10px] text-gray-600 dark:text-gray-300">
                                    <span>{t('nb3SvgInspectorColorLabel')}</span>
                                    <input
                                        data-testid={`nb3-svg-text-color-${node.index}`}
                                        type="text"
                                        value={textColorDrafts[node.index] ?? node.fill}
                                        disabled={disabled}
                                        onChange={(event) => {
                                            const rawVal = event.target.value;
                                            setTextColorDrafts((prev) => ({ ...prev, [node.index]: rawVal }));
                                            if (normalizeHexColorCode(rawVal)) {
                                                const updated = applySvgInspectorEdits(svgDataUrl, {
                                                    textEdits: [{ index: node.index, fill: rawVal }],
                                                });
                                                if (updated) onChangeSvgDataUrl(updated);
                                            }
                                        }}
                                        onBlur={() => {
                                            setTextColorDrafts((prev) => {
                                                if (!(node.index in prev)) return prev;
                                                const next = { ...prev };
                                                delete next[node.index];
                                                return next;
                                            });
                                        }}
                                        placeholder="#000000"
                                        className="w-20 rounded-md border border-gray-300 bg-white px-1.5 py-0.5 font-mono text-[10px] text-gray-900 outline-none focus:border-amber-500 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
                                    />
                                </label>
                                <label className="flex items-center gap-1 text-[10px] text-gray-600 dark:text-gray-300">
                                    <span>{t('nb3SvgInspectorSizeLabel')}</span>
                                    <input
                                        data-testid={`nb3-svg-text-size-${node.index}`}
                                        type="number"
                                        min={4}
                                        max={512}
                                        value={textSizeDrafts[node.index] ?? String(node.fontSize)}
                                        disabled={disabled}
                                        onChange={(event) => {
                                            const rawVal = event.target.value;
                                            setTextSizeDrafts((prev) => ({ ...prev, [node.index]: rawVal }));
                                            if (rawVal.trim() === '') return;
                                            const numeric = Number(rawVal);
                                            if (Number.isFinite(numeric) && numeric >= 4 && numeric <= 512) {
                                                const updated = applySvgInspectorEdits(svgDataUrl, {
                                                    textEdits: [{ index: node.index, fontSize: numeric }],
                                                });
                                                if (updated) onChangeSvgDataUrl(updated);
                                            }
                                        }}
                                        onBlur={() => {
                                            const draft = textSizeDrafts[node.index];
                                            if (draft !== undefined && draft.trim() !== '') {
                                                const numeric = Number(draft);
                                                if (Number.isFinite(numeric)) {
                                                    const clamped = Math.max(4, Math.min(512, numeric));
                                                    const updated = applySvgInspectorEdits(svgDataUrl, {
                                                        textEdits: [{ index: node.index, fontSize: clamped }],
                                                    });
                                                    if (updated) onChangeSvgDataUrl(updated);
                                                }
                                            }
                                            setTextSizeDrafts((prev) => {
                                                if (!(node.index in prev)) return prev;
                                                const next = { ...prev };
                                                delete next[node.index];
                                                return next;
                                            });
                                        }}
                                        className="w-16 rounded-md border border-gray-300 bg-white px-1.5 py-0.5 font-mono text-[10px] text-gray-900 outline-none focus:border-amber-500 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
                                    />
                                </label>
                            </div>
                        </div>
                    ))}
                </div>
            ) : null}

            {parsed.groupNodes.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                    <div className="text-[10px] font-black uppercase tracking-[0.16em] text-gray-500 dark:text-gray-400">
                        {t('nb3SvgInspectorGroupsSection')}
                    </div>
                    {parsed.groupNodes.map((group) => (
                        <div
                            key={`group-${group.index}`}
                            className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white/80 px-2 py-1.5 dark:border-gray-700/80 dark:bg-gray-900/70"
                        >
                            <span className="truncate font-semibold text-gray-800 dark:text-gray-200">
                                {group.label}
                            </span>
                            <input
                                data-testid={`nb3-svg-group-color-${group.index}`}
                                type="text"
                                value={groupColorDrafts[group.index] ?? group.fill}
                                disabled={disabled}
                                onChange={(event) => {
                                    const rawVal = event.target.value;
                                    setGroupColorDrafts((prev) => ({ ...prev, [group.index]: rawVal }));
                                    if (normalizeHexColorCode(rawVal)) {
                                        const updated = applySvgInspectorEdits(svgDataUrl, {
                                            groupEdits: [{ index: group.index, fill: rawVal }],
                                        });
                                        if (updated) onChangeSvgDataUrl(updated);
                                    }
                                }}
                                onBlur={() => {
                                    setGroupColorDrafts((prev) => {
                                        if (!(group.index in prev)) return prev;
                                        const next = { ...prev };
                                        delete next[group.index];
                                        return next;
                                    });
                                }}
                                placeholder="#FF00AA"
                                className="w-20 rounded-md border border-gray-300 bg-white px-1.5 py-0.5 font-mono text-[10px] text-gray-900 outline-none focus:border-amber-500 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
                            />
                        </div>
                    ))}
                </div>
            ) : null}

            {parsed.textNodes.length === 0 && parsed.groupNodes.length === 0 ? (
                <div className="rounded-lg border border-dashed border-gray-300 px-2 py-2 text-center text-[10px] text-gray-500 dark:border-gray-700 dark:text-gray-400">
                    {t('nb3SvgInspectorEmpty')}
                </div>
            ) : null}

            {exportError ? (
                <div className="text-[10px] font-medium text-red-600 dark:text-red-400">{exportError}</div>
            ) : null}

            <button
                type="button"
                data-testid="nb3-svg-export-png"
                disabled={disabled || isExporting}
                onClick={handleExportPng}
                className="flex w-full items-center justify-center rounded-lg border border-amber-500/50 bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 transition-colors hover:bg-amber-500/30 disabled:opacity-50 dark:text-amber-200"
            >
                {t('nb3SvgInspectorExportPng')}
            </button>
        </div>
    );
};
