import React, { useRef, useState, useEffect, useCallback } from 'react';
import Button from './Button';
import { EditorLayerStudioPanel, EditorTextRetouchInspector } from './EditorLayerStudioPanel';
import { WORKSPACE_EDITOR_Z_INDEX } from '../constants/workspaceOverlays';
import {
    EditorLayerItem,
    EditorMode,
    ImageSize,
    AspectRatio,
    ImageModel,
    Nb3StudioRequestPayload,
    Nb3TextEditSpec,
} from '../types';
import { Language, getTranslation } from '../utils/translations';
import { MODEL_CAPABILITIES } from '../constants';
import { analyzeOutpaintGeometry, buildEditorPrompt } from '../utils/editorPromptBuilder';
import {
    applyAsymmetricOutpaintHandleDrag,
    buildLocalizedTextEditPrompt,
    canDirectUpscaleTo8K,
    exportBinaryMaskDataUrl,
    exportFlattenedLayersDataUrl,
    exportMovedSelectionHardMaskPair,
    exportOutpaintHardMaskPair,
    exportRevolveHardMaskPair,
    hasActiveMaskShapes,
    normalizeSelectionRect,
    renderMaskShapesToCompositeCanvas,
    renderMaskShapesToOverlayCanvas,
    type MaskShape,
    type OutpaintHandleDir,
    type SelectionRect,
} from '../utils/nb3EditorStudio';
import { generateNb3PerceptionMap, segmentEditorObjects } from '../services/geminiService';
import {
    appendPointToLatestStroke,
    applyPanDelta,
    applyWheelZoomDelta,
    canRedoHistoryState,
    canUndoHistoryState,
    commitHistoryPresent,
    createHistoryState,
    drawStrokesToCanvas,
    drawTextLabelsToCanvas,
    fitImageToViewport,
    redoHistoryState,
    replaceHistoryPresent,
    resetHistoryState,
    screenPointToWorkspacePoint,
    undoHistoryState,
    type WorkspaceHistoryState,
} from '../utils/canvasWorkspace';
import {
    createGaussianPointCloudFromImage,
    renderGaussianSplatsToCanvas,
    disposeWebGL2Resources,
    clampAngle,
    type GaussianPointCloud,
} from '../utils/gaussianSplatting';

function SparklesIcon({ className = 'w-4 h-4' }: { className?: string }) {
    return (
        <svg
            className={className}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
            <path d="M5 3v4" />
            <path d="M19 17v4" />
            <path d="M3 5h4" />
            <path d="M17 19h4" />
        </svg>
    );
}

interface ImageEditorProps {
    initialImageUrl: string;
    initialPreparedSource?: {
        width: number;
        height: number;
        wasResized: boolean;
    } | null;
    initialPrompt: string;
    initialObjectImages: string[];
    initialCharacterImages: string[];
    initialRatio: AspectRatio;
    initialSize: ImageSize;
    initialBatchSize: number;
    prompt: string;
    onPromptChange: React.Dispatch<React.SetStateAction<string>>;
    objectImages: string[];
    onObjectImagesChange: React.Dispatch<React.SetStateAction<string[]>>;
    characterImages: string[];
    onCharacterImagesChange: React.Dispatch<React.SetStateAction<string[]>>;
    mode: EditorMode;
    onModeChange: (mode: EditorMode) => void;
    ratio: AspectRatio;
    onRatioChange: React.Dispatch<React.SetStateAction<AspectRatio>>;
    lockedAspectRatio?: AspectRatio | null;
    size: ImageSize;
    onSizeChange: React.Dispatch<React.SetStateAction<ImageSize>>;
    batchSize: number;
    onBatchSizeChange: React.Dispatch<React.SetStateAction<number>>;
    onGenerate: (
        prompt: string,
        imageBase64: string,
        batchSize: number,
        size: ImageSize,
        mode: string,
        objectImages?: string[],
        characterImages?: string[],
        targetRatio?: AspectRatio,
        sourceImageInput?: string,
        nb3StudioRequest?: Nb3StudioRequestPayload,
    ) => void;
    onQueueBatch?: (
        prompt: string,
        imageBase64: string,
        batchSize: number,
        size: ImageSize,
        mode: string,
        objectImages?: string[],
        characterImages?: string[],
        targetRatio?: AspectRatio,
        sourceImageInput?: string,
    ) => void | Promise<void>;
    queueBatchDisabledReason?: string | null;
    onCancel: (options?: { discardSharedContext?: boolean }) => void;
    isGenerating: boolean;
    currentLanguage?: Language;
    error?: string | null;
    onErrorClear?: () => void;
    imageModel: ImageModel;
    initialLayers?: EditorLayerItem[];
    initialNb3InteractionId?: string | null;
    leftDockTopOffset?: number | null;
}

type EditMode = EditorMode;
type RetouchMode = 'mask' | 'doodle'; // Distinguish between Masking (Inpaint) and Doodling (Sketch)
type InteractionType =
    | 'idle'
    | 'panning_viewport'
    | 'drawing'
    | 'moving_image'
    | 'rotating_image'
    | 'orbiting_revolve'
    | 'panning_revolve'
    | 'moving_selection'
    | 'dragging_layer'
    | 'resizing_outpaint_frame';

interface DrawPath {
    points: { x: number; y: number }[];
    brushSize: number;
    color: string; // Added color support
}

interface TextLabel {
    x: number;
    y: number;
    text: string;
    color: string;
}

interface DoodleOverlayState {
    paths: DrawPath[];
    texts: TextLabel[];
}

interface ViewportState {
    x: number;
    y: number;
    zoom: number;
}

const DOODLE_COLORS = ['#ef4444', '#eab308', '#3b82f6', '#22c55e', '#ffffff']; // Red, Yellow, Blue, Green, White

const normalizeVisibleTextLabels = (labels: TextLabel[]): string[] =>
    Array.from(new Set(labels.map((label) => label.text.trim()).filter((label) => label.length > 0)));

const ImageEditor: React.FC<ImageEditorProps> = ({
    initialImageUrl,
    initialPreparedSource = null,
    initialPrompt,
    initialObjectImages,
    initialCharacterImages,
    initialRatio,
    initialSize,
    prompt,
    onPromptChange,
    objectImages,
    onObjectImagesChange,
    characterImages,
    onCharacterImagesChange,
    mode,
    onModeChange,
    ratio,
    onRatioChange,
    lockedAspectRatio = null,
    size,
    onSizeChange,
    batchSize,
    onGenerate,
    onQueueBatch,
    queueBatchDisabledReason = null,
    onCancel,
    isGenerating,
    currentLanguage = 'en' as Language,
    error,
    onErrorClear,
    imageModel,
    initialLayers,
    initialNb3InteractionId = null,
    leftDockTopOffset = null,
}) => {
    const t = (key: string) => getTranslation(currentLanguage, key);
    const isNb3Model = imageModel === 'gemini-nano-banana-3';
    const [activeSourceUrl, setActiveSourceUrl] = useState<string>(initialImageUrl);
    const activeSourceUrlRef = useRef<string>(initialImageUrl);
    const prevActiveSourceUrlRef = useRef<string>(initialImageUrl);
    const isMountedRef = useRef(true);
    const isCompositingLayersRef = useRef(false);
    const [isCompositingLayers, setIsCompositingLayers] = useState(false);
    const [studioInlineNotice, setStudioInlineNotice] = useState<string | null>(null);
    const isDraggingOutpaintRatioRef = useRef(false);
    const [activeNb3InteractionId, setActiveNb3InteractionId] = useState<string | null>(initialNb3InteractionId);
    const [stayInEditor, setStayInEditor] = useState(false);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        activeSourceUrlRef.current = activeSourceUrl;
    }, [activeSourceUrl]);

    useEffect(() => {
        setActiveSourceUrl(initialImageUrl);
    }, [initialImageUrl]);

    useEffect(() => {
        setActiveNb3InteractionId(isNb3Model ? (initialNb3InteractionId ?? null) : null);
    }, [initialNb3InteractionId, isNb3Model]);

    const withNb3SessionFlags = useCallback(
        (req: Nb3StudioRequestPayload): Nb3StudioRequestPayload => {
            if (!stayInEditor) {
                return req;
            }
            const allowsPreviousId =
                req.task === 'hard_mask_edit' ||
                req.task === 'layer_decomposition' ||
                req.task === 'transparent_cutout';
            return {
                ...req,
                keepEditorOpen: true,
                ...(allowsPreviousId && activeNb3InteractionId
                    ? { previousInteractionId: activeNb3InteractionId }
                    : {}),
            };
        },
        [activeNb3InteractionId, stayInEditor],
    );

    // --- Core State ---
    const [retouchMode, setRetouchMode] = useState<RetouchMode>('mask'); // Default to Mask (original behavior)
    // Enforce model constraints dynamically
    useEffect(() => {
        try {
            const caps = MODEL_CAPABILITIES[imageModel];
            if (!caps) {
                console.error('Missing model capabilities for:', imageModel);
                return;
            }
            if (caps.supportedSizes.length > 0 && !caps.supportedSizes.includes(size)) {
                onSizeChange(caps.supportedSizes[0] || '1K');
            }
            if (!caps.supportedRatios.includes(ratio) && (!lockedAspectRatio || ratio !== lockedAspectRatio)) {
                onRatioChange('1:1');
            }
            if (objectImages.length > caps.maxObjects) {
                onObjectImagesChange((prev) => prev.slice(0, caps.maxObjects));
            }
            if (characterImages.length > caps.maxCharacters) {
                onCharacterImagesChange((prev) => prev.slice(0, caps.maxCharacters));
            }
        } catch (err) {
            console.error('Error in constraints useEffect:', err);
        }
    }, [
        characterImages,
        imageModel,
        objectImages,
        onCharacterImagesChange,
        onObjectImagesChange,
        onRatioChange,
        onSizeChange,
        ratio,
        size,
        lockedAspectRatio,
    ]);

    // --- Image & Canvas Data ---
    const [imgElement, setImgElement] = useState<HTMLImageElement | null>(null);
    const [originalDims, setOriginalDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
    const loadedSourceUrlRef = useRef<string | null>(null);

    // --- Dynamic Brush Scaling ---
    // Calculates a multiplier based on image size relative to 1K (1024px).
    // This ensures a "5px" stroke looks proportionally similar on 4K as it does on 1K.
    const resolutionScale = Math.max(1, Math.max(originalDims.w, originalDims.h) / 1024);

    // --- Viewport State (Global Zoom/Pan) ---
    const [viewport, setViewport] = useState<ViewportState>({ x: 0, y: 0, zoom: 0.5 });

    // --- Tools State ---
    const [activeTool, setActiveTool] = useState<
        'pan' | 'brush' | 'rect' | 'lasso' | 'smart-select' | 'move-selection' | 'eraser' | 'pen' | 'text'
    >('brush');

    // Mask State
    const [brushSize, setBrushSize] = useState(40);
    const [maskHistory, setMaskHistory] = useState<WorkspaceHistoryState<MaskShape[]>>(() => createHistoryState([]));
    const [invertMask, setInvertMask] = useState(false);
    const [maskDilationPx, setMaskDilationPx] = useState<number>(0);
    const [draftRect, setDraftRect] = useState<SelectionRect | null>(null);
    const draftRectRef = useRef<SelectionRect | null>(null);
    const rectDragStartRef = useRef<{ x: number; y: number } | null>(null);
    const [draftLassoPoints, setDraftLassoPoints] = useState<{ x: number; y: number }[] | null>(null);
    const draftLassoPointsRef = useRef<{ x: number; y: number }[] | null>(null);
    const [smartSelectQuery, setSmartSelectQuery] = useState('');
    const [isSegmenting, setIsSegmenting] = useState(false);
    const [selectionMoveOffset, setSelectionMoveOffset] = useState<{ dx: number; dy: number; scale: number }>({
        dx: 0,
        dy: 0,
        scale: 1,
    });
    const clearDraftRectState = useCallback(() => {
        rectDragStartRef.current = null;
        draftRectRef.current = null;
        setDraftRect(null);
        draftLassoPointsRef.current = null;
        setDraftLassoPoints(null);
    }, []);
    const lastLayerStudioTaskRef = useRef<'layer_decomposition' | 'transparent_cutout' | 'svg_layering'>(
        'layer_decomposition',
    );
    const [showTextRetouchInspector, setShowTextRetouchInspector] = useState(false);
    const [textEditSpec, setTextEditSpec] = useState<Nb3TextEditSpec>({
        targetText: '',
        originalText: '',
        fontFamily: '',
        brandHex: '',
        preserveSceneStyle: true,
    });

    // NB3 Direct Upscale (Outpaint mode)
    const [isDirectUpscaleEnabled, setIsDirectUpscaleEnabled] = useState(false);

    // Layer Studio State
    const [layers, setLayers] = useState<EditorLayerItem[]>(() => initialLayers ?? []);
    const [selectedLayerId, setSelectedLayerId] = useState<string | null>(() => initialLayers?.[0]?.id ?? null);
    const [showLayerCheckerboard, setShowLayerCheckerboard] = useState(true);
    const lastInitialLayersKeyRef = useRef<string>(
        (initialLayers ?? []).map((layer) => `${layer.id}:${layer.imageUrl}`).join('|'),
    );

    useEffect(() => {
        const nextLayers = initialLayers ?? [];
        const nextKey = nextLayers.map((layer) => `${layer.id}:${layer.imageUrl}`).join('|');
        if (nextKey !== lastInitialLayersKeyRef.current) {
            lastInitialLayersKeyRef.current = nextKey;
            setLayers(nextLayers);
            setSelectedLayerId((prev) =>
                prev && nextLayers.some((layer) => layer.id === prev) ? prev : (nextLayers[0]?.id ?? null),
            );
            return;
        }
        setLayers((prev) => {
            if (prev.length !== nextLayers.length) {
                return nextLayers;
            }
            const nextById = new Map(nextLayers.map((layer) => [layer.id, layer]));
            let changed = false;
            const merged = prev.map((existing) => {
                const incoming = nextById.get(existing.id);
                if (!incoming) {
                    return existing;
                }
                if (existing.label !== incoming.label || existing.mimeType !== incoming.mimeType) {
                    changed = true;
                    return { ...existing, label: incoming.label, mimeType: incoming.mimeType };
                }
                return existing;
            });
            return changed ? merged : prev;
        });
    }, [initialLayers]);

    // Doodle State
    const [doodleHistory, setDoodleHistory] = useState<WorkspaceHistoryState<DoodleOverlayState>>(() =>
        createHistoryState({ paths: [], texts: [] }),
    );
    const [doodleColor, setDoodleColor] = useState<string>('#ef4444');
    const [showTextToolFirstUseNotice, setShowTextToolFirstUseNotice] = useState(false);
    const [showTextInput, setShowTextInput] = useState<{ x: number; y: number } | null>(null);
    const textInputRef = useRef<HTMLInputElement>(null);

    // --- Outpaint State ---
    const [imgTransform, setImgTransform] = useState({ x: 0, y: 0, scale: 1, rotation: 0 });
    const [customFrameDims, setCustomFrameDims] = useState<{ w: number; h: number } | null>(null);
    const outpaintDragRef = useRef<{
        handle: OutpaintHandleDir;
        startX: number;
        startY: number;
        startFrameDims: { w: number; h: number };
        startImgTransform: { x: number; y: number; scale: number; rotation: number };
    } | null>(null);
    const layerDragRef = useRef<{
        layerId: string;
        startX: number;
        startY: number;
        originX: number;
        originY: number;
    } | null>(null);
    const [isMagnetActive, setIsMagnetActive] = useState(false); // Default to off per user request
    const [isOverRotationHandle, setIsOverRotationHandle] = useState(false);

    // --- Angle & Magnet Snap Helpers ---
    const normalizeAngle = (angle: number): number => {
        let a = angle % 360;
        if (a > 180) a -= 360;
        if (a <= -180) a += 360;
        return a === 0 ? 0 : a;
    };

    const snapAngle = (angle: number, snap: boolean): number => {
        if (!snap) return Math.round(angle);
        const snapped = Math.round(angle / 45) * 45;
        return normalizeAngle(snapped);
    };

    const handleRotateStep = (delta: number) => {
        setImgTransform((prev) => {
            const targetAngle = prev.rotation + delta;
            return {
                ...prev,
                rotation: normalizeAngle(snapAngle(targetAngle, isMagnetActive)),
            };
        });
    };

    const toggleMagnet = () => {
        setIsMagnetActive((prev) => {
            const next = !prev;
            if (next) {
                setImgTransform((curr) => ({
                    ...curr,
                    rotation: snapAngle(curr.rotation, true),
                }));
            }
            return next;
        });
    };

    const handleRotationChange = (newAngle: number) => {
        setImgTransform((prev) => ({
            ...prev,
            rotation: snapAngle(newAngle, isMagnetActive),
        }));
    };

    // --- Revolve (3D Gaussian Splatting) State ---
    const [revolveTransform, setRevolveTransform] = useState({
        yaw: 0,
        pitch: 0,
        panX: 0,
        panY: 0,
        zoom: 1,
    });
    const [revolveTool, setRevolveTool] = useState<'orbit' | 'pan'>('orbit');
    const [hasNeuralDepth, setHasNeuralDepth] = useState(false);
    const [isLoadingNeuralDepth, setIsLoadingNeuralDepth] = useState(false);
    const neuralDepthMapRef = useRef<ImageData | null>(null);
    const revolveTransformRef = useRef(revolveTransform);
    const pointCloudRef = useRef<GaussianPointCloud | null>(null);
    const revolveCanvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        revolveTransformRef.current = revolveTransform;
    }, [revolveTransform]);

    useEffect(() => {
        if (isDraggingOutpaintRatioRef.current) {
            isDraggingOutpaintRatioRef.current = false;
            return;
        }
        setCustomFrameDims(null);
    }, [ratio]);

    // --- Interaction State ---
    const [interactionState, setInteractionState] = useState<InteractionType>('idle');
    const [pointerStart, setPointerStart] = useState({ x: 0, y: 0 });
    const [stateStart, setStateStart] = useState<
        | ViewportState
        | { x: number; y: number; scale: number; rotation?: number }
        | { yaw: number; pitch: number; panX?: number; panY?: number; zoom?: number }
        | null
    >(null); // Snapshot of state at drag start
    const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
    const [isHovering, setIsHovering] = useState(false);
    const [isSpacePressed, setIsSpacePressed] = useState(false);

    // Refs
    const eventSurfaceRef = useRef<HTMLDivElement>(null);
    const overlayCanvasRef = useRef<HTMLCanvasElement>(null); // For Masks and Doodles
    const [showExitConfirm, setShowExitConfirm] = useState(false);
    const [showModeSwitchConfirm, setShowModeSwitchConfirm] = useState<{ target: EditMode } | null>(null);
    const [showRetouchSwitchConfirm, setShowRetouchSwitchConfirm] = useState<{ target: RetouchMode } | null>(null);
    const maskPaths = maskHistory.present;
    const doodlePaths = doodleHistory.present.paths;
    const textLabels = doodleHistory.present.texts;
    const visibleTextLabels = normalizeVisibleTextLabels(textLabels);
    const textToolButtonTitle = `${t('editorTextToolHintTitle')}: ${t('editorTextToolHintBody')}`;
    const activateRetouchMode = (target: RetouchMode) => {
        setRetouchMode(target);
        if (target === 'mask') {
            setActiveTool('brush');
            return;
        }

        setActiveTool('pen');
    };

    const handleActivateTextTool = useCallback(() => {
        setActiveTool('text');
        setShowTextToolFirstUseNotice(true);
    }, []);

    const handleConfirmTextToolFirstUse = useCallback(() => {
        setShowTextToolFirstUseNotice(false);
    }, []);

    useEffect(() => {
        if (mode !== 'inpaint' || retouchMode !== 'doodle' || activeTool !== 'text') {
            setShowTextToolFirstUseNotice(false);
            setShowTextInput(null);
        }
    }, [activeTool, mode, retouchMode]);

    useEffect(() => {
        clearDraftRectState();
        setInteractionState('idle');
    }, [clearDraftRectState, mode]);

    // --- Initialization ---
    useEffect(() => {
        if (prevActiveSourceUrlRef.current !== activeSourceUrl) {
            prevActiveSourceUrlRef.current = activeSourceUrl;
            neuralDepthMapRef.current = null;
            setHasNeuralDepth(false);
            setMaskHistory(resetHistoryState([]));
            setSelectionMoveOffset({ dx: 0, dy: 0, scale: 1 });
            setInvertMask(false);
            setMaskDilationPx(0);
            setCustomFrameDims(null);
            clearDraftRectState();
            setStudioInlineNotice(null);
        }

        if (!activeSourceUrl) {
            loadedSourceUrlRef.current = null;
            setImgElement(null);
            setOriginalDims({ w: 0, h: 0 });
            return undefined;
        }

        if (loadedSourceUrlRef.current !== null && loadedSourceUrlRef.current !== activeSourceUrl) {
            loadedSourceUrlRef.current = null;
            setImgElement(null);
            setOriginalDims({ w: 0, h: 0 });
        }

        let cancelled = false;
        const resolveAndLoad = () => {
            const effectiveSrc = activeSourceUrl;

            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                if (cancelled) {
                    return;
                }

                loadedSourceUrlRef.current = effectiveSrc;
                const usePreparedDims = effectiveSrc === initialImageUrl;
                const w = (usePreparedDims ? initialPreparedSource?.width : undefined) || img.width;
                const h = (usePreparedDims ? initialPreparedSource?.height : undefined) || img.height;

                setOriginalDims({ w, h });
                setImgElement(img);

                if (eventSurfaceRef.current) {
                    const { clientWidth, clientHeight } = eventSurfaceRef.current;
                    setViewport(fitImageToViewport(w, h, clientWidth, clientHeight));
                }
            };
            img.onerror = () => {
                if (cancelled) {
                    return;
                }
                loadedSourceUrlRef.current = null;
                setImgElement(null);
                setOriginalDims({ w: 0, h: 0 });
            };
            img.src = effectiveSrc;
        };

        void resolveAndLoad();

        return () => {
            cancelled = true;
        };
    }, [activeSourceUrl, initialImageUrl, initialPreparedSource?.height, initialPreparedSource?.width]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.code === 'Space') setIsSpacePressed(true);
        };
        const handleKeyUp = (e: KeyboardEvent) => {
            if (e.code === 'Space') setIsSpacePressed(false);
        };
        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('keyup', handleKeyUp);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('keyup', handleKeyUp);
        };
    }, []);

    // --- 3D Gaussian Point Cloud Generation ---
    useEffect(() => {
        if (!imgElement || originalDims.w === 0 || originalDims.h === 0) {
            pointCloudRef.current = null;
            return;
        }

        try {
            pointCloudRef.current = createGaussianPointCloudFromImage(imgElement, originalDims.w, originalDims.h, {
                sampleDensity: 'draft',
                ...(neuralDepthMapRef.current ? { externalDepthMap: neuralDepthMapRef.current } : {}),
            });
        } catch (e) {
            console.warn('Failed to build 3DGS point cloud:', e);
            pointCloudRef.current = null;
        }
    }, [imgElement, originalDims.w, originalDims.h]);

    // --- Revolve 3DGS Canvas Rendering ---
    useEffect(() => {
        if (mode !== 'revolve' || !revolveCanvasRef.current) return;
        const canvas = revolveCanvasRef.current;

        if (pointCloudRef.current && pointCloudRef.current.splats.length > 0) {
            renderGaussianSplatsToCanvas(canvas, pointCloudRef.current, revolveTransform, canvas.width, canvas.height, {
                clearColor: '#0b0f17',
                splatScaleMultiplier: 1.35,
                renderMode: 'gaussian',
            });
        } else if (imgElement && originalDims.w > 0) {
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.fillStyle = '#00ff00';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.translate(
                canvas.width / 2 + (revolveTransform.panX ?? 0),
                canvas.height / 2 + (revolveTransform.panY ?? 0),
            );
            ctx.scale(revolveTransform.zoom ?? 1, revolveTransform.zoom ?? 1);
            ctx.drawImage(imgElement, -canvas.width / 2, -canvas.height / 2, canvas.width, canvas.height);
            ctx.restore();
        }
    }, [mode, revolveTransform, originalDims, imgElement]);

    useEffect(() => {
        const canvas = revolveCanvasRef.current;
        return () => {
            disposeWebGL2Resources(canvas);
            disposeWebGL2Resources();
        };
    }, []);

    // --- Geometry Helpers ---
    const getFrameDims = useCallback(() => {
        if (mode === 'inpaint' || mode === 'revolve' || mode === 'layers') {
            return { w: originalDims.w, h: originalDims.h };
        }
        if (mode === 'outpaint' && customFrameDims && customFrameDims.w > 0 && customFrameDims.h > 0) {
            return customFrameDims;
        }

        try {
            const ratioStr = ratio || '1:1';
            const [rw, rh] = ratioStr.split(':').map(Number);
            const ratioVal = rw / rh;
            const base = Math.max(originalDims.w, originalDims.h);

            if (ratioVal > 1) return { w: base, h: base / ratioVal };
            return { w: base * ratioVal, h: base };
        } catch (err) {
            console.error('Error in getFrameDims ratio parsing', err, ratio);
            return { w: 1024, h: 1024 };
        }
    }, [mode, ratio, originalDims, customFrameDims]);

    const frameDims = getFrameDims();

    const fitImageToFrame = (type: 'contain' | 'cover') => {
        if (originalDims.w === 0) return;
        const frame = getFrameDims();
        const rad = ((imgTransform.rotation ?? 0) * Math.PI) / 180;
        const cos = Math.abs(Math.cos(rad));
        const sin = Math.abs(Math.sin(rad));

        let scale = 1;
        if (type === 'contain') {
            const rotatedW = originalDims.w * cos + originalDims.h * sin;
            const rotatedH = originalDims.w * sin + originalDims.h * cos;
            scale = Math.min(frame.w / Math.max(1, rotatedW), frame.h / Math.max(1, rotatedH));
        } else if (type === 'cover') {
            const scaleW = (frame.w * cos + frame.h * sin) / originalDims.w;
            const scaleH = (frame.w * sin + frame.h * cos) / originalDims.h;
            scale = Math.max(scaleW, scaleH);
        }

        setImgTransform((prev) => ({
            x: 0,
            y: 0,
            scale,
            rotation: prev.rotation ?? 0,
        }));
    };

    const alignImage = (alignment: 'top' | 'bottom' | 'left' | 'right') => {
        if (originalDims.w === 0) return;
        const frame = getFrameDims();
        const scaledW = originalDims.w * imgTransform.scale;
        const scaledH = originalDims.h * imgTransform.scale;

        setImgTransform((prev) => {
            let newX = prev.x;
            let newY = prev.y;

            switch (alignment) {
                case 'top':
                    newY = -frame.h / 2 + scaledH / 2;
                    break;
                case 'bottom':
                    newY = frame.h / 2 - scaledH / 2;
                    break;
                case 'left':
                    newX = -frame.w / 2 + scaledW / 2;
                    break;
                case 'right':
                    newX = frame.w / 2 - scaledW / 2;
                    break;
            }
            return { ...prev, x: newX, y: newY };
        });
    };

    // --- Interaction Logic ---

    const screenToContent = (screenX: number, screenY: number) => {
        if (!eventSurfaceRef.current) return { x: 0, y: 0 };
        return screenPointToWorkspacePoint(screenX, screenY, eventSurfaceRef.current.getBoundingClientRect(), viewport);
    };

    const runSmartSegmentation = useCallback(
        async (params: { point?: { x: number; y: number }; query?: string }) => {
            if (!activeSourceUrl || isSegmenting || isGenerating) {
                return;
            }
            const requestSourceUrl = activeSourceUrl;
            setStudioInlineNotice(null);
            setIsSegmenting(true);
            try {
                const response = await segmentEditorObjects({
                    imageDataUrl: requestSourceUrl,
                    point: params.point ?? null,
                    query: params.query ?? null,
                });
                if (!isMountedRef.current || activeSourceUrlRef.current !== requestSourceUrl) {
                    return;
                }
                const newShapes: MaskShape[] = [];
                for (const obj of response.objects || []) {
                    const poly = Array.isArray(obj.polygon) ? obj.polygon : [];
                    if (poly.length >= 3) {
                        newShapes.push({
                            kind: 'lasso',
                            points: poly.map(([nx, ny]) => ({
                                x: Math.round((nx / 1000) * originalDims.w),
                                y: Math.round((ny / 1000) * originalDims.h),
                            })),
                            color: '#ff3232',
                        });
                    }
                }
                if (newShapes.length > 0) {
                    setMaskHistory((prev) => commitHistoryPresent(prev, [...prev.present, ...newShapes]));
                } else {
                    setStudioInlineNotice(t('nb3SmartSelectNoResults'));
                }
            } catch (err) {
                if (!isMountedRef.current || activeSourceUrlRef.current !== requestSourceUrl) {
                    return;
                }
                const msg = err instanceof Error && err.message.trim() ? err.message : t('statusFailed');
                setStudioInlineNotice(msg);
                console.warn('Smart segmentation failed:', err);
            } finally {
                if (isMountedRef.current) {
                    setIsSegmenting(false);
                }
            }
        },
        [activeSourceUrl, isGenerating, isSegmenting, originalDims.h, originalDims.w, t],
    );

    const handleFetchNb3NeuralDepth = useCallback(async () => {
        if (!isNb3Model || !activeSourceUrl || isLoadingNeuralDepth || isGenerating) {
            return;
        }
        const requestSourceUrl = activeSourceUrl;
        setStudioInlineNotice(null);
        setIsLoadingNeuralDepth(true);
        try {
            const response = await generateNb3PerceptionMap({
                imageDataUrl: requestSourceUrl,
                mode: 'depth',
            });
            if (!isMountedRef.current || activeSourceUrlRef.current !== requestSourceUrl) {
                return;
            }
            const depthImg = new Image();
            depthImg.crossOrigin = 'anonymous';
            await new Promise<void>((resolve, reject) => {
                depthImg.onload = () => resolve();
                depthImg.onerror = () => reject(new Error('Failed to load neural depth map'));
                depthImg.src = response.imageUrl;
            });
            if (!isMountedRef.current || activeSourceUrlRef.current !== requestSourceUrl) {
                return;
            }
            const depthCanvas = document.createElement('canvas');
            depthCanvas.width = Math.max(1, depthImg.width || originalDims.w || 256);
            depthCanvas.height = Math.max(1, depthImg.height || originalDims.h || 256);
            const depthCtx = depthCanvas.getContext('2d');
            if (depthCtx && typeof depthCtx.getImageData === 'function') {
                depthCtx.drawImage(depthImg, 0, 0, depthCanvas.width, depthCanvas.height);
                const depthData = depthCtx.getImageData(0, 0, depthCanvas.width, depthCanvas.height);
                neuralDepthMapRef.current = depthData;
                setHasNeuralDepth(true);
                if (imgElement && originalDims.w > 0 && originalDims.h > 0) {
                    pointCloudRef.current = createGaussianPointCloudFromImage(imgElement, originalDims.w, originalDims.h, {
                        sampleDensity: 'draft',
                        externalDepthMap: depthData,
                    });
                    if (revolveCanvasRef.current && pointCloudRef.current.splats.length > 0) {
                        renderGaussianSplatsToCanvas(
                            revolveCanvasRef.current,
                            pointCloudRef.current,
                            revolveTransformRef.current,
                            revolveCanvasRef.current.width,
                            revolveCanvasRef.current.height,
                            {
                                clearColor: '#0b0f17',
                                splatScaleMultiplier: 1.35,
                                renderMode: 'gaussian',
                            },
                        );
                    }
                }
            }
        } catch (err) {
            if (!isMountedRef.current || activeSourceUrlRef.current !== requestSourceUrl) {
                return;
            }
            const msg = err instanceof Error && err.message.trim() ? err.message : t('statusFailed');
            setStudioInlineNotice(msg);
            console.warn('NB3 neural depth generation failed:', err);
        } finally {
            if (isMountedRef.current) {
                setIsLoadingNeuralDepth(false);
            }
        }
    }, [
        activeSourceUrl,
        imgElement,
        isGenerating,
        isLoadingNeuralDepth,
        isNb3Model,
        originalDims.h,
        originalDims.w,
        t,
    ]);

    const handleOutpaintHandlePointerDown = useCallback(
        (handle: OutpaintHandleDir, e: React.PointerEvent) => {
            if (isGenerating || mode !== 'outpaint') return;
            e.stopPropagation();
            e.preventDefault();
            outpaintDragRef.current = {
                handle,
                startX: e.clientX,
                startY: e.clientY,
                startFrameDims: { ...frameDims },
                startImgTransform: { ...imgTransform },
            };
            setInteractionState('resizing_outpaint_frame');
            setPointerStart({ x: e.clientX, y: e.clientY });
        },
        [frameDims, imgTransform, isGenerating, mode],
    );

    const handlePointerDown = (e: React.PointerEvent) => {
        if (isGenerating) return;
        e.preventDefault();
        const { clientX, clientY } = e;
        setPointerStart({ x: clientX, y: clientY });

        // If Text Input is open, close it (unless clicking inside it which is handled by stopProp)
        if (showTextInput) setShowTextInput(null);

        // Revolve 3D interaction (orbit or pan)
        if (mode === 'revolve') {
            if (
                e.button === 1 ||
                e.buttons === 4 ||
                e.button === 2 ||
                (e.buttons & 2) === 2 ||
                isSpacePressed ||
                revolveTool === 'pan'
            ) {
                setInteractionState('panning_revolve');
            } else {
                setInteractionState('orbiting_revolve');
            }
            setStateStart({ ...revolveTransform });
            return;
        }

        // Layer Studio drag reposition of selected visible layer
        if (mode === 'layers' && e.button === 0 && !isSpacePressed && activeTool !== 'pan') {
            const targetLayer = layers.find((layer) => layer.id === selectedLayerId) || layers[0];
            if (targetLayer && targetLayer.visible) {
                layerDragRef.current = {
                    layerId: targetLayer.id,
                    startX: clientX,
                    startY: clientY,
                    originX: targetLayer.x ?? 0,
                    originY: targetLayer.y ?? 0,
                };
                setInteractionState('dragging_layer');
                return;
            }
        }

        // Pan Logic (inpaint / outpaint / layers)
        if (mode === 'layers' || e.button === 1 || e.buttons === 4 || isSpacePressed || activeTool === 'pan') {
            setInteractionState('panning_viewport');
            setStateStart({ ...viewport });
            return;
        }

        if (e.button === 0) {
            if (mode === 'inpaint') {
                if (activeTool === 'text') {
                    // Text Tool Click
                    const { x, y } = screenToContent(clientX, clientY);

                    // Boundary check: Prohibit text input outside the image area
                    const halfW = originalDims.w / 2;
                    const halfH = originalDims.h / 2;
                    if (x < -halfW || x > halfW || y < -halfH || y > halfH) {
                        if (showTextInput) setShowTextInput(null);
                        return;
                    }

                    // Position input box using screen coordinates
                    setShowTextInput({ x: clientX, y: clientY });

                    // Focus
                    setTimeout(() => textInputRef.current?.focus(), 10);
                } else if (retouchMode === 'mask' && activeTool === 'rect') {
                    setInteractionState('drawing');
                    const { x, y } = screenToContent(clientX, clientY);
                    const canvasX = x + originalDims.w / 2;
                    const canvasY = y + originalDims.h / 2;
                    rectDragStartRef.current = { x: canvasX, y: canvasY };
                    draftRectRef.current = null;
                    setDraftRect(null);
                } else if (retouchMode === 'mask' && activeTool === 'lasso') {
                    setInteractionState('drawing');
                    const { x, y } = screenToContent(clientX, clientY);
                    const canvasX = Math.max(0, Math.min(originalDims.w, x + originalDims.w / 2));
                    const canvasY = Math.max(0, Math.min(originalDims.h, y + originalDims.h / 2));
                    const initialPts = [{ x: canvasX, y: canvasY }];
                    draftLassoPointsRef.current = initialPts;
                    setDraftLassoPoints(initialPts);
                } else if (retouchMode === 'mask' && activeTool === 'smart-select') {
                    const { x, y } = screenToContent(clientX, clientY);
                    const canvasX = x + originalDims.w / 2;
                    const canvasY = y + originalDims.h / 2;
                    if (originalDims.w > 0 && originalDims.h > 0) {
                        const normX = Math.max(0, Math.min(1000, Math.round((canvasX / originalDims.w) * 1000)));
                        const normY = Math.max(0, Math.min(1000, Math.round((canvasY / originalDims.h) * 1000)));
                        void runSmartSegmentation({
                            point: { x: normX, y: normY },
                            query: smartSelectQuery.trim() || undefined,
                        });
                    }
                } else if (retouchMode === 'mask' && activeTool === 'move-selection') {
                    setInteractionState('moving_selection');
                    setStateStart({ x: selectionMoveOffset.dx, y: selectionMoveOffset.dy, scale: selectionMoveOffset.scale });
                } else if (retouchMode === 'mask' && activeTool === 'eraser') {
                    setInteractionState('drawing');
                    const { x, y } = screenToContent(clientX, clientY);
                    const canvasX = x + originalDims.w / 2;
                    const canvasY = y + originalDims.h / 2;
                    const newShape: MaskShape = {
                        kind: 'eraser',
                        points: [{ x: canvasX, y: canvasY }],
                        brushSize: brushSize * resolutionScale,
                        color: '#000000',
                    };
                    setMaskHistory((prev) => commitHistoryPresent(prev, [...prev.present, newShape]));
                } else {
                    // Brush or Doodle Pen
                    setInteractionState('drawing');
                    const { x, y } = screenToContent(clientX, clientY);
                    const canvasX = x + originalDims.w / 2;
                    const canvasY = y + originalDims.h / 2;

                    // Scale the brush size relative to image resolution (base 1K)
                    const baseDoodleSize = 5;
                    const currentBrushSize =
                        retouchMode === 'doodle' ? baseDoodleSize * resolutionScale : brushSize * resolutionScale;

                    const currentColor = retouchMode === 'doodle' ? doodleColor : '#ff3232';

                    if (retouchMode === 'mask') {
                        const newMaskShape: MaskShape = {
                            kind: 'brush',
                            points: [{ x: canvasX, y: canvasY }],
                            brushSize: currentBrushSize,
                            color: currentColor,
                        };
                        setMaskHistory((prev) => commitHistoryPresent(prev, [...prev.present, newMaskShape]));
                    } else {
                        const newPath: DrawPath = {
                            points: [{ x: canvasX, y: canvasY }],
                            brushSize: currentBrushSize,
                            color: currentColor,
                        };
                        setDoodleHistory((prev) =>
                            commitHistoryPresent(prev, {
                                ...prev.present,
                                paths: [...prev.present.paths, newPath],
                            }),
                        );
                    }
                }
            } else {
                if (isOverRotationHandle) {
                    setInteractionState('rotating_image');
                    return;
                }
                setInteractionState('moving_image');
                setStateStart({ ...imgTransform });
            }
        }
    };

    const handlePointerMove = (e: React.PointerEvent) => {
        const { clientX, clientY } = e;
        setCursorPos({ x: clientX, y: clientY });

        if (interactionState === 'idle') {
            if (mode === 'outpaint' && originalDims.h > 0) {
                const { x, y } = screenToContent(clientX, clientY);
                const halfH = (originalDims.h / 2) * imgTransform.scale;
                const handleDist = halfH + 28 / viewport.zoom;
                const rotRad = ((imgTransform.rotation - 90) * Math.PI) / 180;
                const handleX = imgTransform.x + handleDist * Math.cos(rotRad);
                const handleY = imgTransform.y + handleDist * Math.sin(rotRad);
                const dist = Math.hypot(x - handleX, y - handleY);
                setIsOverRotationHandle(dist <= 22 / viewport.zoom);
            }
            return;
        }

        const dx = clientX - pointerStart.x;
        const dy = clientY - pointerStart.y;

        if (interactionState === 'panning_viewport' && stateStart && 'zoom' in stateStart && 'x' in stateStart) {
            setViewport(applyPanDelta(stateStart, dx, dy));
        } else if (interactionState === 'orbiting_revolve' && stateStart && 'yaw' in stateStart) {
            const sensitivity = 0.35;
            const newYaw = clampAngle(Math.round(stateStart.yaw + dx * sensitivity), -90, 90);
            const newPitch = clampAngle(Math.round(stateStart.pitch - dy * sensitivity), -45, 45);
            setRevolveTransform((prev) => ({ ...prev, yaw: newYaw, pitch: newPitch }));
        } else if (interactionState === 'panning_revolve' && stateStart && 'panX' in stateStart) {
            setRevolveTransform((prev) => ({
                ...prev,
                panX: Math.round((stateStart.panX ?? 0) + dx),
                panY: Math.round((stateStart.panY ?? 0) + dy),
            }));
        } else if (interactionState === 'moving_image' && stateStart && 'scale' in stateStart) {
            setImgTransform({
                ...stateStart,
                x: stateStart.x + dx / viewport.zoom,
                y: stateStart.y + dy / viewport.zoom,
                rotation: stateStart.rotation ?? 0,
            });
        } else if (interactionState === 'rotating_image') {
            const { x, y } = screenToContent(clientX, clientY);
            const relX = x - imgTransform.x;
            const relY = y - imgTransform.y;
            const angleRad = Math.atan2(relY, relX);
            let rawDeg = (angleRad * 180) / Math.PI + 90;
            rawDeg = normalizeAngle(rawDeg);
            const finalDeg = snapAngle(rawDeg, isMagnetActive);
            setImgTransform((prev) => ({ ...prev, rotation: finalDeg }));
        } else if (interactionState === 'dragging_layer' && layerDragRef.current) {
            const drag = layerDragRef.current;
            const nextX = Math.round(drag.originX + (clientX - drag.startX) / Math.max(0.05, viewport.zoom));
            const nextY = Math.round(drag.originY + (clientY - drag.startY) / Math.max(0.05, viewport.zoom));
            setLayers((prev) =>
                prev.map((layer) => (layer.id === drag.layerId ? { ...layer, x: nextX, y: nextY } : layer)),
            );
        } else if (interactionState === 'resizing_outpaint_frame' && outpaintDragRef.current) {
            const drag = outpaintDragRef.current;
            const dxContent = (clientX - drag.startX) / Math.max(0.05, viewport.zoom);
            const dyContent = (clientY - drag.startY) / Math.max(0.05, viewport.zoom);
            const updated = applyAsymmetricOutpaintHandleDrag({
                handle: drag.handle,
                dxContent,
                dyContent,
                frameDims: drag.startFrameDims,
                imgTransform: drag.startImgTransform,
            });
            setCustomFrameDims(updated.frameDims);
            setImgTransform(updated.imgTransform);
            if (updated.closestRatio !== ratio) {
                isDraggingOutpaintRatioRef.current = true;
                onRatioChange(updated.closestRatio);
            }
        } else if (interactionState === 'moving_selection' && stateStart && 'scale' in stateStart) {
            setSelectionMoveOffset({
                dx: Math.round(stateStart.x + dx / Math.max(0.05, viewport.zoom)),
                dy: Math.round(stateStart.y + dy / Math.max(0.05, viewport.zoom)),
                scale: stateStart.scale,
            });
        } else if (interactionState === 'drawing') {
            const { x, y } = screenToContent(clientX, clientY);
            const canvasX = x + originalDims.w / 2;
            const canvasY = y + originalDims.h / 2;

            if (retouchMode === 'mask') {
                if (activeTool === 'rect' && rectDragStartRef.current) {
                    const nextDraft = normalizeSelectionRect(
                        rectDragStartRef.current,
                        { x: canvasX, y: canvasY },
                        originalDims,
                    );
                    draftRectRef.current = nextDraft;
                    setDraftRect(nextDraft);
                } else if (activeTool === 'lasso' && draftLassoPointsRef.current) {
                    const clampedX = Math.max(0, Math.min(originalDims.w, canvasX));
                    const clampedY = Math.max(0, Math.min(originalDims.h, canvasY));
                    const nextPts = [...draftLassoPointsRef.current, { x: clampedX, y: clampedY }];
                    draftLassoPointsRef.current = nextPts;
                    setDraftLassoPoints(nextPts);
                } else {
                    setMaskHistory((prev) => {
                        const last = prev.present[prev.present.length - 1];
                        if (!last || last.kind === 'rect' || last.kind === 'lasso') {
                            return prev;
                        }
                        const updated: MaskShape = {
                            ...last,
                            points: [...last.points, { x: canvasX, y: canvasY }],
                        };
                        return replaceHistoryPresent(prev, [...prev.present.slice(0, -1), updated]);
                    });
                }
            } else {
                setDoodleHistory((prev) =>
                    replaceHistoryPresent(prev, {
                        ...prev.present,
                        paths: appendPointToLatestStroke(prev.present.paths, { x: canvasX, y: canvasY }),
                    }),
                );
            }
        }
    };

    const handlePointerUp = () => {
        if (interactionState === 'drawing' && retouchMode === 'mask' && activeTool === 'rect') {
            const finalizedRect = draftRectRef.current;
            rectDragStartRef.current = null;
            draftRectRef.current = null;
            setDraftRect(null);
            if (finalizedRect) {
                setMaskHistory((prev) =>
                    commitHistoryPresent(prev, [...prev.present, { kind: 'rect', ...finalizedRect, color: '#ff3232' }]),
                );
            }
        } else if (interactionState === 'drawing' && retouchMode === 'mask' && activeTool === 'lasso') {
            const finalizedPts = draftLassoPointsRef.current;
            draftLassoPointsRef.current = null;
            setDraftLassoPoints(null);
            if (finalizedPts && finalizedPts.length >= 3) {
                setMaskHistory((prev) =>
                    commitHistoryPresent(prev, [...prev.present, { kind: 'lasso', points: finalizedPts, color: '#ff3232' }]),
                );
            }
        } else {
            rectDragStartRef.current = null;
            draftRectRef.current = null;
            if (draftRect !== null) {
                setDraftRect(null);
            }
            draftLassoPointsRef.current = null;
            if (draftLassoPoints !== null) {
                setDraftLassoPoints(null);
            }
        }
        layerDragRef.current = null;
        outpaintDragRef.current = null;
        setInteractionState('idle');
    };

    const handlePointerCancel = () => {
        clearDraftRectState();
        layerDragRef.current = null;
        outpaintDragRef.current = null;
        setInteractionState('idle');
    };

    const commitText = () => {
        if (!showTextInput || !textInputRef.current) return;
        const val = textInputRef.current.value;
        if (val && val.trim() !== '') {
            const { x, y } = screenToContent(showTextInput.x, showTextInput.y);
            setDoodleHistory((prev) =>
                commitHistoryPresent(prev, {
                    ...prev.present,
                    texts: [
                        ...prev.present.texts,
                        {
                            x: x + originalDims.w / 2,
                            y: y + originalDims.h / 2,
                            text: val,
                            color: doodleColor,
                        },
                    ],
                }),
            );
        }
        setShowTextInput(null);
    };

    const handleTextSubmit = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            commitText();
        }
        if (e.key === 'Escape') {
            setShowTextInput(null);
        }
    };

    const handleWheel = (e: React.WheelEvent) => {
        if (isGenerating) return;

        if (mode === 'outpaint') {
            if (e.shiftKey || e.altKey) {
                const step = isMagnetActive ? 45 : 5;
                const delta = e.deltaY > 0 ? step : -step;
                handleRotateStep(delta);
            } else {
                setImgTransform((prev) => ({
                    ...prev,
                    scale: applyWheelZoomDelta(prev.scale, e.deltaY, 0.001, 0.1, 5),
                }));
            }
        } else if (mode === 'revolve') {
            if (e.altKey) {
                const delta = e.deltaY > 0 ? 5 : -5;
                setRevolveTransform((prev) => ({
                    ...prev,
                    yaw: clampAngle(prev.yaw + delta, -90, 90),
                }));
            } else if (e.shiftKey) {
                const delta = e.deltaY > 0 ? -5 : 5;
                setRevolveTransform((prev) => ({
                    ...prev,
                    pitch: clampAngle(prev.pitch + delta, -45, 45),
                }));
            } else {
                setRevolveTransform((prev) => ({
                    ...prev,
                    zoom: applyWheelZoomDelta(prev.zoom ?? 1, e.deltaY, 0.001, 0.2, 3.0),
                }));
            }
        } else {
            setViewport((prev) => ({ ...prev, zoom: applyWheelZoomDelta(prev.zoom, e.deltaY) }));
        }
    };

    // --- Render Overlays (Mask / Doodle / Text) ---
    useEffect(() => {
        if (mode === 'inpaint' && overlayCanvasRef.current && originalDims.w > 0) {
            const ctx = overlayCanvasRef.current.getContext('2d');
            if (ctx) {
                ctx.clearRect(0, 0, originalDims.w, originalDims.h);

                // Draw Mask Shapes (Brush, Rect, Lasso, Eraser + live draft preview)
                if (retouchMode === 'mask') {
                    renderMaskShapesToOverlayCanvas(ctx, maskPaths, {
                        strokeStyle: '#ff3232',
                        draftRect,
                        draftLassoPoints,
                        invertMask,
                        dilationPx: maskDilationPx,
                        width: originalDims.w,
                        height: originalDims.h,
                    });
                }

                // Draw Doodle Paths
                if (retouchMode === 'doodle') {
                    drawStrokesToCanvas(ctx, doodlePaths);

                    // Draw Text Labels
                    const scaledFontSize = Math.max(24, Math.round(32 * resolutionScale));
                    drawTextLabelsToCanvas(ctx, textLabels, {
                        font: `bold ${scaledFontSize}px sans-serif`,
                        textAlign: 'left',
                        textBaseline: 'middle',
                    });
                }
            }
        }
    }, [
        maskPaths,
        draftRect,
        draftLassoPoints,
        invertMask,
        maskDilationPx,
        doodlePaths,
        textLabels,
        originalDims,
        mode,
        retouchMode,
        resolutionScale,
    ]);

    // --- Mode Switching & History ---
    const handleSwitchMode = (target: EditMode) => {
        if (target === mode) return;
        const hasChanges =
            (mode === 'inpaint' &&
                (maskPaths.length > 0 ||
                    doodlePaths.length > 0 ||
                    textLabels.length > 0 ||
                    canRedoHistoryState(maskHistory) ||
                    canRedoHistoryState(doodleHistory))) ||
            (mode === 'outpaint' &&
                (imgTransform.x !== 0 ||
                    imgTransform.y !== 0 ||
                    imgTransform.scale !== 1 ||
                    imgTransform.rotation !== 0)) ||
            (mode === 'revolve' &&
                (revolveTransform.yaw !== 0 ||
                    revolveTransform.pitch !== 0 ||
                    (revolveTransform.panX ?? 0) !== 0 ||
                    (revolveTransform.panY ?? 0) !== 0 ||
                    (revolveTransform.zoom ?? 1) !== 1));

        if (hasChanges) {
            setShowModeSwitchConfirm({ target });
        } else {
            onModeChange(target);
            resetTools(true);
            // When switching to inpaint, ensure we start with mask/brush defaults
            if (target === 'inpaint') {
                setRetouchMode('mask');
                setActiveTool('brush');
            }
        }
    };

    const handleSwitchRetouchMode = (target: RetouchMode) => {
        // Allow switching back to tool if currently panning, even if mode is the same
        if (target === retouchMode) {
            if (target === 'mask') setActiveTool('brush');
            else setActiveTool('pen');
            return;
        }

        const hasData = target === 'mask' ? doodlePaths.length > 0 || textLabels.length > 0 : maskPaths.length > 0;

        if (hasData) {
            setShowRetouchSwitchConfirm({ target });
        } else {
            activateRetouchMode(target);
        }
    };

    const confirmRetouchSwitch = () => {
        if (!showRetouchSwitchConfirm) return;
        const target = showRetouchSwitchConfirm.target;

        // Clear data of previous mode
        if (target === 'mask') {
            setDoodleHistory(resetHistoryState({ paths: [], texts: [] }));
        } else {
            clearDraftRectState();
            setMaskHistory(resetHistoryState([]));
        }
        activateRetouchMode(target);
        setShowRetouchSwitchConfirm(null);
    };

    const resetTools = (keepPrompt: boolean = false) => {
        setMaskHistory(resetHistoryState([]));
        draftRectRef.current = null;
        setDraftRect(null);
        rectDragStartRef.current = null;
        draftLassoPointsRef.current = null;
        setDraftLassoPoints(null);
        setInvertMask(false);
        setMaskDilationPx(0);
        setSelectionMoveOffset({ dx: 0, dy: 0, scale: 1 });
        setCustomFrameDims(null);
        neuralDepthMapRef.current = null;
        setHasNeuralDepth(false);
        setStudioInlineNotice(null);
        setShowTextRetouchInspector(false);
        setTextEditSpec({
            targetText: '',
            originalText: '',
            fontFamily: '',
            brandHex: '',
            preserveSceneStyle: true,
        });
        setIsDirectUpscaleEnabled(false);
        setDoodleHistory(resetHistoryState({ paths: [], texts: [] }));
        setImgTransform({ x: 0, y: 0, scale: 1, rotation: 0 });
        setRevolveTransform({ yaw: 0, pitch: 0, panX: 0, panY: 0, zoom: 1 });
        setRevolveTool('orbit');
        setShowTextInput(null);
        setInteractionState('idle');

        // Maintain current retouch mode, reset tool appropriate for that mode
        if (retouchMode === 'doodle') {
            setActiveTool('pen');
        } else {
            setActiveTool('brush');
        }
        // setRetouchMode('mask'); // Removed to keep current mode

        if (!keepPrompt) {
            onPromptChange(initialPrompt);
        }
        onObjectImagesChange(initialObjectImages);
        onCharacterImagesChange(initialCharacterImages);
        onRatioChange(initialRatio);
        onSizeChange(initialSize);

        if (eventSurfaceRef.current && originalDims.w > 0) {
            const { clientWidth, clientHeight } = eventSurfaceRef.current;
            setViewport(fitImageToViewport(originalDims.w, originalDims.h, clientWidth, clientHeight));
        }
    };

    const confirmModeSwitch = () => {
        if (showModeSwitchConfirm) {
            onModeChange(showModeSwitchConfirm.target);
            resetTools(true);
            // When switching to inpaint, ensure we start with mask/brush defaults
            if (showModeSwitchConfirm.target === 'inpaint') {
                setRetouchMode('mask');
                setActiveTool('brush');
            }
            setShowModeSwitchConfirm(null);
        }
    };

    const handleExit = () => {
        if (isGenerating) return;
        const hasChanges =
            maskPaths.length > 0 ||
            doodlePaths.length > 0 ||
            textLabels.length > 0 ||
            canRedoHistoryState(maskHistory) ||
            canRedoHistoryState(doodleHistory) ||
            (mode === 'outpaint' &&
                (imgTransform.x !== 0 ||
                    imgTransform.y !== 0 ||
                    imgTransform.scale !== 1 ||
                    imgTransform.rotation !== 0)) ||
            (mode === 'revolve' &&
                (revolveTransform.yaw !== 0 ||
                    revolveTransform.pitch !== 0 ||
                    (revolveTransform.panX ?? 0) !== 0 ||
                    (revolveTransform.panY ?? 0) !== 0 ||
                    (revolveTransform.zoom ?? 1) !== 1));

        if (hasChanges) {
            setShowExitConfirm(true);
        } else {
            onCancel();
        }
    };

    const canUpscaleTo8K = canDirectUpscaleTo8K(originalDims.w, originalDims.h);
    const is8KUpscaleBlocked =
        mode === 'outpaint' && isNb3Model && isDirectUpscaleEnabled && size === '8K' && !canUpscaleTo8K;

    const handleToggleLayerVisibility = useCallback((layerId: string) => {
        setLayers((prev) =>
            prev.map((layer) => (layer.id === layerId ? { ...layer, visible: !layer.visible } : layer)),
        );
    }, []);

    const handleMoveLayer = useCallback((layerId: string, direction: 'up' | 'down') => {
        setLayers((prev) => {
            const idx = prev.findIndex((layer) => layer.id === layerId);
            if (idx < 0) return prev;
            const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
            if (targetIdx < 0 || targetIdx >= prev.length) return prev;
            const next = [...prev];
            const [item] = next.splice(idx, 1);
            next.splice(targetIdx, 0, item);
            return next;
        });
    }, []);

    const handleDeleteLayer = useCallback(
        (layerId: string) => {
            const next = layers.filter((layer) => layer.id !== layerId);
            setLayers(next);
            if (selectedLayerId === layerId) {
                setSelectedLayerId(next[0]?.id ?? null);
            }
        },
        [layers, selectedLayerId],
    );

    const handleUpdateLayer = useCallback((layerId: string, patch: Partial<EditorLayerItem>) => {
        setLayers((prev) =>
            prev.map((layer) => (layer.id === layerId ? { ...layer, ...patch } : layer)),
        );
    }, []);

    const handleResetLayerTransform = useCallback((layerId: string) => {
        setLayers((prev) =>
            prev.map((layer) =>
                layer.id === layerId ? { ...layer, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 } : layer,
            ),
        );
    }, []);

    const loadVisibleLayerImages = useCallback(async () => {
        const imagesById: Record<string, CanvasImageSource | undefined> = {};
        let failedCount = 0;
        const visible = layers.filter((layer) => layer.visible);
        await Promise.all(
            visible.map(async (layer) => {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                await new Promise<void>((resolve) => {
                    img.onload = () => {
                        imagesById[layer.id] = img;
                        resolve();
                    };
                    img.onerror = () => {
                        failedCount += 1;
                        resolve();
                    };
                    img.src = layer.imageUrl;
                });
            }),
        );
        return { imagesById, failedCount };
    }, [layers]);

    const handleFlattenLayers = useCallback(async () => {
        if (layers.length === 0 || isCompositingLayersRef.current) return;
        isCompositingLayersRef.current = true;
        setIsCompositingLayers(true);
        setStudioInlineNotice(null);
        try {
            const { imagesById, failedCount } = await loadVisibleLayerImages();
            if (!isMountedRef.current) return;
            if (failedCount > 0) {
                setStudioInlineNotice(t('errInvalidImage'));
                return;
            }
            const w = originalDims.w || 512;
            const h = originalDims.h || 512;
            const flattened = exportFlattenedLayersDataUrl({
                layers,
                imagesById,
                width: w,
                height: h,
            });
            if (!flattened) return;
            const link = document.createElement('a');
            link.href = flattened;
            link.download = 'flattened-layers.png';
            document.body.appendChild(link);
            link.click();
            link.remove();
        } finally {
            isCompositingLayersRef.current = false;
            if (isMountedRef.current) {
                setIsCompositingLayers(false);
            }
        }
    }, [layers, loadVisibleLayerImages, originalDims.h, originalDims.w, t]);

    const handleHarmonizeLayers = useCallback(async () => {
        if (!isNb3Model || isGenerating || layers.length === 0 || isCompositingLayersRef.current) return;
        isCompositingLayersRef.current = true;
        setIsCompositingLayers(true);
        setStudioInlineNotice(null);
        try {
            const { imagesById, failedCount } = await loadVisibleLayerImages();
            if (!isMountedRef.current) return;
            if (failedCount > 0) {
                setStudioInlineNotice(t('errInvalidImage'));
                return;
            }
            const w = originalDims.w || 512;
            const h = originalDims.h || 512;
            const compositeUrl =
                exportFlattenedLayersDataUrl({
                    layers,
                    imagesById,
                    width: w,
                    height: h,
                }) || activeSourceUrl;
            if (!compositeUrl) return;

            const maskCanvas = document.createElement('canvas');
            maskCanvas.width = w;
            maskCanvas.height = h;
            const maskCtx = maskCanvas.getContext('2d');
            if (maskCtx) {
                maskCtx.fillStyle = '#FFFFFF';
                maskCtx.fillRect(0, 0, w, h);
            }
            const fullWhiteMaskUrl = maskCanvas.toDataURL('image/png');
            const harmonizePrompt =
                prompt.trim() ||
                'Harmonize lighting, color temperature, shadows, edges, and atmospheric perspective across all composited layers while preserving every element position and identity.';
            onGenerate(
                harmonizePrompt,
                compositeUrl,
                1,
                size,
                'Layer Harmonize',
                objectImages,
                characterImages,
                ratio,
                undefined,
                withNb3SessionFlags({
                    task: 'hard_mask_edit',
                    baseImageInput: compositeUrl,
                    maskImageInput: fullWhiteMaskUrl,
                    ...(maskDilationPx > 0 ? { maskDilationPx } : {}),
                }),
            );
        } finally {
            isCompositingLayersRef.current = false;
            if (isMountedRef.current) {
                setIsCompositingLayers(false);
            }
        }
    }, [
        activeSourceUrl,
        characterImages,
        isGenerating,
        isNb3Model,
        layers,
        loadVisibleLayerImages,
        maskDilationPx,
        objectImages,
        onGenerate,
        originalDims.h,
        originalDims.w,
        prompt,
        ratio,
        size,
        t,
        withNb3SessionFlags,
    ]);

    const handleEditLayerInRetouch = useCallback(
        (layer: EditorLayerItem) => {
            setMaskHistory(resetHistoryState([]));
            setDoodleHistory(resetHistoryState({ paths: [], texts: [] }));
            setSelectionMoveOffset({ dx: 0, dy: 0, scale: 1 });
            setInvertMask(false);
            setMaskDilationPx(0);
            setCustomFrameDims(null);
            neuralDepthMapRef.current = null;
            setHasNeuralDepth(false);
            setStudioInlineNotice(null);
            rectDragStartRef.current = null;
            draftRectRef.current = null;
            setDraftRect(null);
            draftLassoPointsRef.current = null;
            setDraftLassoPoints(null);
            setActiveNb3InteractionId(null);
            setActiveSourceUrl(layer.imageUrl);
            onModeChange('inpaint');
            setRetouchMode('mask');
            setActiveTool('brush');
        },
        [onModeChange],
    );

    const handleRunLayerStudioTask = useCallback(
        (task: 'layer_decomposition' | 'transparent_cutout' | 'svg_layering') => {
            if (!isNb3Model || isGenerating || !activeSourceUrl) {
                return;
            }
            lastLayerStudioTaskRef.current = task;
            const modeLabel =
                task === 'layer_decomposition'
                    ? 'Layer Decomposition'
                    : task === 'transparent_cutout'
                      ? 'Transparent Cutout'
                      : 'SVG Layering';
            onGenerate(
                prompt.trim(),
                activeSourceUrl,
                1,
                size,
                modeLabel,
                [],
                [],
                ratio,
                undefined,
                withNb3SessionFlags({
                    task,
                    baseImageInput: activeSourceUrl,
                }),
            );
        },
        [activeSourceUrl, isGenerating, isNb3Model, onGenerate, prompt, ratio, size, withNb3SessionFlags],
    );

    const handleMagicErase = useCallback(() => {
        if (!imgElement || originalDims.w === 0 || isGenerating || !hasActiveMaskShapes(maskPaths)) {
            return;
        }
        const erasePrompt =
            'Completely remove the object inside the white masked region and seamlessly reconstruct the natural background texture, lighting, and shadows.';
        if (isNb3Model) {
            const binaryMaskUrl = exportBinaryMaskDataUrl(originalDims.w, originalDims.h, maskPaths, {
                invertMask,
                dilationPx: maskDilationPx,
            });
            if (!binaryMaskUrl) return;
            const baseCanvas = document.createElement('canvas');
            baseCanvas.width = originalDims.w;
            baseCanvas.height = originalDims.h;
            const baseCtx = baseCanvas.getContext('2d');
            if (!baseCtx) return;
            baseCtx.drawImage(imgElement, 0, 0, originalDims.w, originalDims.h);
            const cleanBaseUrl = baseCanvas.toDataURL('image/png');
            onGenerate(
                erasePrompt,
                cleanBaseUrl,
                batchSize,
                size,
                'Magic Erase',
                objectImages,
                characterImages,
                ratio,
                undefined,
                withNb3SessionFlags({
                    task: 'hard_mask_edit',
                    baseImageInput: cleanBaseUrl,
                    maskImageInput: binaryMaskUrl,
                    ...(maskDilationPx > 0 ? { maskDilationPx } : {}),
                }),
            );
            return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = originalDims.w;
        canvas.height = originalDims.h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        renderMaskShapesToCompositeCanvas(ctx, imgElement, originalDims.w, originalDims.h, maskPaths, {
            maskColor: '#00ff00',
            invertMask,
            dilationPx: maskDilationPx,
        });
        onGenerate(
            `${erasePrompt} Replace the bright green masked region (R:0, G:255, B:0).`,
            canvas.toDataURL('image/png'),
            batchSize,
            size,
            'Magic Erase',
            objectImages,
            characterImages,
            ratio,
            undefined,
        );
    }, [
        batchSize,
        characterImages,
        imgElement,
        invertMask,
        isGenerating,
        isNb3Model,
        maskDilationPx,
        maskPaths,
        objectImages,
        onGenerate,
        originalDims.h,
        originalDims.w,
        ratio,
        size,
        withNb3SessionFlags,
    ]);

    // --- Final Generation ---
    const buildEditorSubmissionPayload = (options?: {
        forceLegacyComposite?: boolean;
    }): {
        finalPrompt: string;
        base64: string;
        finalModeLabel: string;
        nb3StudioRequest?: Nb3StudioRequestPayload;
        targetRatioOverride?: AspectRatio | undefined;
        hasRatioOverride?: boolean;
    } | undefined => {
        if (mode === 'layers' || !imgElement || originalDims.w === 0) return;

        const useNb3Native = isNb3Model && !options?.forceLegacyComposite;

        // Direct Upscale path (image-only v1beta request, no text prompt, no aspect_ratio)
        if (mode === 'outpaint' && useNb3Native && isDirectUpscaleEnabled) {
            if (is8KUpscaleBlocked) {
                return;
            }
            const baseCanvas = document.createElement('canvas');
            baseCanvas.width = originalDims.w;
            baseCanvas.height = originalDims.h;
            const baseCtx = baseCanvas.getContext('2d');
            if (!baseCtx) return;
            baseCtx.drawImage(imgElement, 0, 0, originalDims.w, originalDims.h);
            const baseUrl = baseCanvas.toDataURL('image/png');
            return {
                finalPrompt: '',
                base64: baseUrl,
                finalModeLabel: 'Direct Upscale',
                nb3StudioRequest: withNb3SessionFlags({
                    task: 'upscale',
                    baseImageInput: baseUrl,
                }),
                targetRatioOverride: undefined,
                hasRatioOverride: true,
            };
        }

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // When mode === 'revolve', bound max canvas dimension to 1536px to prevent 429 TPM exhaustion
        let subW = frameDims.w;
        let subH = frameDims.h;
        if (mode === 'revolve') {
            const MAX_REVOLVE_DIM = 1536;
            const maxDim = Math.max(subW, subH);
            if (maxDim > MAX_REVOLVE_DIM) {
                const factor = MAX_REVOLVE_DIM / maxDim;
                subW = Math.max(1, Math.round(subW * factor));
                subH = Math.max(1, Math.round(subH * factor));
            }
        }

        canvas.width = subW;
        canvas.height = subH;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        const promptResult = buildEditorPrompt({
            mode,
            retouchMode,
            prompt,
            visibleTextLabels,
            outpaintContext:
                mode === 'outpaint'
                    ? {
                          frameDims,
                          originalDims,
                          imgTransform,
                      }
                    : undefined,
            revolveContext:
                mode === 'revolve'
                    ? {
                          yaw: revolveTransform.yaw,
                          pitch: revolveTransform.pitch,
                          panX: revolveTransform.panX,
                          panY: revolveTransform.panY,
                          zoom: revolveTransform.zoom,
                      }
                    : undefined,
        });
        let finalPrompt = promptResult.finalPrompt;
        const finalModeLabel = promptResult.finalModeLabel;
        let nb3StudioRequest: Nb3StudioRequestPayload | undefined;
        const hasTextEdit = textEditSpec.targetText.trim().length > 0;

        if (mode === 'inpaint') {
            if (retouchMode === 'mask') {
                const hasMoveOffset =
                    selectionMoveOffset.dx !== 0 ||
                    selectionMoveOffset.dy !== 0 ||
                    selectionMoveOffset.scale !== 1;
                if (useNb3Native && hasMoveOffset && hasActiveMaskShapes(maskPaths)) {
                    const movedPair = exportMovedSelectionHardMaskPair({
                        img: imgElement,
                        width: originalDims.w,
                        height: originalDims.h,
                        shapes: maskPaths,
                        dx: selectionMoveOffset.dx,
                        dy: selectionMoveOffset.dy,
                        scale: selectionMoveOffset.scale,
                        dilationPx: maskDilationPx,
                    });
                    if (movedPair) {
                        const movePrompt =
                            prompt.trim() ||
                            'Fill the vacated background cleanly and seamlessly blend shadows and contact edges around the repositioned object.';
                        return {
                            finalPrompt: movePrompt,
                            base64: movedPair.baseImageInput,
                            finalModeLabel: 'Object Reposition',
                            nb3StudioRequest: withNb3SessionFlags({
                                task: 'hard_mask_edit',
                                baseImageInput: movedPair.baseImageInput,
                                maskImageInput: movedPair.maskImageInput,
                                ...(maskDilationPx > 0 ? { maskDilationPx } : {}),
                            }),
                        };
                    }
                }

                const binaryMaskUrl =
                    useNb3Native && hasActiveMaskShapes(maskPaths)
                        ? exportBinaryMaskDataUrl(originalDims.w, originalDims.h, maskPaths, {
                              invertMask,
                              dilationPx: maskDilationPx,
                          })
                        : null;

                if (useNb3Native && binaryMaskUrl) {
                    ctx.drawImage(imgElement, 0, 0, originalDims.w, originalDims.h);
                    const cleanBaseUrl = canvas.toDataURL('image/png');
                    const baseInstruction =
                        prompt.trim() ||
                        'Edit only the white masked region seamlessly while preserving all black regions identically.';
                    finalPrompt = buildLocalizedTextEditPrompt(baseInstruction, hasTextEdit ? textEditSpec : null);
                    nb3StudioRequest = withNb3SessionFlags({
                        task: 'hard_mask_edit',
                        baseImageInput: cleanBaseUrl,
                        maskImageInput: binaryMaskUrl,
                        ...(hasTextEdit ? { textEdit: textEditSpec } : {}),
                        ...(maskDilationPx > 0 ? { maskDilationPx } : {}),
                    });
                    return {
                        finalPrompt,
                        base64: cleanBaseUrl,
                        finalModeLabel,
                        nb3StudioRequest,
                    };
                }

                if (useNb3Native && !binaryMaskUrl) {
                    // Whole-image NB3 edit when no active white mask pixels remain (never send green-mask text without green mask)
                    ctx.drawImage(imgElement, 0, 0, originalDims.w, originalDims.h);
                    finalPrompt = buildLocalizedTextEditPrompt(prompt.trim(), hasTextEdit ? textEditSpec : null);
                } else {
                    // Legacy #00ff00 green composite (supports brush, rect, lasso, invert, and eraser subtraction)
                    renderMaskShapesToCompositeCanvas(ctx, imgElement, originalDims.w, originalDims.h, maskPaths, {
                        maskColor: '#00ff00',
                        invertMask,
                        dilationPx: maskDilationPx,
                    });
                    if (hasTextEdit) {
                        finalPrompt = buildLocalizedTextEditPrompt(finalPrompt, textEditSpec);
                    }
                }
            } else {
                // Doodle Mode: Image + Doodle + Text (Source Over) -> Img2Img/Inpaint with doodle baked in
                // We draw the original image, then doodles on top.
                ctx.drawImage(imgElement, 0, 0, originalDims.w, originalDims.h);
                drawStrokesToCanvas(ctx, doodlePaths);

                const scaledFontSize = Math.max(24, Math.round(32 * resolutionScale));
                drawTextLabelsToCanvas(ctx, textLabels, {
                    font: `bold ${scaledFontSize}px sans-serif`,
                    textAlign: 'left',
                    textBaseline: 'middle',
                });
            }
        } else if (mode === 'revolve') {
            // Revolve: Render high-density smooth 3D Gaussian guidance with green mask
            const panScale = frameDims.w > 0 ? subW / frameDims.w : 1;
            const submissionRevolveTransform = {
                ...revolveTransform,
                panX: (revolveTransform.panX ?? 0) * panScale,
                panY: (revolveTransform.panY ?? 0) * panScale,
            };

            let submissionCloud = pointCloudRef.current;
            try {
                submissionCloud = createGaussianPointCloudFromImage(imgElement, subW, subH, {
                    sampleDensity: 'submission',
                    ...(neuralDepthMapRef.current ? { externalDepthMap: neuralDepthMapRef.current } : {}),
                });
            } catch (e) {
                console.warn('Failed to build high-density submission point cloud, falling back to draft:', e);
            }

            if (useNb3Native && submissionCloud && submissionCloud.splats.length > 0) {
                const revolvePair = exportRevolveHardMaskPair({
                    cloud: submissionCloud,
                    camera: submissionRevolveTransform,
                    width: subW,
                    height: subH,
                    dilationPx: maskDilationPx,
                });
                if (revolvePair) {
                    const revolvePrompt =
                        prompt.trim() ||
                        'Synthesize realistic novel-view geometry and background inside the white disocclusion mask while keeping the rendered 3D subject intact.';
                    return {
                        finalPrompt: revolvePrompt,
                        base64: revolvePair.baseImageInput,
                        finalModeLabel: 'Revolve Hard Mask',
                        nb3StudioRequest: withNb3SessionFlags({
                            task: 'hard_mask_edit',
                            baseImageInput: revolvePair.baseImageInput,
                            maskImageInput: revolvePair.maskImageInput,
                            ...(maskDilationPx > 0 ? { maskDilationPx } : {}),
                        }),
                    };
                }
            }

            if (submissionCloud && submissionCloud.splats.length > 0) {
                renderGaussianSplatsToCanvas(ctx, submissionCloud, submissionRevolveTransform, subW, subH, {
                    clearColor: '#00ff00',
                    splatScaleMultiplier: 1.35,
                    renderMode: 'gaussian',
                });
            } else {
                ctx.fillStyle = '#00ff00';
                ctx.fillRect(0, 0, subW, subH);
                ctx.save();
                ctx.translate(
                    subW / 2 + (submissionRevolveTransform.panX ?? 0),
                    subH / 2 + (submissionRevolveTransform.panY ?? 0),
                );
                ctx.scale(submissionRevolveTransform.zoom ?? 1, submissionRevolveTransform.zoom ?? 1);
                ctx.drawImage(imgElement, -subW / 2, -subH / 2, subW, subH);
                ctx.restore();
            }
        } else {
            // Outpaint Logic
            const outpaintAnalysis = analyzeOutpaintGeometry({ frameDims, originalDims, imgTransform });
            if (useNb3Native && !outpaintAnalysis.coversCanvas) {
                const pair = exportOutpaintHardMaskPair({
                    img: imgElement,
                    frameDims,
                    originalDims,
                    imgTransform,
                    dilationPx: maskDilationPx,
                });
                if (pair) {
                    const outpaintBasePrompt =
                        prompt.trim() ||
                        'Seamlessly outpaint the white masked margins around the preserved image, matching lighting, perspective, and textures.';
                    return {
                        finalPrompt: outpaintBasePrompt,
                        base64: pair.baseImageInput,
                        finalModeLabel,
                        nb3StudioRequest: withNb3SessionFlags({
                            task: 'hard_mask_edit',
                            baseImageInput: pair.baseImageInput,
                            maskImageInput: pair.maskImageInput,
                            ...(maskDilationPx > 0 ? { maskDilationPx } : {}),
                        }),
                    };
                }
            }

            // Legacy green mask fallback
            ctx.fillStyle = '#00ff00';
            ctx.fillRect(0, 0, frameDims.w, frameDims.h);

            // Draw transformed Source Image
            ctx.save();
            ctx.translate(frameDims.w / 2, frameDims.h / 2);
            ctx.translate(imgTransform.x, imgTransform.y);
            ctx.rotate((imgTransform.rotation * Math.PI) / 180);
            ctx.scale(imgTransform.scale, imgTransform.scale);
            ctx.drawImage(imgElement, -originalDims.w / 2, -originalDims.h / 2);
            ctx.restore();
        }

        const base64 = canvas.toDataURL('image/png');
        return {
            finalPrompt,
            base64,
            finalModeLabel,
            ...(nb3StudioRequest ? { nb3StudioRequest } : {}),
        };
    };

    const handleGenerateClick = () => {
        const submission = buildEditorSubmissionPayload();
        if (!submission) return;

        const sourceImageInput = mode === 'revolve' ? activeSourceUrl || undefined : undefined;
        const effectiveRatio = submission.hasRatioOverride ? submission.targetRatioOverride : ratio;

        if (submission.nb3StudioRequest !== undefined) {
            onGenerate(
                submission.finalPrompt,
                submission.base64,
                batchSize,
                size,
                submission.finalModeLabel,
                objectImages,
                characterImages,
                effectiveRatio,
                sourceImageInput,
                submission.nb3StudioRequest,
            );
            return;
        }

        onGenerate(
            submission.finalPrompt,
            submission.base64,
            batchSize,
            size,
            submission.finalModeLabel,
            objectImages,
            characterImages,
            effectiveRatio,
            sourceImageInput,
        );
    };

    const handleQueueBatchClick = () => {
        if (!onQueueBatch || queueBatchDisabledReason) return;

        const submission = buildEditorSubmissionPayload({ forceLegacyComposite: true });
        if (!submission) return;

        const sourceImageInput = mode === 'revolve' ? activeSourceUrl || undefined : undefined;

        onQueueBatch(
            submission.finalPrompt,
            submission.base64,
            batchSize,
            size,
            submission.finalModeLabel,
            objectImages,
            characterImages,
            ratio,
            sourceImageInput,
        );
    };

    return (
        <div
            data-testid="image-editor"
            className="fixed inset-0 flex flex-row bg-gray-100 dark:bg-[#050505] animate-[fadeIn_0.2s_ease-out] select-none overflow-hidden text-gray-900 transition-colors duration-300 dark:text-gray-200"
            style={{ zIndex: WORKSPACE_EDITOR_Z_INDEX.root }}
        >
            {error && (
                <div
                    className="fixed inset-0 bg-black/50 dark:bg-black/80 backdrop-blur-md flex items-center justify-center p-6 animate-[fadeIn_0.2s_ease-out]"
                    style={{ zIndex: WORKSPACE_EDITOR_Z_INDEX.error }}
                >
                    <div className="nbu-modal-shell relative flex w-full max-w-md flex-col items-center overflow-hidden border-red-200 p-8 text-center dark:border-red-500/30">
                        <div className="absolute inset-0 bg-gradient-to-b from-red-50 to-transparent dark:from-red-500/5 dark:to-transparent pointer-events-none"></div>
                        <div className="w-16 h-16 bg-red-100 dark:bg-red-900/20 rounded-full flex items-center justify-center border border-red-200 dark:border-red-500/20 mb-6 shadow-xl">
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className="h-8 w-8 text-red-500 dark:text-red-400"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                                />
                            </svg>
                        </div>
                        <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                            {t('editorErrorTitle')}
                        </h3>
                        <p className="text-gray-600 dark:text-gray-400 text-sm leading-relaxed mb-8 max-h-[100px] overflow-y-auto nbu-scrollbar-subtle px-2">
                            {error}
                        </p>
                        <div className="flex gap-4 w-full">
                            <button
                                onClick={onErrorClear}
                                className="flex-1 py-3 px-4 rounded-xl bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 font-bold text-sm transition-colors border border-gray-200 dark:border-gray-700"
                            >
                                {t('editorErrorReturn')}
                            </button>
                            <button
                                onClick={() => {
                                    if (mode === 'layers') {
                                        handleRunLayerStudioTask(lastLayerStudioTaskRef.current);
                                        return;
                                    }
                                    handleGenerateClick();
                                }}
                                disabled={mode === 'layers' && !isNb3Model}
                                className="flex-1 py-3 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm transition-colors shadow-lg shadow-red-900/20 disabled:opacity-50"
                            >
                                {t('editorErrorRetry')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {(showExitConfirm || showModeSwitchConfirm || showRetouchSwitchConfirm) && (
                <div
                    data-testid="editor-exit-confirm"
                    className="fixed inset-0 bg-black/50 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
                    style={{ zIndex: WORKSPACE_EDITOR_Z_INDEX.exitConfirm }}
                >
                    <div className="nbu-modal-shell w-full max-w-sm space-y-4 p-6 text-center animate-[scaleIn_0.1s_ease-out]">
                        <div>
                            <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                                {showExitConfirm ? t('editorDiscard') : t('editorSwitchTitle')}
                            </h3>
                            <p className="text-sm text-gray-600 dark:text-gray-400 mt-2 leading-relaxed">
                                {showExitConfirm
                                    ? t('editorDiscardMsg')
                                    : showRetouchSwitchConfirm
                                      ? showRetouchSwitchConfirm.target === 'mask'
                                          ? t('warnClearDoodle')
                                          : t('warnClearMask')
                                      : t('warningSwitchMode')}
                            </p>
                        </div>
                        <div className="flex gap-3 pt-2">
                            <button
                                data-testid="editor-exit-keep"
                                onClick={() => {
                                    setShowExitConfirm(false);
                                    setShowModeSwitchConfirm(null);
                                    setShowRetouchSwitchConfirm(null);
                                }}
                                className="flex-1 px-4 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 rounded-lg transition-colors font-medium text-sm"
                            >
                                {t('editorKeep')}
                            </button>
                            <button
                                data-testid="editor-exit-discard"
                                onClick={() => {
                                    if (showExitConfirm) onCancel({ discardSharedContext: true });
                                    else if (showRetouchSwitchConfirm) confirmRetouchSwitch();
                                    else confirmModeSwitch();
                                }}
                                className="flex-1 px-4 py-2 bg-red-50 dark:bg-red-900/50 hover:bg-red-100 dark:hover:bg-red-800/60 text-red-600 dark:text-red-200 border border-red-200 dark:border-red-500/20 rounded-lg transition-colors font-medium text-sm"
                            >
                                {showExitConfirm ? t('editorYesDiscard') : t('editorSwitchBtn')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showTextToolFirstUseNotice && (
                <div
                    data-testid="editor-text-first-use-modal"
                    className="fixed inset-0 bg-black/50 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
                    style={{ zIndex: WORKSPACE_EDITOR_Z_INDEX.exitConfirm }}
                >
                    <div className="nbu-modal-shell w-full max-w-md space-y-4 p-6 animate-[scaleIn_0.1s_ease-out]">
                        <div>
                            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-amber-600 dark:text-amber-300">
                                {t('editorTextToolHintTitle')}
                            </p>
                            <h3 className="mt-2 text-lg font-bold text-gray-900 dark:text-gray-100">
                                {t('editorTextFirstUseTitle')}
                            </h3>
                            <p className="mt-2 text-sm leading-relaxed text-gray-600 dark:text-gray-400">
                                {t('editorTextFirstUseBody')}
                            </p>
                        </div>
                        <div className="flex justify-end pt-2">
                            <button
                                data-testid="editor-text-first-use-confirm"
                                onClick={handleConfirmTextToolFirstUse}
                                className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-black shadow-lg shadow-amber-500/20 transition-colors hover:bg-amber-400"
                            >
                                {t('editorTextFirstUseConfirm')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* === MAIN WORKSPACE === */}
            <div className="flex-1 relative bg-gray-200 dark:bg-[#050505] overflow-hidden flex flex-col transition-colors">
                {/* UI LAYER */}
                <div className="absolute inset-0 z-50 pointer-events-none flex flex-col justify-between p-4">
                    <div className="relative z-10 flex justify-between items-start">
                        {/* Top Actions */}
                        <div className="nbu-toolbar-shell pointer-events-auto flex gap-2 p-1.5 transition-colors">
                            <div className="nbu-toolbar-segment grid grid-cols-4 gap-1 p-1">
                                <button
                                    onClick={() => handleSwitchMode('inpaint')}
                                    className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition-all ${mode === 'inpaint' ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
                                >
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        className="h-4 w-4"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                                        />
                                    </svg>
                                    <span>{t('modeInpaint')}</span>
                                </button>
                                <button
                                    onClick={() => handleSwitchMode('outpaint')}
                                    className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition-all ${mode === 'outpaint' ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
                                >
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        className="h-4 w-4"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="M3 3h6v2H5v4H3V3zm12 0h6v6h-2V5h-4V3zm0 14h4v-4h2v6h-6v-2zM3 15h2v4h4v2H3v-6z"
                                        />
                                    </svg>
                                    <span>{t('modeOutpaint')}</span>
                                </button>
                                <button
                                    data-testid="editor-mode-revolve"
                                    onClick={() => handleSwitchMode('revolve')}
                                    className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition-all ${mode === 'revolve' ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
                                >
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        className="h-4 w-4"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="M14 10l-2 1m0 0l-2-1m2 1v2.5M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
                                        />
                                    </svg>
                                    <span>{t('modeRevolve')}</span>
                                </button>
                                <button
                                    data-testid="editor-mode-layers"
                                    onClick={() => handleSwitchMode('layers')}
                                    className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition-all ${mode === 'layers' ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
                                >
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        className="h-4 w-4"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"
                                        />
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"
                                        />
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"
                                        />
                                    </svg>
                                    <span>{t('modeLayers')}</span>
                                </button>
                            </div>

                            {mode === 'inpaint' ? (
                                <>
                                    <button
                                        onClick={() => {
                                            if (retouchMode === 'mask') {
                                                setMaskHistory((prev) => undoHistoryState(prev));
                                            } else {
                                                setDoodleHistory((prev) => undoHistoryState(prev));
                                            }
                                        }}
                                        disabled={
                                            retouchMode === 'mask'
                                                ? !canUndoHistoryState(maskHistory)
                                                : !canUndoHistoryState(doodleHistory)
                                        }
                                        className="p-2 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded disabled:opacity-30 transition-colors"
                                        title={t('toolUndo')}
                                    >
                                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
                                            />
                                        </svg>
                                    </button>

                                    <div className="w-px bg-gray-300 dark:bg-gray-700 mx-1"></div>

                                    {/* REDO BUTTON */}
                                    <button
                                        onClick={() => {
                                            if (retouchMode === 'mask') {
                                                setMaskHistory((prev) => redoHistoryState(prev));
                                            } else {
                                                setDoodleHistory((prev) => redoHistoryState(prev));
                                            }
                                        }}
                                        disabled={
                                            retouchMode === 'mask'
                                                ? !canRedoHistoryState(maskHistory)
                                                : !canRedoHistoryState(doodleHistory)
                                        }
                                        className="p-2 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded disabled:opacity-30 transition-colors"
                                        title={t('toolRedo')}
                                    >
                                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M21 10h-10a8 8 0 00-8 8v2M21 10l-6 6m6-6l-6-6"
                                            />
                                        </svg>
                                    </button>

                                    <div className="w-px bg-gray-300 dark:bg-gray-700 mx-1"></div>
                                    <button
                                        onClick={() => resetTools(false)}
                                        disabled={isGenerating}
                                        className="px-3 text-xs font-bold text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded uppercase transition-colors disabled:opacity-50"
                                    >
                                        {t('btnReset')}
                                    </button>
                                </>
                            ) : mode === 'revolve' ? (
                                <>
                                    <div className="flex items-center gap-1">
                                        <button
                                            data-testid="editor-revolve-preset-front"
                                            onClick={() => setRevolveTransform((p) => ({ ...p, yaw: 0, pitch: 0 }))}
                                            disabled={isGenerating}
                                            className={`px-2 py-1 text-xs font-bold rounded transition-colors ${revolveTransform.yaw === 0 && revolveTransform.pitch === 0 ? 'bg-amber-500 text-black shadow-sm' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                            title={t('revolvePresetFront')}
                                        >
                                            {t('revolvePresetFront')}
                                        </button>
                                        <button
                                            data-testid="editor-revolve-preset-left"
                                            onClick={() => setRevolveTransform((p) => ({ ...p, yaw: -30 }))}
                                            disabled={isGenerating}
                                            className="px-2 py-1 text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                                            title={t('revolvePresetLeft')}
                                        >
                                            {t('revolvePresetLeft')}
                                        </button>
                                        <button
                                            data-testid="editor-revolve-preset-right"
                                            onClick={() => setRevolveTransform((p) => ({ ...p, yaw: 30 }))}
                                            disabled={isGenerating}
                                            className="px-2 py-1 text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                                            title={t('revolvePresetRight')}
                                        >
                                            {t('revolvePresetRight')}
                                        </button>
                                        <button
                                            data-testid="editor-revolve-preset-high"
                                            onClick={() => setRevolveTransform((p) => ({ ...p, pitch: 20 }))}
                                            disabled={isGenerating}
                                            className="px-2 py-1 text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                                            title={t('revolvePresetHigh')}
                                        >
                                            {t('revolvePresetHigh')}
                                        </button>
                                        <button
                                            data-testid="editor-revolve-preset-low"
                                            onClick={() => setRevolveTransform((p) => ({ ...p, pitch: -20 }))}
                                            disabled={isGenerating}
                                            className="px-2 py-1 text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                                            title={t('revolvePresetLow')}
                                        >
                                            {t('revolvePresetLow')}
                                        </button>
                                    </div>

                                    <div className="w-px bg-gray-300 dark:bg-gray-700 mx-1"></div>

                                    {/* Yaw & Pitch & Zoom Badges */}
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            data-testid="editor-revolve-yaw-badge"
                                            onClick={() => setRevolveTransform((p) => ({ ...p, yaw: 0 }))}
                                            disabled={isGenerating || revolveTransform.yaw === 0}
                                            className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold transition-colors ${
                                                revolveTransform.yaw !== 0
                                                    ? 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20'
                                                    : 'text-gray-400 dark:text-gray-500 cursor-default'
                                            }`}
                                            title={`Yaw: ${revolveTransform.yaw}° (Click to reset 0°)`}
                                        >
                                            Y:{' '}
                                            {revolveTransform.yaw > 0
                                                ? `+${revolveTransform.yaw}`
                                                : revolveTransform.yaw}
                                            °
                                        </button>
                                        <button
                                            data-testid="editor-revolve-pitch-badge"
                                            onClick={() => setRevolveTransform((p) => ({ ...p, pitch: 0 }))}
                                            disabled={isGenerating || revolveTransform.pitch === 0}
                                            className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold transition-colors ${
                                                revolveTransform.pitch !== 0
                                                    ? 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20'
                                                    : 'text-gray-400 dark:text-gray-500 cursor-default'
                                            }`}
                                            title={`Pitch: ${revolveTransform.pitch}° (Click to reset 0°)`}
                                        >
                                            P:{' '}
                                            {revolveTransform.pitch > 0
                                                ? `+${revolveTransform.pitch}`
                                                : revolveTransform.pitch}
                                            °
                                        </button>
                                        <button
                                            data-testid="editor-revolve-zoom-badge"
                                            onClick={() => setRevolveTransform((p) => ({ ...p, zoom: 1 }))}
                                            disabled={isGenerating || (revolveTransform.zoom ?? 1) === 1}
                                            className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-bold transition-colors ${
                                                (revolveTransform.zoom ?? 1) !== 1
                                                    ? 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20'
                                                    : 'text-gray-400 dark:text-gray-500 cursor-default'
                                            }`}
                                            title={`Zoom: ${Math.round((revolveTransform.zoom ?? 1) * 100)}% (Click to reset 100%)`}
                                        >
                                            Z: {Math.round((revolveTransform.zoom ?? 1) * 100)}%
                                        </button>
                                        {((revolveTransform.panX ?? 0) !== 0 || (revolveTransform.panY ?? 0) !== 0) && (
                                            <button
                                                data-testid="editor-revolve-pan-badge"
                                                onClick={() => setRevolveTransform((p) => ({ ...p, panX: 0, panY: 0 }))}
                                                disabled={isGenerating}
                                                className="px-1.5 py-0.5 rounded text-[11px] font-mono font-bold transition-colors text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20"
                                                title="Pan (Click to reset center)"
                                            >
                                                Pan: {revolveTransform.panX ?? 0}, {revolveTransform.panY ?? 0}
                                            </button>
                                        )}
                                    </div>

                                    <div className="w-px bg-gray-300 dark:bg-gray-700 mx-1"></div>
                                    <button
                                        data-testid="editor-revolve-reset"
                                        onClick={() =>
                                            setRevolveTransform({ yaw: 0, pitch: 0, panX: 0, panY: 0, zoom: 1 })
                                        }
                                        disabled={
                                            isGenerating ||
                                            (revolveTransform.yaw === 0 &&
                                                revolveTransform.pitch === 0 &&
                                                (revolveTransform.panX ?? 0) === 0 &&
                                                (revolveTransform.panY ?? 0) === 0 &&
                                                (revolveTransform.zoom ?? 1) === 1)
                                        }
                                        className="px-3 text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded uppercase transition-colors disabled:opacity-50"
                                    >
                                        {t('btnReset')}
                                    </button>
                                    {isNb3Model ? (
                                        <>
                                            <div className="w-px bg-gray-300 dark:bg-gray-700 mx-1"></div>
                                            <button
                                                type="button"
                                                data-testid="editor-revolve-nb3-depth-btn"
                                                onClick={() => void handleFetchNb3NeuralDepth()}
                                                disabled={isGenerating || isLoadingNeuralDepth || !activeSourceUrl}
                                                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 ${
                                                    hasNeuralDepth
                                                        ? 'bg-emerald-500 text-black shadow-sm'
                                                        : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'
                                                }`}
                                                title={t('nb3RevolveNeuralDepthHint')}
                                            >
                                                {isLoadingNeuralDepth
                                                    ? t('nb3RevolveNeuralDepthLoading')
                                                    : t('nb3RevolveNeuralDepthBtn')}
                                            </button>
                                        </>
                                    ) : null}
                                </>
                            ) : mode === 'layers' ? null : (
                                <>
                                    <button
                                        data-testid="editor-fit-view"
                                        onClick={() => fitImageToFrame('contain')}
                                        disabled={isGenerating}
                                        className="px-2 py-1.5 text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                                        title={t('btnFit')}
                                    >
                                        {t('btnFit')}
                                    </button>
                                    <button
                                        data-testid="editor-fill-view"
                                        onClick={() => fitImageToFrame('cover')}
                                        disabled={isGenerating}
                                        className="px-2 py-1.5 text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                                        title={t('btnFill')}
                                    >
                                        {t('btnFill')}
                                    </button>

                                    <div className="w-px bg-gray-300 dark:bg-gray-700 mx-1"></div>

                                    {/* Alignment Tools */}
                                    <div className="flex gap-1">
                                        <button
                                            onClick={() => alignImage('left')}
                                            disabled={isGenerating}
                                            className="p-1.5 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                                            title={t('btnAlignLeft')}
                                        >
                                            <svg
                                                className="w-4 h-4"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                            >
                                                <path
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    strokeWidth={2}
                                                    d="M4 4h2v16H4V4zm4 4h10v8H8V8z"
                                                />
                                            </svg>
                                        </button>
                                        <button
                                            onClick={() => alignImage('right')}
                                            disabled={isGenerating}
                                            className="p-1.5 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                                            title={t('btnAlignRight')}
                                        >
                                            <svg
                                                className="w-4 h-4"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                            >
                                                <path
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    strokeWidth={2}
                                                    d="M20 4h-2v16h2V4zM6 8h10v8H6V8z"
                                                />
                                            </svg>
                                        </button>
                                        <button
                                            onClick={() => alignImage('top')}
                                            disabled={isGenerating}
                                            className="p-1.5 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                                            title={t('btnAlignTop')}
                                        >
                                            <svg
                                                className="w-4 h-4"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                            >
                                                <path
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    strokeWidth={2}
                                                    d="M4 4h16v2H4V4zm4 4h8v10H8V8z"
                                                />
                                            </svg>
                                        </button>
                                        <button
                                            onClick={() => alignImage('bottom')}
                                            disabled={isGenerating}
                                            className="p-1.5 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 rounded transition-colors"
                                            title={t('btnAlignBottom')}
                                        >
                                            <svg
                                                className="w-4 h-4"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                            >
                                                <path
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    strokeWidth={2}
                                                    d="M4 20h16v-2H4v2zm4-4h8V6H8v10z"
                                                />
                                            </svg>
                                        </button>
                                    </div>

                                    <div className="w-px bg-gray-300 dark:bg-gray-700 mx-1"></div>
                                    <button
                                        data-testid="editor-reset"
                                        onClick={() => resetTools(false)}
                                        disabled={isGenerating}
                                        className="px-3 text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded uppercase transition-colors disabled:opacity-50"
                                    >
                                        {t('btnReset')}
                                    </button>
                                    {mode === 'outpaint' && isNb3Model ? (
                                        <>
                                            <div className="w-px bg-gray-300 dark:bg-gray-700 mx-1"></div>
                                            <button
                                                type="button"
                                                data-testid="editor-nb3-upscale-toggle"
                                                aria-pressed={isDirectUpscaleEnabled}
                                                disabled={isGenerating}
                                                onClick={() => setIsDirectUpscaleEnabled((prev) => !prev)}
                                                title={t('nb3UpscaleHint')}
                                                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 ${
                                                    isDirectUpscaleEnabled
                                                        ? 'bg-amber-500 text-black shadow-sm'
                                                        : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'
                                                }`}
                                            >
                                                {t('nb3UpscaleToggle')}
                                            </button>
                                            {is8KUpscaleBlocked ? (
                                                <span
                                                    data-testid="editor-nb3-upscale-8k-warning"
                                                    className="inline-flex items-center rounded-md border border-red-400/50 bg-red-500/15 px-2 py-1 text-[10px] font-bold text-red-600 dark:text-red-300"
                                                >
                                                    {t('nb3Upscale8kLocked')}
                                                </span>
                                            ) : null}
                                        </>
                                    ) : mode === 'outpaint' ? (
                                        <>
                                            <div className="w-px bg-gray-300 dark:bg-gray-700 mx-1"></div>
                                            <span
                                                data-testid="editor-nb3-upscale-model-notice"
                                                className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                                            >
                                                {t('nb3RequiresModelNotice')}
                                            </span>
                                        </>
                                    ) : null}
                                </>
                            )}
                        </div>

                        <button
                            data-testid="editor-close"
                            onClick={handleExit}
                            disabled={isGenerating}
                            className="pointer-events-auto rounded-full border border-red-200 bg-red-100 p-3 text-red-600 shadow-lg transition-colors hover:bg-red-200 disabled:opacity-30 dark:border-red-500/30 dark:bg-red-900/40 dark:text-red-200 dark:hover:bg-red-900/80"
                            title={t('sketchExitTitle')}
                        >
                            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M6 18L18 6M6 6l12 12"
                                />
                            </svg>
                        </button>
                    </div>

                    <div className="flex-1 relative">
                        {/* Left Tools (Inpaint) */}
                        {mode === 'inpaint' && leftDockTopOffset !== null && (
                            <div
                                data-testid="editor-retouch-toolbar"
                                className="nbu-toolbar-shell fixed left-4 flex flex-col gap-2 p-1.5 pointer-events-auto transition-all md:left-5"
                                style={{ top: leftDockTopOffset }}
                            >
                                <button
                                    onClick={() => setActiveTool('pan')}
                                    disabled={isGenerating}
                                    className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${activeTool === 'pan' ? 'bg-amber-500 text-black shadow-md' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                    title={t('toolPan')}
                                >
                                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="M7 11.5V14m0-2.5v-6a1.5 1.5 0 113 0m-3 6a1.5 1.5 0 00-3 0v2a7.5 7.5 0 0015 0v-5a1.5 1.5 0 00-3 0m-6-3V11m0-5.5v-1a1.5 1.5 0 013 0v1m0 0V11m0-5.5a1.5 1.5 0 013 0v3m0 0V11"
                                        />
                                    </svg>
                                </button>

                                <div className="w-full h-px bg-gray-200 dark:bg-gray-700 my-0.5"></div>

                                {/* Mask Pen - Marker Icon */}
                                <button
                                    data-testid="editor-tool-brush"
                                    onClick={() => handleSwitchRetouchMode('mask')}
                                    disabled={isGenerating}
                                    className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${retouchMode === 'mask' && activeTool === 'brush' ? 'bg-amber-500 text-black shadow-md' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                    title={t('toolMask')}
                                >
                                    <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 24 24">
                                        <path d="M13.2 3.5l5.3 5.3c.2.2.2.5 0 .7l-8.5 8.5H7v-3L15.5 6.5l-2.3-2.3L4.7 12.7v3.6h-2v-4.3L12.5 2.2c.2-.2.5-.2.7 0zM4 20h16v2H4z" />
                                    </svg>
                                </button>

                                {retouchMode === 'mask' && (
                                    <>
                                        <button
                                            data-testid="editor-tool-rect"
                                            onClick={() => setActiveTool('rect')}
                                            disabled={isGenerating}
                                            className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${activeTool === 'rect' ? 'bg-amber-500 text-black shadow-md' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                            title={t('toolRectSelect')}
                                            aria-label={t('toolRectSelect')}
                                        >
                                            <svg
                                                className="h-6 w-6"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                                strokeWidth={2}
                                            >
                                                <rect
                                                    x="4"
                                                    y="5"
                                                    width="16"
                                                    height="14"
                                                    rx="1.5"
                                                    strokeDasharray="3 2"
                                                />
                                            </svg>
                                        </button>
                                        <button
                                            data-testid="editor-tool-lasso"
                                            onClick={() => setActiveTool('lasso')}
                                            disabled={isGenerating}
                                            className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${activeTool === 'lasso' ? 'bg-amber-500 text-black shadow-md' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                            title={t('nb3ToolLasso')}
                                            aria-label={t('nb3ToolLasso')}
                                        >
                                            <svg
                                                className="h-6 w-6"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                                strokeWidth={2}
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            >
                                                <path d="M7 22a5 5 0 0 1-2-4" />
                                                <path d="M7 16.93c.96.43 1.96.74 2.99.91" />
                                                <path d="M3.34 14A6.8 6.8 0 0 1 2 10c0-4.42 4.48-8 10-8s10 3.58 10 8a7.19 7.19 0 0 1-.33 2" />
                                                <path d="M5 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
                                                <path d="M14.33 22h-.09a.35.35 0 0 1-.24-.32v-10a.34.34 0 0 1 .33-.34c.08 0 .15.03.21.08l7.34 6a.33.33 0 0 1-.21.59h-4.49l-2.57 3.85a.35.35 0 0 1-.28.14Z" />
                                            </svg>
                                        </button>
                                        <button
                                            data-testid="editor-tool-smart-select"
                                            onClick={() => setActiveTool('smart-select')}
                                            disabled={isGenerating}
                                            className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${activeTool === 'smart-select' ? 'bg-amber-500 text-black shadow-md' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                            title={t('nb3ToolSmartSelect')}
                                            aria-label={t('nb3ToolSmartSelect')}
                                        >
                                            <SparklesIcon className="h-6 w-6" />
                                        </button>
                                        <button
                                            data-testid="editor-tool-move-selection"
                                            onClick={() => setActiveTool('move-selection')}
                                            disabled={isGenerating || !hasActiveMaskShapes(maskPaths)}
                                            className={`p-3 rounded-lg transition-colors disabled:opacity-40 ${activeTool === 'move-selection' ? 'bg-amber-500 text-black shadow-md' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                            title={t('nb3ToolMoveSelection')}
                                            aria-label={t('nb3ToolMoveSelection')}
                                        >
                                            <svg
                                                className="h-6 w-6"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                                strokeWidth={2}
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            >
                                                <path d="M5 9l-3 3 3 3" />
                                                <path d="M9 5l3-3 3 3" />
                                                <path d="M15 19l-3 3-3-3" />
                                                <path d="M19 9l3 3-3 3" />
                                                <path d="M2 12h20" />
                                                <path d="M12 2v20" />
                                            </svg>
                                        </button>
                                        <button
                                            data-testid="editor-mask-invert-toggle"
                                            aria-pressed={invertMask}
                                            onClick={() => setInvertMask((prev) => !prev)}
                                            disabled={isGenerating}
                                            className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${invertMask ? 'bg-amber-500 text-black shadow-md' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                            title={t('nb3MaskInvert')}
                                            aria-label={t('nb3MaskInvert')}
                                        >
                                            <svg
                                                className="h-6 w-6"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                                strokeWidth={2}
                                            >
                                                <circle cx="12" cy="12" r="9" />
                                                <path d="M12 3v18a9 9 0 0 0 0-18Z" fill="currentColor" />
                                            </svg>
                                        </button>
                                        <select
                                            data-testid="editor-mask-dilation-select"
                                            value={String(maskDilationPx)}
                                            disabled={isGenerating}
                                            aria-label={t('nb3MaskDilation')}
                                            title={t('nb3MaskDilation')}
                                            onChange={(e) => setMaskDilationPx(Number(e.target.value))}
                                            className="rounded-lg border border-gray-300 bg-white/90 px-1 py-1 text-[10px] font-mono font-bold text-gray-800 outline-none focus:border-amber-500 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
                                        >
                                            <option value="0">0px</option>
                                            <option value="3">3px</option>
                                            <option value="6">6px</option>
                                        </select>
                                        <button
                                            data-testid="editor-magic-erase-btn"
                                            onClick={handleMagicErase}
                                            disabled={isGenerating || !hasActiveMaskShapes(maskPaths)}
                                            className="rounded-lg bg-red-500/15 p-2 text-[10px] font-bold text-red-600 transition-colors hover:bg-red-500/25 disabled:opacity-40 dark:text-red-300"
                                            title={t('nb3MagicErase')}
                                            aria-label={t('nb3MagicErase')}
                                        >
                                            {t('nb3MagicEraseShort')}
                                        </button>
                                        <button
                                            data-testid="editor-tool-eraser"
                                            onClick={() => setActiveTool('eraser')}
                                            disabled={isGenerating}
                                            className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${activeTool === 'eraser' ? 'bg-amber-500 text-black shadow-md' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                            title={t('toolMaskEraser')}
                                            aria-label={t('toolMaskEraser')}
                                        >
                                            <svg
                                                className="h-6 w-6"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                                strokeWidth={2}
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            >
                                                <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" />
                                                <path d="M22 21H7" />
                                                <path d="m5 11 9 9" />
                                            </svg>
                                        </button>
                                        <button
                                            data-testid="editor-tool-text-retouch"
                                            onClick={() => setShowTextRetouchInspector((prev) => !prev)}
                                            disabled={isGenerating}
                                            aria-pressed={showTextRetouchInspector}
                                            className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${showTextRetouchInspector ? 'bg-amber-500 text-black shadow-md' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                            title={t('toolTextRetouch')}
                                            aria-label={t('toolTextRetouch')}
                                        >
                                            <svg
                                                className="h-6 w-6"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                                stroke="currentColor"
                                                strokeWidth={2}
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            >
                                                <path d="M4 7V4h16v3" />
                                                <path d="M9 20h6" />
                                                <path d="M12 4v16" />
                                            </svg>
                                        </button>
                                    </>
                                )}

                                {/* Doodle Pen - Pencil Icon (Explicitly set to ensure it's different) */}
                                <button
                                    data-testid="editor-doodle-mode"
                                    onClick={() => handleSwitchRetouchMode('doodle')}
                                    disabled={isGenerating}
                                    className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${retouchMode === 'doodle' && activeTool !== 'pan' ? 'bg-amber-500 text-black shadow-md' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                                    title={t('toolDoodle')}
                                >
                                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                                        />
                                    </svg>
                                </button>
                            </div>
                        )}

                        {mode === 'inpaint' && retouchMode === 'mask' && activeTool === 'smart-select' && (
                            <div
                                data-testid="editor-smart-select-bar"
                                className="nbu-toolbar-shell pointer-events-auto fixed left-20 flex items-center gap-2 rounded-xl px-3 py-2 shadow-xl md:left-24"
                                style={{ top: leftDockTopOffset ?? 120 }}
                            >
                                <input
                                    data-testid="editor-smart-select-query"
                                    type="text"
                                    value={smartSelectQuery}
                                    disabled={isGenerating || isSegmenting}
                                    onChange={(e) => setSmartSelectQuery(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && smartSelectQuery.trim()) {
                                            void runSmartSegmentation({ query: smartSelectQuery.trim() });
                                        }
                                    }}
                                    placeholder={t('nb3SmartSelectPlaceholder')}
                                    className="w-48 rounded-lg border border-gray-300 bg-white/90 px-2.5 py-1 text-xs text-gray-900 outline-none focus:border-amber-500 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
                                />
                                <button
                                    type="button"
                                    data-testid="editor-smart-select-run"
                                    disabled={isGenerating || isSegmenting || !smartSelectQuery.trim()}
                                    onClick={() => void runSmartSegmentation({ query: smartSelectQuery.trim() })}
                                    className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-bold text-black transition-colors hover:bg-amber-400 disabled:opacity-50"
                                >
                                    {isSegmenting ? t('nb3SmartSelectLoading') : t('nb3SmartSelectRun')}
                                </button>
                            </div>
                        )}

                        {mode === 'inpaint' && retouchMode === 'mask' && showTextRetouchInspector && (
                            <div
                                className="fixed left-20 md:left-24"
                                style={{ top: leftDockTopOffset ?? 120 }}
                            >
                                <EditorTextRetouchInspector
                                    spec={textEditSpec}
                                    onChange={setTextEditSpec}
                                    onClose={() => setShowTextRetouchInspector(false)}
                                    disabled={isGenerating}
                                    t={t}
                                />
                            </div>
                        )}

                        {/* Left Tools (Revolve: Orbit & Pan) */}
                        {mode === 'revolve' && leftDockTopOffset !== null && (
                            <div
                                data-testid="editor-revolve-toolbar"
                                className="nbu-toolbar-shell fixed left-4 flex flex-col gap-2 p-1.5 pointer-events-auto transition-all md:left-5"
                                style={{ top: leftDockTopOffset }}
                            >
                                {/* Orbit Tool */}
                                <button
                                    data-testid="editor-revolve-orbit-tool"
                                    onClick={() => setRevolveTool('orbit')}
                                    disabled={isGenerating}
                                    className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${
                                        revolveTool === 'orbit'
                                            ? 'bg-amber-500 text-black shadow-md'
                                            : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                                    }`}
                                    title={t('revolveToolOrbit')}
                                >
                                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                                        />
                                    </svg>
                                </button>

                                {/* Pan Tool */}
                                <button
                                    data-testid="editor-revolve-pan-tool"
                                    onClick={() => setRevolveTool('pan')}
                                    disabled={isGenerating}
                                    className={`p-3 rounded-lg transition-colors disabled:opacity-50 ${
                                        revolveTool === 'pan'
                                            ? 'bg-amber-500 text-black shadow-md'
                                            : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                                    }`}
                                    title={t('revolveToolPan')}
                                >
                                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="M7 11.5V14m0-2.5v-6a1.5 1.5 0 113 0m-3 6a1.5 1.5 0 00-3 0v2a7.5 7.5 0 0015 0v-5a1.5 1.5 0 00-3 0m-6-3V11m0-5.5v-1a1.5 1.5 0 013 0v1m0 0V11m0-5.5a1.5 1.5 0 013 0v3m0 0V11"
                                        />
                                    </svg>
                                </button>
                            </div>
                        )}

                        {/* Right Tools (Sliders / Colors / Layers Studio) */}
                        <div className="absolute right-0 top-1/2 -translate-y-1/2 flex flex-col gap-6 pointer-events-auto">
                            {mode === 'layers' && (
                                <EditorLayerStudioPanel
                                    layers={layers}
                                    selectedLayerId={selectedLayerId}
                                    onSelectLayer={setSelectedLayerId}
                                    onToggleLayerVisibility={handleToggleLayerVisibility}
                                    onMoveLayer={handleMoveLayer}
                                    onDeleteLayer={handleDeleteLayer}
                                    onUpdateLayer={handleUpdateLayer}
                                    onResetLayerTransform={handleResetLayerTransform}
                                    onFlattenLayers={() => void handleFlattenLayers()}
                                    onHarmonizeLayers={() => void handleHarmonizeLayers()}
                                    onEditLayerInRetouch={handleEditLayerInRetouch}
                                    showCheckerboard={showLayerCheckerboard}
                                    onToggleCheckerboard={() => setShowLayerCheckerboard((prev) => !prev)}
                                    onRunStudioTask={handleRunLayerStudioTask}
                                    isNb3Model={isNb3Model}
                                    isGenerating={isGenerating || isCompositingLayers}
                                    t={t}
                                />
                            )}
                            {/* Controls specific to Mask or Doodle */}
                            {mode === 'inpaint' && (
                                <div className="nbu-toolbar-shell flex flex-col items-center gap-2 px-2 py-3 transition-colors">
                                    {retouchMode === 'mask' ? (
                                        <>
                                            <div className="text-gray-500 dark:text-gray-400 mb-1">
                                                {/* Slider Icon - Marker Icon (Matched) */}
                                                <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
                                                    <path d="M13.2 3.5l5.3 5.3c.2.2.2.5 0 .7l-8.5 8.5H7v-3L15.5 6.5l-2.3-2.3L4.7 12.7v3.6h-2v-4.3L12.5 2.2c.2-.2.5-.2.7 0zM4 20h16v2H4z" />
                                                </svg>
                                            </div>
                                            <div className="h-32 w-2 relative flex justify-center">
                                                <input
                                                    type="range"
                                                    min="5"
                                                    max="200"
                                                    value={brushSize}
                                                    onChange={(e) => setBrushSize(Number(e.target.value))}
                                                    disabled={isGenerating}
                                                    className="absolute top-0 left-1/2 -translate-x-1/2 h-full w-32 -rotate-90 origin-center bg-transparent appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-amber-500 [&::-webkit-slider-thumb]:rounded-full disabled:opacity-50"
                                                    style={{ width: '128px' }}
                                                    title={t('toolSize')}
                                                />
                                            </div>
                                        </>
                                    ) : (
                                        /* Doodle Controls */
                                        <div className="flex flex-col gap-2">
                                            <button
                                                onClick={() => setActiveTool('pen')}
                                                className={`p-2 rounded-lg ${activeTool === 'pen' ? 'bg-amber-100 text-amber-600' : 'text-gray-400'}`}
                                                title={t('toolPen')}
                                            >
                                                <svg
                                                    className="w-5 h-5"
                                                    fill="none"
                                                    viewBox="0 0 24 24"
                                                    stroke="currentColor"
                                                >
                                                    <path
                                                        strokeLinecap="round"
                                                        strokeLinejoin="round"
                                                        strokeWidth={2}
                                                        d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                                                    />
                                                </svg>
                                            </button>
                                            <button
                                                data-testid="editor-text-tool"
                                                onClick={handleActivateTextTool}
                                                className={`p-2 rounded-lg ${activeTool === 'text' ? 'bg-amber-100 text-amber-600' : 'text-gray-400'}`}
                                                title={textToolButtonTitle}
                                                aria-label={t('editorTextToolHintTitle')}
                                            >
                                                <svg
                                                    className="w-5 h-5"
                                                    fill="none"
                                                    viewBox="0 0 24 24"
                                                    stroke="currentColor"
                                                >
                                                    <path
                                                        strokeLinecap="round"
                                                        strokeLinejoin="round"
                                                        strokeWidth={2}
                                                        d="M4 6h16M12 6v13"
                                                    />
                                                </svg>
                                            </button>
                                            <div className="w-full h-px bg-gray-200 dark:bg-gray-700 my-1"></div>
                                            {/* Colors */}
                                            <div className="flex flex-col gap-2 items-center">
                                                {DOODLE_COLORS.map((c) => (
                                                    <button
                                                        key={c}
                                                        onClick={() => setDoodleColor(c)}
                                                        className={`w-5 h-5 rounded-full border border-gray-300 dark:border-gray-600 shadow-sm ${doodleColor === c ? 'ring-2 ring-amber-500 scale-110' : ''}`}
                                                        style={{ backgroundColor: c }}
                                                    />
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Rotation Slider (Outpaint mode) */}
                            {mode === 'outpaint' && (
                                <div className="nbu-toolbar-shell flex flex-col items-center gap-2 rounded-full px-1.5 py-3 transition-colors">
                                    <button
                                        data-testid="editor-rotation-badge"
                                        onClick={() => handleRotationChange(0)}
                                        disabled={isGenerating || imgTransform.rotation === 0}
                                        className={`text-[10px] font-mono font-bold transition-colors ${
                                            imgTransform.rotation !== 0
                                                ? 'text-amber-600 dark:text-amber-400 hover:underline cursor-pointer'
                                                : 'text-gray-500 dark:text-gray-400 cursor-default'
                                        }`}
                                        title={`${t('toolRotation')}: ${Math.round(imgTransform.rotation)}° (Click to reset 0°)`}
                                    >
                                        {Math.round(imgTransform.rotation)}°
                                    </button>
                                    <div className="h-32 w-2 relative flex justify-center">
                                        <input
                                            data-testid="editor-rotation-slider"
                                            type="range"
                                            min="-180"
                                            max="180"
                                            step={isMagnetActive ? 45 : 1}
                                            value={Math.round(imgTransform.rotation)}
                                            onChange={(e) => handleRotationChange(Number(e.target.value))}
                                            disabled={isGenerating}
                                            className="absolute top-0 left-1/2 -translate-x-1/2 h-full w-32 -rotate-90 origin-center bg-transparent appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-amber-500 [&::-webkit-slider-thumb]:rounded-full disabled:opacity-50"
                                            style={{ width: '128px' }}
                                            title={t('toolRotation')}
                                        />
                                    </div>
                                    <button
                                        data-testid="editor-magnet-snap"
                                        onClick={toggleMagnet}
                                        disabled={isGenerating}
                                        aria-pressed={isMagnetActive}
                                        className={`flex flex-col items-center justify-center p-1.5 rounded-lg text-xs transition-colors ${
                                            isMagnetActive
                                                ? 'bg-amber-500 text-black font-bold shadow-sm ring-1 ring-amber-400'
                                                : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                                        }`}
                                        title={`${t('toolMagnetSnap')}: ${isMagnetActive ? 'ON' : 'OFF'}`}
                                    >
                                        <svg
                                            className="w-4 h-4"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth={2}
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        >
                                            <path
                                                d="M4 4v7a8 8 0 0 0 16 0V4h-4v7a4 4 0 0 1-8 0V4H4z"
                                                fill={isMagnetActive ? 'currentColor' : 'none'}
                                                fillOpacity={isMagnetActive ? 0.25 : 0}
                                            />
                                            <line x1="4" y1="8" x2="8" y2="8" strokeWidth={1.5} />
                                            <line x1="16" y1="8" x2="20" y2="8" strokeWidth={1.5} />
                                        </svg>
                                        <span className="text-[9px] font-mono font-bold leading-none mt-0.5">45°</span>
                                    </button>
                                </div>
                            )}

                            {/* Revolve Dual Sliders (Yaw & Pitch & Zoom) */}
                            {mode === 'revolve' && (
                                <div className="nbu-toolbar-shell flex flex-col items-center gap-3 rounded-2xl px-2 py-3 transition-colors">
                                    {/* Yaw Slider */}
                                    <div className="flex flex-col items-center gap-1">
                                        <div className="text-[10px] font-mono font-bold text-gray-500 dark:text-gray-400">
                                            Y: {revolveTransform.yaw}°
                                        </div>
                                        <div className="h-28 w-2 relative flex justify-center">
                                            <input
                                                data-testid="editor-revolve-yaw-slider"
                                                type="range"
                                                min="-90"
                                                max="90"
                                                step="1"
                                                value={revolveTransform.yaw}
                                                onChange={(e) =>
                                                    setRevolveTransform((p) => ({
                                                        ...p,
                                                        yaw: Number(e.target.value),
                                                    }))
                                                }
                                                disabled={isGenerating}
                                                className="absolute top-0 left-1/2 -translate-x-1/2 h-full w-28 -rotate-90 origin-center bg-transparent appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-amber-500 [&::-webkit-slider-thumb]:rounded-full disabled:opacity-50"
                                                style={{ width: '112px' }}
                                                title={t('revolveYaw')}
                                            />
                                        </div>
                                    </div>

                                    <div className="w-full h-px bg-gray-200 dark:bg-gray-700" />

                                    {/* Pitch Slider */}
                                    <div className="flex flex-col items-center gap-1">
                                        <div className="text-[10px] font-mono font-bold text-gray-500 dark:text-gray-400">
                                            P: {revolveTransform.pitch}°
                                        </div>
                                        <div className="h-28 w-2 relative flex justify-center">
                                            <input
                                                data-testid="editor-revolve-pitch-slider"
                                                type="range"
                                                min="-45"
                                                max="45"
                                                step="1"
                                                value={revolveTransform.pitch}
                                                onChange={(e) =>
                                                    setRevolveTransform((p) => ({
                                                        ...p,
                                                        pitch: Number(e.target.value),
                                                    }))
                                                }
                                                disabled={isGenerating}
                                                className="absolute top-0 left-1/2 -translate-x-1/2 h-full w-28 -rotate-90 origin-center bg-transparent appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-amber-500 [&::-webkit-slider-thumb]:rounded-full disabled:opacity-50"
                                                style={{ width: '112px' }}
                                                title={t('revolvePitch')}
                                            />
                                        </div>
                                    </div>

                                    <div className="w-full h-px bg-gray-200 dark:bg-gray-700" />

                                    {/* Zoom Slider */}
                                    <div className="flex flex-col items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={() => setRevolveTransform((p) => ({ ...p, zoom: 1 }))}
                                            disabled={isGenerating || (revolveTransform.zoom ?? 1) === 1}
                                            className={`text-[10px] font-mono font-bold transition-colors ${
                                                (revolveTransform.zoom ?? 1) !== 1
                                                    ? 'text-amber-600 dark:text-amber-400 hover:underline cursor-pointer'
                                                    : 'text-gray-500 dark:text-gray-400 cursor-default'
                                            }`}
                                            title="Zoom (Click to reset 100%)"
                                        >
                                            Z: {Math.round((revolveTransform.zoom ?? 1) * 100)}%
                                        </button>
                                        <div className="h-28 w-2 relative flex justify-center">
                                            <input
                                                data-testid="editor-revolve-zoom-slider"
                                                type="range"
                                                min="20"
                                                max="300"
                                                step="5"
                                                value={Math.round((revolveTransform.zoom ?? 1) * 100)}
                                                onChange={(e) =>
                                                    setRevolveTransform((p) => ({
                                                        ...p,
                                                        zoom: Math.round(Number(e.target.value)) / 100,
                                                    }))
                                                }
                                                disabled={isGenerating}
                                                className="absolute top-0 left-1/2 -translate-x-1/2 h-full w-28 -rotate-90 origin-center bg-transparent appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-amber-500 [&::-webkit-slider-thumb]:rounded-full disabled:opacity-50"
                                                style={{ width: '112px' }}
                                                title={t('revolveZoom')}
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Zoom Slider */}
                            {mode !== 'layers' && (
                                <div className="nbu-toolbar-shell flex flex-col items-center gap-2 rounded-full px-1.5 py-3 transition-colors">
                                    <div className="text-gray-500 dark:text-gray-400 mb-1">
                                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                                            />
                                        </svg>
                                    </div>
                                    <div className="h-32 w-2 relative flex justify-center">
                                        <input
                                            type="range"
                                            min="0.1"
                                            max="5"
                                            step="0.05"
                                            value={mode === 'outpaint' ? imgTransform.scale : viewport.zoom}
                                            onChange={(e) => {
                                                const v = Number(e.target.value);
                                                if (mode === 'outpaint') setImgTransform((p) => ({ ...p, scale: v }));
                                                else setViewport((p) => ({ ...p, zoom: v }));
                                            }}
                                            disabled={isGenerating}
                                            className="absolute top-0 left-1/2 -translate-x-1/2 h-full w-32 -rotate-90 origin-center bg-transparent appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-blue-500 [&::-webkit-slider-thumb]:rounded-full disabled:opacity-50"
                                            style={{ width: '128px' }}
                                            title={t('toolZoom')}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                    {mode !== 'layers' && (
                        <div className="pointer-events-auto mx-auto flex w-full max-w-[780px] flex-wrap items-center justify-center gap-3 px-4 pb-4">
                            {isNb3Model ? (
                                <label className="nbu-toolbar-shell flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-bold text-gray-800 shadow-md dark:text-gray-100">
                                    <input
                                        data-testid="editor-stay-in-studio-toggle"
                                        type="checkbox"
                                        checked={stayInEditor}
                                        disabled={isGenerating}
                                        onChange={(e) => setStayInEditor(e.target.checked)}
                                        className="h-3.5 w-3.5 accent-amber-500"
                                    />
                                    <span>{t('nb3StayInStudio')}</span>
                                </label>
                            ) : null}
                            <Button
                                data-testid="editor-generate"
                                onClick={handleGenerateClick}
                                disabled={isGenerating || is8KUpscaleBlocked}
                                className={`
                                    flex-1 min-w-0
                                    shadow-[0_0_40px_rgba(245,158,11,0.6)] border border-yellow-200/60 
                                    bg-gradient-to-r from-amber-600 via-yellow-500 to-orange-600 
                                    bg-[length:200%_auto] px-5 py-3.5 rounded-full text-sm font-black tracking-[0.18em] sm:text-base sm:tracking-widest
                                    relative group overflow-hidden transition-all duration-300 animate-gradient-xy hover:scale-105
                                `}
                            >
                                <span className="inline-flex items-center justify-center gap-1.5 text-center leading-tight drop-shadow-md">
                                    <span>
                                        {mode === 'outpaint' && isNb3Model && isDirectUpscaleEnabled
                                            ? t('nb3UpscaleAction')
                                            : t('btnRender')}
                                    </span>
                                    <SparklesIcon className="h-4 w-4 shrink-0" />
                                </span>
                            </Button>
                            {onQueueBatch && !(mode === 'outpaint' && isNb3Model && isDirectUpscaleEnabled) ? (
                                <Button
                                    data-testid="editor-queue-batch"
                                    variant="secondary"
                                    onClick={handleQueueBatchClick}
                                    disabled={isGenerating || Boolean(queueBatchDisabledReason)}
                                    title={queueBatchDisabledReason || undefined}
                                    className="flex-1 min-w-0 rounded-full border border-gray-300/70 px-5 py-3.5 text-sm font-extrabold tracking-[0.12em] text-gray-800 shadow-[0_12px_30px_rgba(15,23,42,0.08)] transition-all duration-300 hover:-translate-y-0.5 dark:border-gray-600/70 dark:text-gray-100 sm:text-base"
                                >
                                    <span className="text-center leading-tight">{t('composerQueueBatchJob')}</span>
                                </Button>
                            ) : null}
                        </div>
                    )}
                </div>

                {studioInlineNotice ? (
                    <div
                        data-testid="editor-studio-inline-notice"
                        role="status"
                        className="pointer-events-auto absolute left-1/2 top-4 z-30 flex max-w-md -translate-x-1/2 items-center gap-2 rounded-xl border border-amber-400/60 bg-amber-50/95 px-3 py-2 text-xs font-medium text-amber-900 shadow-lg backdrop-blur-md dark:border-amber-500/40 dark:bg-amber-950/90 dark:text-amber-100"
                    >
                        <span className="min-w-0 flex-1 truncate">{studioInlineNotice}</span>
                        <button
                            type="button"
                            onClick={() => setStudioInlineNotice(null)}
                            className="rounded px-1.5 py-0.5 text-[10px] font-bold hover:bg-amber-200/70 dark:hover:bg-amber-800/60"
                            aria-label="Dismiss"
                        >
                            x
                        </button>
                    </div>
                ) : null}

                {/* EVENT SURFACE */}
                <div
                    data-testid="editor-event-surface"
                    ref={eventSurfaceRef}
                    className={`absolute inset-0 z-10 touch-none w-full h-full 
                    ${interactionState === 'panning_viewport' || activeTool === 'pan' ? 'cursor-grab active:cursor-grabbing' : ''}
                    ${mode === 'inpaint' && (activeTool === 'brush' || activeTool === 'eraser') ? 'cursor-none' : ''}
                    ${mode === 'inpaint' && activeTool === 'pen' ? 'cursor-crosshair' : ''}
                    ${mode === 'inpaint' && activeTool === 'text' ? 'cursor-text' : ''}
                    ${mode === 'revolve' ? (interactionState === 'orbiting_revolve' || interactionState === 'panning_revolve' ? 'cursor-grabbing' : 'cursor-grab') : ''}
                    ${mode === 'outpaint' ? (interactionState === 'rotating_image' ? 'cursor-grabbing' : isOverRotationHandle ? 'cursor-grab' : 'cursor-move') : ''}
                `}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerCancel}
                    onPointerLeave={() => {
                        handlePointerUp();
                        setIsHovering(false);
                    }}
                    onPointerEnter={() => setIsHovering(true)}
                    onWheel={handleWheel}
                    onContextMenu={(e) => {
                        if (mode === 'revolve') {
                            e.preventDefault();
                        }
                    }}
                />

                {/* CONTENT LAYER */}
                <div className="absolute inset-0 z-0 flex items-center justify-center overflow-hidden bg-gray-200 dark:bg-[#101010] pointer-events-none transition-colors">
                    <div
                        className="origin-center will-change-transform"
                        style={{
                            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
                        }}
                    >
                        {mode === 'inpaint' ? (
                            <div
                                className="relative shadow-2xl"
                                style={{ width: originalDims.w, height: originalDims.h }}
                            >
                                <img src={activeSourceUrl || undefined} className="w-full h-full block" alt="Source" />
                                <canvas
                                    ref={overlayCanvasRef}
                                    width={originalDims.w}
                                    height={originalDims.h}
                                    className={`absolute inset-0 w-full h-full mix-blend-normal ${retouchMode === 'mask' ? 'opacity-60' : 'opacity-100'}`}
                                />
                                <div className="absolute inset-0 border border-white/20 pointer-events-none transition-colors duration-500" />
                            </div>
                        ) : mode === 'layers' ? (
                            <div
                                data-testid="editor-layers-canvas"
                                className={`relative overflow-hidden border border-gray-400 shadow-2xl transition-colors duration-500 dark:border-gray-700 ${
                                    showLayerCheckerboard ? 'bg-checkerboard' : 'bg-white dark:bg-[#18181b]'
                                }`}
                                style={{ width: originalDims.w || 512, height: originalDims.h || 512 }}
                            >
                                {layers.length > 0 ? (
                                    layers.map((layer) =>
                                        layer.visible ? (
                                            <img
                                                key={layer.id}
                                                data-testid={`editor-layer-canvas-img-${layer.id}`}
                                                src={layer.imageUrl}
                                                alt={layer.label}
                                                style={{
                                                    opacity: layer.opacity ?? 1,
                                                    transform: `translate(${layer.x ?? 0}px, ${layer.y ?? 0}px) rotate(${layer.rotation ?? 0}deg) scale(${layer.scale ?? 1})`,
                                                }}
                                                className="absolute inset-0 h-full w-full origin-center object-contain"
                                            />
                                        ) : null,
                                    )
                                ) : (
                                    <img
                                        src={activeSourceUrl || undefined}
                                        className="h-full w-full object-contain"
                                        alt="Source"
                                    />
                                )}
                            </div>
                        ) : mode === 'revolve' ? (
                            <div
                                className="relative overflow-hidden border border-gray-400 bg-checkerboard shadow-2xl transition-colors duration-500 dark:border-gray-700"
                                style={{ width: frameDims.w, height: frameDims.h }}
                            >
                                <canvas
                                    data-testid="editor-revolve-canvas"
                                    ref={revolveCanvasRef}
                                    width={frameDims.w}
                                    height={frameDims.h}
                                    className="w-full h-full block"
                                />
                                <div className="absolute top-2 left-2 pointer-events-none flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/70 text-[11px] font-mono font-medium text-emerald-300 backdrop-blur-sm border border-emerald-500/30 shadow-lg">
                                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                    <span>
                                        3DGS{' '}
                                        {revolveTransform.yaw > 0 ? `+${revolveTransform.yaw}` : revolveTransform.yaw}°
                                        /{' '}
                                        {revolveTransform.pitch > 0
                                            ? `+${revolveTransform.pitch}`
                                            : revolveTransform.pitch}
                                        °
                                    </span>
                                    {hasNeuralDepth ? (
                                        <span
                                            data-testid="editor-revolve-neural-depth-badge"
                                            className="ml-1 rounded bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200"
                                        >
                                            {t('nb3RevolveNeuralDepthBadge')}
                                        </span>
                                    ) : null}
                                </div>
                            </div>
                        ) : (
                            <div
                                className="relative overflow-hidden border border-gray-400 bg-checkerboard shadow-2xl transition-colors duration-500 dark:border-gray-700"
                                style={{ width: frameDims.w, height: frameDims.h }}
                            >
                                <div
                                    className="absolute top-1/2 left-1/2 origin-center"
                                    style={{
                                        width: originalDims.w,
                                        height: originalDims.h,
                                        transform: `translate(-50%, -50%) translate(${imgTransform.x}px, ${imgTransform.y}px) rotate(${imgTransform.rotation}deg) scale(${imgTransform.scale})`,
                                    }}
                                >
                                    <img
                                        src={activeSourceUrl || undefined}
                                        className="w-full h-full object-cover shadow-xl"
                                        alt="Source"
                                    />
                                    <div className="absolute inset-0 border-2 border-blue-500/50 transition-colors" />

                                    {/* Rotation Handle Widget */}
                                    <div
                                        data-testid="editor-rotation-handle"
                                        className="absolute left-1/2 -top-7 flex -translate-x-1/2 flex-col items-center pointer-events-none"
                                        style={{ transformOrigin: 'bottom center' }}
                                    >
                                        <div
                                            className={`w-3.5 h-3.5 rounded-full border-2 bg-white shadow-md transition-all ${
                                                isOverRotationHandle || interactionState === 'rotating_image'
                                                    ? 'border-amber-500 bg-amber-100 scale-125'
                                                    : 'border-blue-500'
                                            }`}
                                        />
                                        <div className="w-0.5 h-3.5 bg-blue-500/80" />
                                    </div>
                                </div>

                                {/* 8-way Asymmetric Outpaint Frame Drag Handles */}
                                {(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const).map((dir) => {
                                    const posClass =
                                        dir === 'n'
                                            ? 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 h-3 w-12 cursor-ns-resize'
                                            : dir === 's'
                                              ? 'left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 h-3 w-12 cursor-ns-resize'
                                              : dir === 'e'
                                                ? 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2 h-12 w-3 cursor-ew-resize'
                                                : dir === 'w'
                                                  ? 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 h-12 w-3 cursor-ew-resize'
                                                  : dir === 'ne'
                                                    ? 'right-0 top-0 translate-x-1/2 -translate-y-1/2 h-4 w-4 cursor-nesw-resize'
                                                    : dir === 'nw'
                                                      ? 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 h-4 w-4 cursor-nwse-resize'
                                                      : dir === 'se'
                                                        ? 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 h-4 w-4 cursor-nwse-resize'
                                                        : 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 h-4 w-4 cursor-nesw-resize';
                                    return (
                                        <button
                                            key={dir}
                                            type="button"
                                            data-testid={`editor-outpaint-handle-${dir}`}
                                            aria-label={`Resize outpaint frame ${dir}`}
                                            onPointerDown={(e) => handleOutpaintHandlePointerDown(dir, e)}
                                            className={`pointer-events-auto absolute z-20 rounded-full border-2 border-amber-500 bg-white shadow-md transition-transform hover:scale-125 ${posClass}`}
                                        />
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* BRUSH / ERASER CURSOR */}
                {mode === 'inpaint' &&
                    (activeTool === 'brush' || activeTool === 'eraser') &&
                    retouchMode === 'mask' &&
                    isHovering &&
                    cursorPos &&
                    !isGenerating && (
                        <div
                            className={`fixed pointer-events-none rounded-full border backdrop-invert ${
                                activeTool === 'eraser'
                                    ? 'border-white bg-black/30'
                                    : 'border-white/80 bg-red-500/40'
                            }`}
                            style={{
                                zIndex: WORKSPACE_EDITOR_Z_INDEX.brushCursor,
                                left: cursorPos.x,
                                top: cursorPos.y,
                                width: brushSize * resolutionScale * viewport.zoom,
                                height: brushSize * resolutionScale * viewport.zoom,
                                transform: 'translate(-50%, -50%)',
                            }}
                        />
                    )}
            </div>

            {/* TEXT INPUT OVERLAY (Moved to Root for correct positioning) */}
            {showTextInput && (
                <div
                    className="absolute z-[200] max-w-[340px]"
                    style={{
                        left: showTextInput.x,
                        top: showTextInput.y,
                        transform: 'translateY(-50%)',
                    }}
                >
                    <div className="rounded-xl border border-white/20 bg-black/70 p-2 shadow-2xl backdrop-blur-md">
                        <div className="flex items-center gap-1">
                            <input
                                ref={textInputRef}
                                type="text"
                                onKeyDown={handleTextSubmit}
                                className="min-w-[220px] bg-transparent px-3 py-2 text-lg text-white outline-none placeholder:text-white/50"
                                placeholder={t('editorTextInputPlaceholder')}
                                autoFocus
                            />
                            <button
                                onClick={commitText}
                                className="p-2 bg-green-500 hover:bg-green-600 text-white rounded-lg shadow-lg transition-colors border border-white/20"
                            >
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={3}
                                        d="M5 13l4 4L19 7"
                                    />
                                </svg>
                            </button>
                        </div>
                        <div className="mt-2 space-y-1 px-1">
                            <p className="text-[11px] leading-relaxed text-white/85">
                                {t('editorTextInputHintPrimary')}
                            </p>
                            <p className="text-[11px] leading-relaxed text-white/65">
                                {t('editorTextInputHintSecondary')}
                            </p>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ImageEditor;
