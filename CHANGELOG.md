# Changelog

## v5.14.0 - 2026-12-20

- Release title: Nano Banana Ultra 5.14.0 - Nano Banana 3 Full Flow/Gemini Studio Bundle: Smart Segmentation, Interactive Layers, Live SVG Editor, Neural Depth 3DGS, Asymmetric Outpaint & Streaming Continuity
- Release summary:
    - **Freeform Lasso, Smart Segmentation, Mask Controls, Magic Erase & Object Reposition (`plugins/utils/nb3Segmentation.ts`, `utils/nb3EditorStudio.ts`, `components/ImageEditor.tsx`, `plugins/routes/generateRoutes.ts`, `services/geminiService.ts`)**:
        - Added Freeform Lasso (`lasso`), Smart Select click/query object segmentation (`POST /api/images/segment` using `gemini-helium` -> `gemini-3.5-flash-lite` fallback with quoted, control-char-sanitized queries and coordinate clamping), Invert Mask toggle, separable O(W*H) binary Mask Dilation (`0 / 3 / 6px`) previewed on overlay and applied to both hard masks and legacy composites, one-click Magic Erase, and cut-and-move/resize Object Reposition (`exportMovedSelectionHardMaskPair`).
        - Added visible inline notices (`editor-studio-inline-notice`) and stale-request/unmount guards across segmentation and depth fetches.
    - **Interactive Layer Studio Transform, Reorder, Flatten & AI Harmonize (`components/EditorLayerStudioPanel.tsx`, `components/ImageEditor.tsx`, `utils/nb3EditorStudio.ts`)**:
        - Added direct canvas drag repositioning, opacity/scale/rotation sliders, Reset Transform, Z-index Up/Down reordering, pure-updater layer deletion, protocol-safe Flatten & Download PNG (`exportFlattenedLayersDataUrl`), and AI Harmonize Composite (`Layer Harmonize`) with in-flight double-click guards and decode failure feedback.
    - **Local Sanitized Live SVG `<text>` / `<g>` Inspector (`utils/nb3SvgInspector.ts`, `components/EditorSvgInspectorPanel.tsx`)**:
        - Added zero-latency, zero-token live editing of SVG `<text>` content/color/font size and `<g>`/vector fills with draft-buffered inputs to preserve partial typing, plus PNG rasterization export clamped to `4096px`.
        - Hardened SVG sanitization: rejects `<!DOCTYPE` / `<!ENTITY`, strips `<style>` and SMIL `<animate*>`/`<set>` tags, validates `localName` for custom-prefix `x:href` attributes, strips CSS comments before checking `@import`/`expression()`, and enforces a strict URL allowlist (`#fragment` and base64 raster data URLs only).
    - **NB3 Neural Depth / Normals 3DGS & Asymmetric Outpaint Handles (`utils/gaussianSplatting.ts`, `utils/nb3EditorStudio.ts`, `components/ImageEditor.tsx`, `plugins/routes/generateRoutes.ts`)**:
        - Added `POST /api/images/nb3-perception` (`task: 'dense_perception'`, `depth` / `normals`) driving WebGL2 3DGS point clouds via optional `externalDepthMap` / `externalNormalMap` (with automatic reset on source image change), and upgraded NB3 Revolve generation to submit binary disocclusion hard masks (`Revolve Hard Mask`) while preserving `#00ff00` for non-NB3 models.
        - Added 8-way asymmetric Outpaint edge/corner drag handles (`n`/`s`/`e`/`w`/`ne`/`nw`/`se`/`sw`) clamped to `[64, 8192]` with automatic closest-ratio sync that never locks out external preset changes.
    - **Multi-Turn `previous_interaction_id`, Stay in Studio & `v1beta` SSE Streaming (`plugins/utils/nb3Interactions.ts`, `plugins/routes/generateRoutes.ts`, `utils/liveProgressCapabilities.ts`, `hooks/usePerformGeneration.ts`, `hooks/useWorkspaceEditorActions.ts`, `hooks/useWorkspaceOrchestrator.ts`, `App.tsx`, `services/geminiService.ts`)**:
        - Added the opt-in "Stay in Studio" toggle (`default: false`) with `editorSessionTokenRef` race protection and `previous_interaction_id` forwarding on eligible tasks (`hard_mask_edit`, `layer_decomposition`, `transparent_cutout`) while auto-stripping on `upscale`, `svg_layering`, and `dense_perception`.
        - Moved `previousInteractionId` HTTP `400` validation before early task returns, validated extracted upstream `interactionId` values, enabled NDJSON streaming on `/api/images/generate-stream` via `executeNb3StudioInteractionStream` (with `isNb3StudioStreamEligible` enforcement, SSE error propagation, early-exit reader cancellation, accurate mid-stream failure summaries, and delta/summary `resultParts` deduplication).
    - **9-Language Localization & Automated Tests (`utils/translations/*.ts`, `tests/*`)**:
        - Added all new studio translation keys across all 9 supported languages (`en`, `zh_TW`, `zh_CN`, `ja`, `ko`, `es`, `fr`, `de`, `ru`) with full parity including `nb3SmartSelectNoResults`.
        - Added `tests/nb3SvgInspector.test.ts`, `tests/nb3Segmentation.test.ts`, and `tests/ImageEditor.nb3FullBundle.test.tsx`, and expanded `tests/nb3Interactions.test.ts` and `tests/nb3EditorStudio.test.ts`; verified by `npm.cmd run typecheck` (0 errors), 138 Vitest test files (1,286 tests passing), and `npm.cmd run build` (2.31s).

## v5.13.0 - 2026-12-20

- Release title: Nano Banana Ultra 5.13.0 - Nano Banana 3 Editor Studio: Region Masking, Direct Upscale, Layer Studio & In-Image Text Retouch
- Release summary:
    - **Region Selection, Mask Eraser & Localized `v1beta` Hard Mask Edit (`utils/nb3EditorStudio.ts`, `components/ImageEditor.tsx`, `plugins/utils/nb3Interactions.ts`, `plugins/routes/generateRoutes.ts`)**:
        - Added Rectangle Box Selection (`rect`) and Mask Eraser (`eraser`) tools alongside Brush in `inpaint` mask mode, with safe `pointercancel` vs `pointerup` draft rectangle cleanup, `loadedSourceUrlRef` stale-image clearing, and `hasActiveMaskShapes` checks.
        - On `gemini-nano-banana-3`, submits clean `base_image` and matching-dimension lossless binary PNG `mask` payloads (`#FFFFFF` edits, `#000000` preserved) over the Gemini `v1beta` Interactions API (`Api-Revision: 2026-05-20`, `ImageContent.annotations`), while falling back to the legacy `#00ff00` composite on non-NB3 models and Queue Batch submissions.
        - Added a REST `fetch` fallback using the registered router API key with a 300s timeout, pre-abort check, and control-character-sanitized upstream error text; rejected NB3 Studio requests on `/api/images/generate-stream` with HTTP `400`.
    - **NB3 Outpaint Hard Mask & Direct Upscale Toggle (`components/ImageEditor.tsx`, `utils/nb3EditorStudio.ts`, `plugins/utils/nb3Interactions.ts`)**:
        - Upgraded `outpaint` on `gemini-nano-banana-3` to send a clean transformed frame `base_image` plus binary margin `mask` when blank margins exist.
        - Added a Direct Upscale toggle in `outpaint` mode using `generation_config.image_config: { task: 'upscale' }` (`2K` / `4K` / `8K`, image-only input with no text prompt, `aspect_ratio`, or `tools`), gating `8K` on source longest edge >= 2048px and displaying model notices for non-NB3 models.
    - **Layer Studio Mode & In-Image Text Retouch Inspector (`components/EditorLayerStudioPanel.tsx`, `components/ImageEditor.tsx`, `App.tsx`, `types.ts`, `utils/generationMode.ts`, `hooks/useWorkspaceOrchestrator.ts`, `hooks/useWorkspaceEditorActions.ts`, `hooks/usePerformGeneration.ts`, `services/geminiService.ts`)**:
        - Added the 4th editor mode `'layers'` with interactive layer stack, memoized visibility persistence across re-renders, alpha checkerboard toggle, protocol-safe download links (`isSafeLayerDownloadHref`), "Edit Selected Layer in Retouch", and one-click NB3 actions: Registered Layer Decomposition (3–6 aligned PNG layers, `thinking_level: 'high'`), Transparent Cutout (`background: 'transparent'` with two-pass PNG sparse-alpha cleanup preserving multi-row Up/Average/Paeth filters), and single-turn Layered Vector SVG (`task: 'svg_layering'`).
        - Added a collapsible Localized Text Retouch Inspector in `inpaint` mask mode supporting `targetText`, optional `originalText`, font presets/custom font, `#HEX` brand color, and scene style preservation, backed by `sanitizePromptQuotedText` (control-char stripping, whitespace collapsing, 240-char cap, and backslash/quote escaping).
    - **Security Hardening, 9-Language Localization & Automated Tests (`plugins/utils/nb3Interactions.ts`, `utils/translations/*.ts`, `tests/*`)**:
        - Enforced PNG bounds (`16,384` max dimension, `100,000,000` max pixels, `256 MiB` max inflated bytes, `maxOutputLength`), non-positive dimension rejection, 14-image `hard_mask_edit` cap, input/output MIME allowlists, and safe `typeof` task validation without throwing on hostile objects.
        - Added 46 new localized keys across all 9 supported languages (`en`, `zh_TW`, `zh_CN`, `ja`, `ko`, `es`, `fr`, `de`, `ru`) with full parity.
        - Added `tests/nb3EditorStudio.test.ts`, `tests/nb3Interactions.test.ts`, and `tests/ImageEditor.nb3Studio.test.tsx`, verified by `npm.cmd run typecheck` (0 errors), 135 Vitest test files (1,265 tests passing), and `npm.cmd run build` (2.31s).

## v5.12.0 - 2026-12-19

- Release title: Nano Banana Ultra 5.12.0 - Auxiliary Prompt Model Upgrade to `gemini-helium`, Default/Eco `minimal` Prompt Thinking & NB3 Image Search 1K Warning Cleanup
- Release summary:
    - **Primary Auxiliary Model Upgrade to `gemini-helium` (`plugins/utils/promptHelpers.ts`, `plugins/routes/generateRoutes.ts`, `plugins/utils/apiKeyRouter.ts`, `plugins/utils/mediaResolution.ts`, `plugins/utils/geminiApiConfig.ts`)**:
        - Upgraded `PROMPT_TOOL_PRIMARY_MODEL` from `'gemini-4-hydrogen'` to `'gemini-helium'`, powering Smart Rewrite (`/api/prompt/enhance`), Surprise Me (`/api/prompt/random`), Image to Prompt (`/api/prompt/image-to-prompt`), and the Safety Block Keyword Analyzer (`identifyBlockKeywords`), while retaining Quality Mode paid lock (`paid:gemini-helium`) and Eco Mode 3-stage cascading fallback (`free:gemini-helium` -> `free:gemini-3.5-flash-lite` -> `paid:gemini-helium`).
        - Expanded `GEMINI_4_FAMILY_MODEL_PATTERN` in `plugins/utils/geminiApiConfig.ts` to `/^(?:gemini-4(?:-|$)|gemini-helium(?:-|$))/i` so single-turn `gemini-helium` calls keep injecting `cacheControl: { mode: 'OFF' }` (preventing the 1.25x implicit cache write surcharge effective 2027-01-12) while rejecting lookalikes and omitting `httpOptions` on `gemini-3.5-flash-lite` fallbacks.
        - Prepended `'gemini-helium'` to `DEFAULT_FREE_TIER_MODELS` and `EXTRA_SUPPORTED_PER_PART_MODELS` (plus the `mediaResolution.ts` family regex) while retaining `'gemini-4-hydrogen'` for full backward compatibility.
    - **Default & Eco Prompt Thinking Level Upgraded to `minimal` (`types.ts`, `utils/optimizationMode.ts`, `plugins/utils/geminiApiConfig.ts`, `plugins/routes/promptRoutes.ts`, `state/workspaceDomainStore.ts`, `hooks/usePromptTools.ts`, `services/geminiService.ts`, `components/ComposerSettingsPanel.tsx`, `utils/translations/*.ts`)**:
        - Expanded `PromptThinkingLevel` to `'minimal' | 'low' | 'medium' | 'high'` and updated `resolveEffectivePromptThinkingLevel`, `toPromptGeminiThinkingLevel`, and `identifyBlockKeywords` to converge Eco mode and default requests to `'minimal'` / `ThinkingLevel.MINIMAL` while preserving explicit `'low'` API compatibility.
        - Migrated legacy persisted `localStorage` (`nb_prompt_thinking_level`) `'low'` values to `'minimal'` in memory inside `resolveInitialPromptThinkingLevel()` and updated the `ComposerSettingsPanel` 3-segment prompt thinking pill from `['low', 'medium', 'high']` to `['minimal', 'medium', 'high']` with localized `promptThinkingLevelMinimal` / `promptThinkingLevelMinimalTooltip` keys across all 9 supported languages (retaining `promptThinkingLevelLow*` keys).
    - **NB3 Grounding Image Search UI Alignment (`components/ComposerAdvancedSettingsContent.tsx`, `.env.example`, `README.md`, `README.zh-TW.md`)**:
        - Excluded `gemini-nano-banana-3` from the outdated 1K Image Search fallback warning and static 1K cap banner (since Nano Banana 3 supports `1K`/`2K`/`4K`/`8K` with `image_search`), while preserving the runtime notice for `gemini-nano-banana-2.1` and `gemini-3.1-flash-image`.
        - Synchronized `.env.example`, `README.md`, and `README.zh-TW.md` to reflect `gemini-helium`.
    - **Automated Unit, Wire Serialization & Integration Tests (`tests/*`)**:
        - Expanded and aligned 9 test files (`tests/gemini4CacheControl.test.ts`, `tests/optimizationMode.test.ts`, `tests/promptHelpers.test.ts`, `tests/apiKeyRouter.test.ts`, `tests/mediaResolution.test.ts`, `tests/pluginOfficialConversationIntegration.test.ts`, `tests/usePromptTools.test.tsx`, `tests/workspaceDomainStore.test.tsx`, `tests/ComposerSettingsPanel.test.tsx`), verified by `npm.cmd run typecheck` (0 errors), 132 Vitest test files (1,228 tests passing), and `npm.cmd run build` succeeding (2.92s).

## v5.11.1 - 2026-12-12

- Release title: Nano Banana Ultra 5.11.1 - Gemini 4 Single-Turn Implicit Cache Write Opt-Out (`cacheControl: { mode: 'OFF' }`)
- Release summary:
    - **Gemini 4 Cache Write Opt-Out Helper (`plugins/utils/geminiApiConfig.ts`)**:
        - Added `isGemini4FamilyModel` (`/^gemini-4(?:-|$)/i`) and immutable `buildSingleTurnCacheControlHttpOptions` to inject root-level `cacheControl: { mode: 'OFF' }` via `@google/genai` `HttpOptions.extraBody` (`GEMINI_4_CACHE_WRITE_OFF_EXTRA_BODY`) exclusively for Gemini 4 family models, aligning with the 2026-12-11 Gemini API pricing update (effective 2027-01-12) so single-turn stateless requests avoid the 1.25x cache write surcharge while preserving read lookups.
        - Returns `existingHttpOptions` untouched (or `undefined`) for non-Gemini 4 models such as `gemini-3.5-flash-lite` to prevent invalid argument errors during Eco fallback or safety retry.
    - **Single-Turn Auxiliary Endpoint & Safety Analyzer Integration (`plugins/routes/promptRoutes.ts`, `plugins/utils/promptHelpers.ts`)**:
        - Applied `buildSingleTurnCacheControlHttpOptions` across all single-turn `gemini-4-hydrogen` call sites: Smart Rewrite (`/api/prompt/enhance`), Surprise Me (`/api/prompt/random`), Image to Prompt (`/api/prompt/image-to-prompt`), and `identifyBlockKeywords`, while cleanly omitting `httpOptions` on `gemini-3.5-flash-lite` fallbacks.
    - **Automated Unit, Wire Serialization & Route Integration Verification (`tests/gemini4CacheControl.test.ts`, `tests/promptHelpers.test.ts`, `tests/pluginOfficialConversationIntegration.test.ts`)**:
        - Added `tests/gemini4CacheControl.test.ts` verifying model family matching, frozen payload immutability, `HttpOptions` merging, and real `@google/genai/node` `GoogleGenAI` wire JSON serialization (`"cacheControl":{"mode":"OFF"}` present for `gemini-4-hydrogen` and omitted for `gemini-3.5-flash-lite`).
        - Extended `tests/promptHelpers.test.ts` and `tests/pluginOfficialConversationIntegration.test.ts` with fallback/rescue `httpOptions` assertions and `clearPromptToolCongestionCooldowns()` isolation across shuffled test runs (`npm.cmd run typecheck` 0 errors, 132 Vitest test files / 1,224 tests passing, and `npm.cmd run build` succeeding).

## v5.11.0 - 2026-12-09

- Release title: Nano Banana Ultra 5.11.0 - `gemini-nano-banana-3` Flagship Upgrade, Native 2K/8K Pipeline, NB3 Studio Directives, Alpha Checkerboard, Layered Viewer & Sandboxed SVG Support
- Release summary:
    - **Flagship Model Upgrade & Native 2K / 8K Full-Pipeline Support (`types.ts`, `constants.ts`, `utils/modelCapabilities.ts`, `utils/workspacePersistence.ts`, `utils/workspaceSnapshotState.ts`, `utils/viewerComposerSettings.ts`, `utils/canvasWorkspace.ts`, `utils/imageSidecarMetadata.ts`, `plugins/utils/apiHelpers.ts`, `plugins/utils/mediaResolution.ts`, `plugins/routes/generateRoutes.ts`, `plugins/routes/batchRoutes.ts`, `components/SizeSelector.tsx`, `components/WorkspacePickerSheet.tsx`, `hooks/useWorkspaceSettingsSession.ts`, `hooks/useWorkspaceCapabilityConstraints.ts`, `hooks/useWorkspaceEditorActions.ts`, `hooks/useGroundingProvenanceView.ts`)**:
        - Added `'gemini-nano-banana-3'` as the lead default flagship model in `IMAGE_MODELS` and `EMPTY_WORKSPACE_COMPOSER_STATE` (preserving full backward compatibility for `gemini-nano-banana-2.1`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image`, `gemini-3-pro-image`, `gemini-2.5-flash-image`, and legacy `-preview` aliases).
        - Configured `gemini-nano-banana-3` capabilities (`supportedSizes: ['1K', '2K', '4K', '8K']`, `nativeSizes: ['1K', '2K']`, `preferredSize: '2K'`, 14 aspect ratios, up to 10 objects and 4 characters, multimodal video reference, `minimal` / `medium` / `high` thinking levels, `supportsTemperature: false`, Web & Image Search grounding, `supportsNativeAlpha: true`, and `supportsCreativeDirectives: true`).
        - Added Native `2K` badge/hint and `8K` two-step upscale advisory in `SizeSelector.tsx`, along with `resolveFallbackModelSize` across model pickers, settings sessions, capability constraints, viewer apply, and editor entry (`512 -> 2K` on NB3, `8K -> 4K` on 4K-capped models).
        - Enabled end-to-end `8K` (`8192x8192`) resolution support across `canvasWorkspace.ts`, `imageSidecarMetadata.ts`, `useGroundingProvenanceView.ts`, `mediaResolution.ts` (`ULTRA_HIGH` / `HIGH` mapping), and raised `DEFAULT_MAX_JSON_BODY_BYTES` in `plugins/utils/apiHelpers.ts` to `120 MiB` (clearing `chunks.length = 0` immediately on 413 rejection).
    - **NB3 Studio Creative Directives Bar & Smart Rewrite Fidelity (`utils/creativeDirectives.ts`, `components/NanoBananaCreativeDirectivesBar.tsx`, `components/ComposerSettingsPanel.tsx`, `plugins/utils/promptHelpers.ts`)**:
        - Built `NanoBananaCreativeDirectivesBar` for `supportsCreativeDirectives` models with idempotent toggles for 4-channel RGBA transparent background and aligned multi-layer decomposition, plus validated `#HEX` brand color picker/input (`normalizeHexColorCode`) and typography font insertion (`sanitizeTypographyFontName`).
        - Updated `buildPromptEnhancerInstruction` in `plugins/utils/promptHelpers.ts` so Smart Rewrite preserves exact `#HEX` color codes, font family names, transparent background directives, and layer decomposition cues verbatim.
    - **PNG Alpha Detection, Sandboxed SVG Serving, Alpha Checkerboard & Multi-Layer Viewer (`plugins/utils/imageDimensions.ts`, `plugins/utils/imageReferences.ts`, `plugins/imageSavePlugin.ts`, `utils/imageSaveUtils.ts`, `plugins/routes/generateRoutes.ts`, `hooks/usePerformGeneration.ts`, `hooks/useWorkspaceStageViewer.ts`, `hooks/useWorkspaceOrchestrator.ts`, `App.tsx`, `components/GeneratedImage.tsx`, `components/WorkspaceViewerOverlay.tsx`)**:
        - Added PNG `IHDR` / `tRNS` alpha channel detection (`extractPngHasAlpha`, persisted to `actualOutput.hasAlpha`) and attribute-anchored SVG dimension parsing (`extractSvgDimensions`).
        - Added `.svg` (`image/svg+xml`) persistence and serving in `/api/load-image` protected by `Content-Security-Policy: default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox` and `X-Content-Type-Options: nosniff`.
        - Updated `summarizeExtractedResponseParts` to select the primary layer stably across equal-area same-candidate `output-image` layers, updated `persistResultParts` to tag secondary output layers with `-layer`, added alpha checkerboard background toggles in `GeneratedImage.tsx` and `WorkspaceViewerOverlay.tsx`, and added a per-turn `Layer 1..N` switcher strip in `WorkspaceViewerOverlay.tsx`.
    - **Localization, Documentation & Automated Verification (`utils/translations/*.ts`, `README.md`, `README.zh-TW.md`, `tests/*`, `e2e/workspace-restore.spec.ts`)**:
        - Localized all new NB3 model labels, native 2K / 8K advisories, creative directive controls, alpha checkerboard, and layer viewer strings across all 9 supported languages and synchronized `README.md` / `README.zh-TW.md`.
        - Added comprehensive regression tests in `tests/nanoBanana3CapabilitiesAndDirectives.test.tsx` and `tests/useWorkspaceCapabilityConstraints.test.tsx`, and aligned existing unit and Playwright E2E assertions; verified with `npm.cmd run typecheck` (0 errors), `npm.cmd run build`, 131 Vitest test files (1,218 tests passing), and Playwright E2E editor queue batch verification.

## v5.10.0 - 2026-11-13

- Release title: Nano Banana Ultra 5.10.0 - Prompt Tools & Safety Keyword Analyzer Upgrade to `gemini-4-hydrogen`
- Release summary:
    - **Primary Auxiliary Model Upgrade to `gemini-4-hydrogen` (`plugins/utils/promptHelpers.ts`, `plugins/routes/generateRoutes.ts`)**:
        - Upgraded `PROMPT_TOOL_PRIMARY_MODEL` from `'gemini-3.8-flash'` to `'gemini-4-hydrogen'`, powering Smart Rewrite (`/api/prompt/enhance`), Surprise Me (`/api/prompt/random`), Image to Prompt (`/api/prompt/image-to-prompt`), and the Safety Block Keyword Analyzer (`identifyBlockKeywords`).
        - Consolidated `SAFETY_ANALYZER_CLIENT_OPTIONS` and `resolveSafetyAnalyzerClient` in `plugins/routes/generateRoutes.ts` to import `PROMPT_TOOL_PRIMARY_MODEL` from `plugins/utils/promptHelpers.ts`, eliminating hardcoded model string duplication.
        - Preserved explicit `thinkingConfig.thinkingLevel` (`low` default, forced `low` in Eco mode) across all prompt tool routes and safety analysis so requests never unintentionally trigger `gemini-4-hydrogen`'s default `high` thinking level.
        - Maintained the Quality Mode paid primary lock (`paid:gemini-4-hydrogen`) and Eco Mode 3-stage cascading fallback (`free:gemini-4-hydrogen` -> `free:gemini-3.5-flash-lite` -> `paid:gemini-4-hydrogen`) with 60-second anti-congestion cooldown and single-key client deduplication.
    - **Free-Tier Routing, Per-Part MediaResolution & Backward Compatibility (`plugins/utils/apiKeyRouter.ts`, `plugins/utils/mediaResolution.ts`, `.env.example`)**:
        - Added `'gemini-4-hydrogen'` as the lead entry in `DEFAULT_FREE_TIER_MODELS` while retaining `'gemini-3.8-flash'`, `'gemini-3.5-flash-lite'`, and `'gemini-3.1-flash-lite'` for seamless backward compatibility, and updated `.env.example` routing documentation.
        - Explicitly registered `'gemini-4-hydrogen'` in `EXTRA_SUPPORTED_PER_PART_MODELS` inside `plugins/utils/mediaResolution.ts` (preserving `'gemini-3.8-flash'`) so Image-to-Prompt continues mapping to `MEDIA_RESOLUTION_ULTRA_HIGH` in Quality mode and `MEDIA_RESOLUTION_HIGH` in Eco mode.
    - **Automated Test Suite Alignment (`tests/promptHelpers.test.ts`, `tests/apiKeyRouter.test.ts`, `tests/mediaResolution.test.ts`, `tests/pluginOfficialConversationIntegration.test.ts`, `tests/usePromptTools.test.tsx`)**:
        - Added explicit assertions for `PROMPT_TOOL_PRIMARY_MODEL === 'gemini-4-hydrogen'`, Quality/Eco fallback chains, dual-key routing, `forensic-prompt` per-part `MediaResolution` mapping, route integration `executionMeta`, and fallback toast notifications while retaining backward-compatibility coverage for `'gemini-3.8-flash'`.
        - Verified full type safety and test stability across `npm run typecheck` (0 errors), 130 Vitest test files (1,206 unit/integration tests), and 79 Playwright Chromium E2E tests.

## v5.9.0 - 2026-11-11

- Release title: Nano Banana Ultra 5.9.0 - Phase 2 Architectural Evolution: IndexedDB Binary Asset Offloading, Workspace Domain Store & Re-render Isolation
- Release summary:
    - **Phase 2A — IndexedDB Binary Asset Offloading (`types.ts`, `utils/workspaceBlobStore.ts`, `utils/workspacePersistence.ts`, `hooks/useWorkspaceSnapshotPersistence.ts`, `hooks/useWorkspaceBlobHydration.ts`, `tests/workspaceBlobStore.test.ts`, `tests/workspacePersistence.test.ts`)**:
        - Native IndexedDB Storage Engine: Implemented a zero-dependency, transactional IndexedDB blob store (`nbu_workspace_blob_store`) with graceful in-memory fallback, automatically converting data URLs into raw binary `Blob` objects addressed by deterministic SHA-256 content hashes (`blobKey`).
        - Hybrid Storage Strategy: Automatically offloads unsaved inline Base64 `stagedAssets` and large history thumbnails (`>= 32 KiB`) from `localStorage` into IndexedDB during snapshot saves, retaining only lightweight JSON indexes and `blobKey` pointers in `localStorage` to completely eliminate `QuotaExceededError` risks.
        - Asynchronous Background Hydration & GC: Restores binary assets into memory/data URLs transparently via `useWorkspaceBlobHydration` upon app startup and snapshot recovery, automatically cleaning up orphaned blobs (`pruneUnreferencedWorkspaceBlobs`) on save and workspace reset.
        - Self-Contained Export Compatibility: Guaranteed that exported `.json` documents (`exportWorkspaceSnapshotDocument`) and server snapshots (`saveSharedWorkspaceSnapshot`) remain 100% self-contained by re-hydrating binary data URLs and stripping internal `blobKey` attributes before serialization.
    - **Phase 2B — `App.tsx` Domain State Convergence & Re-render Isolation (`state/workspaceDomainStore.ts`, `components/WorkspaceDebugTerminalHost.tsx`, `hooks/useDebugTerminal.ts`, `utils/debugTerminalEvents.ts`, `hooks/useVideoReferenceManager.ts`, `hooks/useStageHistorySynchronizer.ts`, `hooks/useViewerPromptAndMetadataApplyActions.ts`, `hooks/useWorkspaceOrchestrator.ts`, `App.tsx`, `tests/*`)**:
        - Zero-Dependency Domain Store: Converged scattered top-level state variables in `App.tsx` into a centralized, selector-driven external store (`createWorkspaceDomainStore`) leveraging React 19's native `useSyncExternalStore` and `shallowEqual` across 6 decoupled domain slices (`runtime`, `composer`, `surface`, `sessionAndLineage`, `execution`, `historyAndStaged`).
        - Background Telemetry Isolation: Encapsulated terminal telemetry events and logging within `<WorkspaceDebugTerminalHost />`, deferring `localStorage` synchronization when closed and reducing background API telemetry re-renders on the main app to **0**.
        - Cohesive Domain Hooks & Declarative Shell: Extracted specialized orchestration hooks (`useVideoReferenceManager` with AbortController upload race guards, `useStageHistorySynchronizer` with stale turn metadata resolution guards, `useViewerPromptAndMetadataApplyActions`, and `useWorkspaceOrchestrator`), reducing `App.tsx` from 2,631 lines to 706 lines of clean declarative JSX.
    - **Playwright E2E & Full Test Suite Alignment (`e2e/workspace-restore.spec.ts`, `tests/workspaceDomainStore.test.tsx`, `tests/workspaceBlobStore.test.ts`, `tests/phaseBRenderStability.test.tsx`)**:
        - Fresh Workspace Model Spec Alignment: Aligned Playwright E2E tests with the default `gemini-nano-banana-2.1` model, eliminating transient `isEditing` overrides and verifying genuine model selection and batch queue execution.
        - Full Test Suite Verification: 130 Vitest test files (1,205 unit/integration tests) and 79 Playwright E2E browser tests passing cleanly with zero errors.

## v5.8.0 - 2026-11-11

- Release title: Nano Banana Ultra 5.8.0 - Architectural Hardening & Security Overhaul, State Generation Race Guards, Dead Code Elimination, and UI Lifecycle Accessibility
- Release summary:
    - **Security & CSRF Hardening (`vite.config.ts`, `plugins/imageSavePlugin.ts`, `plugins/utils/apiHelpers.ts`, `plugins/routes/workspaceRoutes.ts`, `tests/securityAndApiHelpers.test.ts`)**:
        - Local Network Binding: Defaulted Vite dev and preview servers to `127.0.0.1` (`NBU_DEV_HOST`) to prevent unauthorized local network exposure while allowing environment variable overrides.
        - CSRF & Cross-Origin Protection: Applied `isAllowedLocalOrigin` middleware across all `/api/*` backend routes enforcing `Sec-Fetch-Site` and `Origin` validation to block cross-site and DNS rebinding attacks.
        - Preview Server Route Alignment: Registered image load, save, and sidecar metadata routes in `configurePreviewServer` ensuring identical API behavior between development and production preview modes.
        - Payload Streaming Budget & UNC Path Guard: Enforced streaming byte-budget limits in `readJsonBody` with immediate socket termination upon exceeding max length, and blocked Windows UNC paths (`\\...`) and root directory exports in `/api/export-results`.
    - **State Synchronization & Generation Race Guards (`hooks/useWorkspaceSettingsSession.ts`, `hooks/useComposerState.ts`, `hooks/usePromptTools.ts`, `hooks/useHistorySourceOrchestration.ts`, `hooks/useWorkspaceResetActions.ts`, `hooks/useWorkspaceSnapshotActions.ts`, `tests/*`)**:
        - Invalidation Generation Tokens: Introduced `invalidateDraftSync` to bump generation counters on snapshot restore and composer application, preventing queued microtasks from overwriting restored settings.
        - Prompt Tool Async Cancellation: Integrated `promptToolGenerationRef` and `cancelPendingPromptTools` to safely abort in-flight Smart Rewrite and Image-to-Prompt operations during reset or snapshot restore.
        - History Async Sequence Protection: Added `historyLoadGenerationRef` and `cancelPendingHistoryLoads` to eliminate out-of-order history loading races.
    - **Dead Code Elimination (18 files removed)**:
        - Excised 13 unreferenced legacy production modules: `ModelSelector.tsx`, `RecentHistoryFilmstrip.tsx`, `WorkspaceGalleryCard.tsx`, `WorkspaceHistoryCanvas.tsx`, `WorkspaceInsightsHeaderSummary.tsx`, `WorkspaceInsightsSidebar.tsx`, `WorkspaceSecondaryNav.tsx`, `WorkspaceSourcesCitationsPanel.tsx`, `useRecentHistoryFilmstripProps.ts`, `useWorkspaceInsightsSidebarProps.ts`, `useWorkspaceOverlayAuxiliaryProps.ts`, `geminiGroundingExtraction.ts`, and `geminiResponseExtraction.ts`.
        - Cleaned up 5 obsolete dedicated test files: `RecentHistoryFilmstrip.test.tsx`, `WorkspaceGalleryCard.test.tsx`, `WorkspaceHistoryCanvas.test.tsx`, `WorkspaceInsightsSidebar.test.tsx`, and `WorkspaceSourcesCitationsPanel.test.tsx`.
    - **Lifecycle, Resource Management & UI Accessibility (`components/WorkspaceModalFrame.tsx`, `components/ExportResultsModal.tsx`, `components/ImageEditor.tsx`, `utils/gaussianSplatting.ts`, `utils/translations/*`, `tests/uiLifecycleAndTranslations.test.tsx`)**:
        - ARIA Accessibility & Focus Traps: Bound dialog `aria-labelledby` to stable unique title IDs, and ensured Escape dismissal cleans up transient error states.
        - Canvas Performance & Duplicate Submit Guard: Optimized Retouch brush cursor rendering with offscreen canvas caching and eliminated duplicate text commitments via `committingTextRef`.
        - 3DGS GPU Cleanup: Guaranteed cancellation of pending `requestAnimationFrame` and thorough disposal of GPU geometries, materials, and textures on viewer unmount.
        - 9-Language Translation Completeness: Audited and synchronized all keys and placeholder parity across English, Traditional Chinese, Simplified Chinese, Japanese, Korean, Spanish, French, German, and Russian.

## v5.7.1 - 2026-11-04

- Release title: Nano Banana Ultra 5.7.1 - Prompt Tools Routing Streamlining: Quality Mode Paid Gemini-3.8-Flash Lock (No Downgrade) & Eco Mode 3-Stage Cascading Fallback
- Release summary:
    - **Quality Mode Zero-Downgrade Guarantee (`plugins/utils/promptHelpers.ts`, `tests/promptHelpers.test.ts`)**:
        - Exclusively locks prompt tools in Quality Mode to `paid:gemini-3.8-flash` without in-tier model fallback to `gemini-3.5-flash-lite`, preventing transient spikes from compromising prompt fidelity and delegating retry recovery to frontend exponential backoff.
    - **Eco Mode 3-Stage Cascading Fallback & Dead Code Elimination (`plugins/utils/promptHelpers.ts`, `services/geminiService.ts`, `hooks/usePromptTools.ts`, `utils/translations/*`, `tests/*`)**:
        - Streamlines Eco Mode fallback chain to 3 stages (`free:gemini-3.8-flash` -> `free:gemini-3.5-flash-lite` -> `paid:gemini-3.8-flash`), completely eliminating the redundant 4th stage (`paid:gemini-3.5-flash-lite`).
        - Excises unused `model-and-tier-fallback` reason and `promptToolFallbackPaidLiteNotice` translation keys across all 9 supported languages.

## v5.7.0 - 2026-11-04

- Release title: Nano Banana Ultra 5.7.0 - Quality/Eco Prompt Tools API Routing, Smart 3-Stage Cascading Fallback & Congestion Cooldown, and Live Toast Notification System
- Release summary:
    - **Prompt Tools API Routing & Smart 3-Stage Cascading Fallback Engine (`plugins/utils/promptHelpers.ts`, `plugins/utils/apiKeyRouter.ts`, `plugins/routes/promptRoutes.ts`, `plugins/routes/generateRoutes.ts`, `plugins/utils/mediaResolution.ts`, `.env.example`, `tests/promptHelpers.test.ts`, `tests/apiKeyRouter.test.ts`)**:
        - Optimization Mode-Driven Routing:
            - Quality Mode (`optimizationMode === 'quality'`): Exclusively routes prompt tools (Smart Rewrite, Surprise Me, Image-to-Prompt) and safety analyzers to `GEMINI_PAID_API_KEY` (`gemini-3.8-flash`), strictly locking to `gemini-3.8-flash` without model downgrade to preserve maximum prompt quality.
            - Eco / Throttling Mode (`optimizationMode === 'eco'`): Optimizes cost by routing to `GEMINI_FREE_API_KEY` first via an intelligent 3-stage cascading chain: `free:gemini-3.8-flash` -> `free:gemini-3.5-flash-lite` -> `paid:gemini-3.8-flash`.
        - 60-Second Anti-Congestion Cooldown: In multi-node fallback chains (Eco Mode), automatically marks failing models/tiers as congested (`503 UNAVAILABLE`, `429 RESOURCE_EXHAUSTED`, high-demand spikes) for 60 seconds, skipping congested nodes on subsequent calls within the cooldown window to eliminate repeated 1.5s/3s latency delays.
        - Robust Client Identity Deduplication: Dual-tier deduplication by API key and object reference identity (`Map<GoogleGenAI, Set<PromptToolModel>>`) guaranteeing correct instance handling in both dual-key and single-key deployment environments.
        - Safety Analyzer Client Alignment: Updated `resolveSafetyAnalyzerClient` in `plugins/routes/generateRoutes.ts` to respect explicit `optimizationMode`, selecting Paid Key in Quality Mode and Free Key with fallback in Eco Mode.
        - Model Tier Whitelist Expansion: Expanded `DEFAULT_FREE_TIER_MODELS` in `apiKeyRouter.ts` to include `gemini-3.8-flash` and `gemini-3.5-flash-lite`.
    - **Live Downgrade & Tier-Switch Toast Notification System (`services/geminiService.ts`, `hooks/usePromptTools.ts`, `utils/translations/*`, `tests/usePromptTools.test.tsx`)**:
        - User-Facing Notification & Diagnostic Logs: Triggers non-intrusive Toast notifications (`showNotification(msg, 'info')`) and diagnostic workspace logs (`addLog(msg)`) whenever an automatic model downgrade or tier rescue switch occurs.
        - 9-Language Localization: Added `promptToolFallbackModelNotice` and `promptToolFallbackPaidTierNotice` across English, Traditional Chinese (`zh_TW`), Simplified Chinese (`zh_CN`), Japanese, Korean, Spanish, French, German, and Russian, while refining descriptions for `optimizationModeQualityDesc` and `optimizationModeEcoDesc`.
        - Execution Metadata Propagation: Returns `executionMeta` (`optimizationMode`, `model`, `effectiveTier`, `requestedTier`, `isFallback`, `fallbackReason`) from backend prompt endpoints, consumed by `geminiService.ts` and surfaced via `notifyPromptToolFallback`.

## v5.6.0 - 2026-11-02

- Release title: Nano Banana Ultra 5.6.0 - Dual Free/Paid API Key Smart Routing Architecture, Batch History Commit Race Guard, and Workspace Restore Outpaint Boundary Hardening
- Release summary:
    - **Dual Free / Paid Tier API Key Routing Architecture (`plugins/utils/apiKeyRouter.ts`, `plugins/routes/workspaceRoutes.ts`, `plugins/routes/promptRoutes.ts`, `plugins/routes/generateRoutes.ts`, `plugins/routes/batchRoutes.ts`, `plugins/routes/videoRoutes.ts`, `plugins/imageSavePlugin.ts`, `vite.config.ts`, `.env.example`, `tests/apiKeyRouter.test.ts`)**:
        - Intelligent Tier-Based Routing: Introduced a dedicated API key routing module (`plugins/utils/apiKeyRouter.ts`) with `getApiKeyForTask({ model, task, resolution })` and `resolveApiKeyConfig()` to intelligently select between `GEMINI_FREE_API_KEY` and `GEMINI_PAID_API_KEY`.
        - Free-Tier Model & Utility Routing: Automatically routes free-tier eligible models (`gemini-2.5-flash-image`, `gemini-3.1-flash-lite-image`), text prompt utilities (`gemini-3.8-flash` Smart Rewrite, Surprise Me), and Image-to-Prompt forensic analysis to `GEMINI_FREE_API_KEY`, maximizing free tier quota and minimizing operational API expenses.
        - Paid-Tier Priority Routing: Enforces `GEMINI_PAID_API_KEY` for paid-only models (`gemini-3-pro-image`, `gemini-3.1-flash-image`), 4K high-resolution outputs, and large reference video streaming uploads to the Gemini Files API (`/api/videos/upload`).
        - Graceful Fallback & Full Backward Compatibility: Transparently falls back to the legacy single `GEMINI_API_KEY` whenever split keys are omitted, with complete frontend environment isolation ensuring secret keys are never leaked to client bundles.
        - Unit Testing & Verification: Added comprehensive routing verification in `tests/apiKeyRouter.test.ts` covering task resolution, missing key fallbacks, and video upload prioritization.
    - **Batch History Commit Race Guard & State Isolation (`hooks/usePerformGeneration.ts`, `tests/usePerformGeneration.test.tsx`)**:
        - Live Slot vs. History Settlement Decoupling: Separated live slot progressive canvas updates (`handleLiveSlotResultCallback`) from terminal history persistence settlement (`handleResultCallback`).
        - Batch State Protection: Strictly enforces `isBatchActiveRef.current` checks within generation result callbacks, guaranteeing that multi-image batch runs never prematurely commit partial or stale turns to workspace history before all batch items complete.
        - Mutation Testing Guardrail: Added rigorous regression tests in `tests/usePerformGeneration.test.tsx` verifying batch active branch isolation against premature history entries.
    - **Workspace Restore Outpaint Boundary & Mask E2E Hardening (`e2e/workspace-restore.spec.ts`)**:
        - Strict Button Matching & Multi-Language Resilience: Replaced ambiguous fuzzy text locators with exact button matching (`exact: true`) across language-agnostic test assertions.
        - Model Specification Alignment: Aligned the default editor test model to `gemini-nano-banana-2.1` to match production defaults.
        - Directional Outpaint Mask Refinement: Enhanced inpainting/outpainting prompt contracts (`lime green mask`) and integrated canvas pixel probing (`probeEditorFrameMaskPixels`) to assert precise directional expansion and boundary geometry.

## v5.5.1 - 2026-10-30

- Release title: Nano Banana Ultra 5.5.1 - Nano Banana 2 Lite Video Reference Spec Alignment & Frontend Capability Advisory
- Release summary:
    - **Nano Banana 2 Lite Frontend Capability Advisory UI (`components/VideoReferenceUploader.tsx`, `components/PromptReferenceChips.tsx`, `components/WorkspaceSideToolPanel.tsx`, `components/WorkspacePickerSheet.tsx`, `components/ComposerSettingsPanel.tsx`, `hooks/useComposerSettingsPanelProps.ts`, `App.tsx`, `tests/*`)**:
        - Contextual uploader & card advisory banner: In alignment with official upstream Google Gemini API specifications (`Video-to-image generation` on `gemini-3.1-flash-lite-image`), integrated a non-intrusive amber advisory notice (`video-reference-lite-advisory`, `role="note"` with flat SVG `InfoIcon`) across both unattached uploader dropzones and attached reference cards, providing clear guidance on the model's 65,536 input token limit, lighter multi-reference adherence, and recommendation for short clips or Eco-mode drafting before switching to `Nano Banana 2` or `2.1` for higher fidelity.
        - Main composer reference chip badge: Automatically surfaces a compact `[Lite 輕量支援（限短片／65K）]` pill (`composer-video-lite-advisory`, `role="note"`) beside `[Video_1]` in the prompt composer when `Nano Banana 2 Lite` is active with an attached video, complete with full tooltip on hover and automatic dismissal when switching to standard models.
        - 9-language localization: Added `videoRefLiteAdvisory` and `videoRefLiteChipBadge` keys across English, Traditional Chinese (`zh_TW`), Simplified Chinese (`zh_CN`), Japanese, Korean, German, Spanish, French, and Russian.
        - Comprehensive unit & integration testing: Added automated test suites in `tests/VideoReferenceUploader.test.tsx` verifying conditional rendering across all model states, prop forwarding through `WorkspaceSideToolPanel` and `WorkspacePickerSheet`, and render stability in `phaseBRenderStability.test.tsx` with all 130 test files / 1,140 tests passing.
    - **Official Spec Alignment & Documentation Parity (`README.md`, `README.zh-TW.md`)**:
        - Aligned dual-language documentation to reflect verified upstream Google Gemini API specifications across all 5 models, highlighting Nano Banana 2 Lite's 83% lower video token input costs and rapid prototyping advantages.

## v5.5.0 - 2026-10-29

- Release title: Nano Banana Ultra 5.5.0 - Reference Video Integration (Gemini Files API & YouTube) for Nano Banana 2.1 / 2 / 2 Lite, Default Thought Process Image Export, and Generation Lock Resilience
- Release summary:
    - **End-to-End Reference Video Workflow for Nano Banana 2.1 / 2 / 2 Lite (`components/VideoReferenceUploader.tsx`, `components/PromptReferenceChips.tsx`, `plugins/routes/videoRoutes.ts`, `plugins/utils/imageReferences.ts`, `services/geminiService.ts`, `hooks/*`, `App.tsx`, `tests/*`)**:
        - Streaming video upload route (`POST /api/videos/upload`): Streams binary video payload to unique temporary files under the OS temporary directory with a strict 200 MB quota ceiling (`MAX_VIDEO_UPLOAD_BYTES`), sanitizes filenames against path traversal and control characters, intercepts premature client disconnects (`req.on('aborted')` / incomplete close) to prevent uploading truncated files, uploads to Gemini Files API via `@google/genai` Node SDK (`ai.files.upload`), and polls state progression (`PROCESSING` -> `ACTIVE`, up to 45 attempts = 90s) with classified error handling and guaranteed `finally` temp-file cleanup.
        - Public YouTube URL reference parsing: Canonicalizes YouTube video links (`youtube.com/watch?v=`, `youtu.be/`, `/shorts/`, `/live/`, `m.youtube.com`), strips tracking query parameters (`&si=`, `&list=`, `&pp=`), extracts strict 11-character video IDs (`^[A-Za-z0-9_-]{11}$`), and generates clean thumbnail preview cards with offline SVG fallback.
        - Dual entry point UI integration: Embedded into both `WorkspaceSideToolPanel` (under active references when model capability `supportsVideo: true`) and `WorkspacePickerSheet` modal. Provides tab switching between local file dropzone and YouTube input, real-time upload progress spinner with cancellation control, and bound reference summary card.
        - Nano Banana 2 Lite capability advisory callout: In full alignment with official Google Gemini API specifications (`gemini-3.1-flash-lite-image` native video support with 65,536 input token limit and 83% lower video token pricing), added dedicated in-app advisory callouts across the video uploader/card surfaces and the prompt composer reference chips, providing clear guidance on lightweight clip recommendations and Eco-mode pairing across all 9 supported languages.
        - Composer prompt tag binding & orphan tracking: Automatically injects `[Video_1]` part text into multi-modal generation payloads (`buildGenerateParts` and `buildGenerateFileParts`), surfaces quick-insert `[Video_1]` pill in `PromptReferenceChips`, and tracks referenced badge chips and orphan tags in `PromptReferencedBadges`.
        - Controlled background upload across unmount: Decouples upload lifecycle from temporary popover mounting so closing the references sheet or clicking outside does not abort active background uploads.
        - Residual videoInput stripping on unsupported models: Route handlers (`generateRoutes.ts` and `batchRoutes.ts`) gracefully strip residual `videoInput` and `videoMimeType` when switching to `supportsVideo: false` models (e.g. `gemini-3-pro-image`), preventing API `400 INVALID_ARGUMENT` errors.
        - 9-language localization: Added 21 comprehensive localization keys across English, Traditional Chinese (`zh_TW`), Simplified Chinese (`zh_CN`), Japanese, Korean, German, Spanish, French, and Russian (including `videoRefLiteAdvisory` and `videoRefLiteChipBadge`).
    - **Default Include Thought Process Images in Result Export (`components/ExportResultsModal.tsx`, `tests/ExportResultsModal.test.tsx`)**:
        - Default checkbox state: Initialized `includeThoughtImages` to `true` by default so users automatically export intermediate reasoning and thought process images alongside final creative outputs without manual opt-in.
        - Automated testing contract: Updated unit tests to verify default selection of 3 images (2 outputs + 1 thought image) and exclusion upon manual uncheck.
    - **Action Lock vs. Generation Lock Separation & Submission Safety (`components/ComposerSettingsPanel.tsx`, `App.tsx`)**:
        - Distinct lock states: Separated `isActionLocked` (`isGenerating || isUploadingVideo`) from `isForegroundGenerationLocked` (`isGenerating && !isCancelFinalizing`), ensuring generate buttons, batch queuing, and Enter-to-submit are disabled during background video upload without falsely activating the red cancel generation button or premature stage loading animation.

## v5.4.0 - 2026-10-29

- Release title: Nano Banana Ultra 5.4.0 - Quality/Eco Optimization Modes, Global Flat Icon System, High-Contrast Read Metadata, Seamless Viewport Ambient Lighting, .gitignore Purification, and E2E Workspace Snapshot Isolation
- Release summary:
    - **Repository Hygiene & Single-Worker Playwright E2E Isolation (`.gitignore`, `README*`, `playwright.config.ts`, `e2e/*`, `tests/*`)**:
        - `.gitignore` purification: Pruned 15 obsolete and non-applicable ignore rules (legacy build/export artifacts, outdated log conventions, VS templates, retired zip packaging remnants, and unused local-scratch test paths), reducing root `.gitignore` from 49 to 32 clean, active rules with 100% protection for local secrets (`.env*`, `!.env.example`) and active output directories.
        - Synchronized repository scope documentation: Aligned `Repository Scope` across `README.md` and `README.zh-TW.md` to reflect the updated repository boundaries without stale path references.
        - Single-worker Playwright serialization: Configured `workers: 1` in `playwright.config.ts` to serialize multi-spec Playwright runs against the single local dev server (`127.0.0.1:22301`), eliminating cross-file worker race conditions on the shared `output-test/workspace_snapshot.json` file.
        - Shared workspace snapshot & storage isolation helper: Introduced `e2e/utils/playwrightWorkspaceIsolation.ts` with `resetPlaywrightOutputSnapshots()` (including Windows `EBUSY`/`EPERM` retry backoff) and `installCleanBrowserStorageInitScript()` across smoke and diagnostics E2E suites.
        - History card locator double-counting resolution: Hardened smoke test selectors to `[role="button"][data-testid^="history-card-"]`, explicitly filtering out child `-deferred-media` and `-missing-media` placeholder elements to prevent false assertion counts during lazy image hydration.
    - **Quality / Eco Optimization Mode System (`components/OptimizationModeToggle.tsx`, `utils/optimizationMode.ts`, `hooks/*`, `plugins/*`, `tests/*`)**:
        - Sliding pill mode toggle: Integrated beside the theme button in the top header with a smooth 50%/50% equal-width sliding thumb (`inline-grid grid-cols-[1fr_1fr]`), featuring warm flame and eco leaf icons.
        - Comprehensive 9-language floating explanation dialog: Accessible via a circular `(i)` trigger button with smart anchored placement and backdrop blur portal, detailing the precise settings, token behavior, and use cases across all supported locales (`zh_TW`, `en`, `zh_CN`, `ja`, `ko`, `es`, `fr`, `de`, `ru`).
        - Token efficiency & output resolution protection: Eco mode reduces reference media resolutions to `MEDIA_RESOLUTION_LOW` (70 tokens) and truncates older conversation history to the latest 2 turns (`ECO_MAX_CONVERSATION_TURNS`) while strictly preserving the user's chosen output resolution (1K/2K/4K).
        - Thinking depth convergence: Automatically converges thinking level to minimal/disabled in Eco mode across text rewrite, image-to-prompt analysis, and image generation routes.
        - Robust state persistence: Remembers optimization mode preference across sessions via `localStorage` (`OPTIMIZATION_MODE_STORAGE_KEY`).
    - **Global Flat SVG Icon Unification & Strict Emoji Policy (`components/*`, `scripts/*`, `tests/emojiPolicy.test.ts`)**:
        - Emoji retirement: Replaced all legacy emoji iconography across the interface (`⚡ Low`, `🧠 Med`, `🔬 High`, `🔍 Read Metadata`, `🔒 Settings Locked`, `✨ Generate`, `Image Metadata Viewer` header chips) with dedicated, crisp monochrome/accented Flat SVG icons.
        - Strict emoji whitelist guardrail: Automated regression test suite (`tests/emojiPolicy.test.ts`) and static AST scanner enforce that only the brand banana logo (`🍌`) is permitted across the entire application surface.
    - **Read Metadata Visual Prominence & Semantic Color Contrasting (`components/ComposerSettingsPanel.tsx`, `tests/*`)**:
        - Cool-vs-warm visual hierarchy: Upgraded the Read Metadata (`讀取參數`) button from a neutral gray card surface to a prominent cool Sky Blue (`sky-*`) surface with high-contrast colored borders and cyan ambient glow, visually distinguishing "Read / Inspect" from warm amber "Generate / Mutate" controls.
        - Responsive label protection: Guaranteed `shrink-0` geometry and keyboard `focus-visible` accessibility across Light and Dark themes.
    - **Seamless Viewport Ambient Lighting (`App.tsx`, `tests/AppAmbientBackdrop.test.tsx`)**:
        - Elimination of 320px horizontal seam: Removed the fixed `h-[320px]` container that previously clipped wide-aspect radial gradients at the bottom of the top header.
        - Full-bleed 4-stop eased radial gradients: Re-engineered ambient lighting to full-bleed `inset-0` with viewport-proportional elliptical gradients (`ellipse 38vw 560px`, `ellipse 34vw 480px`, `ellipse 48vw 420px`) anchored at fixed top pixel coordinates, guaranteeing seamless, banding-free lighting across all displays up to 4K ultrawide.

## v5.3.0 - 2026-10-29

- Release title: Nano Banana Ultra 5.3.0 - Role-Aware Per-Part MediaResolution, Multi-Turn Lossless Token Optimization, and Token Usage Telemetry
- Release summary:
    - **Role-Aware Per-Part MediaResolution Architecture (`plugins/utils/mediaResolution.ts`, `plugins/utils/imageReferences.ts`, `plugins/routes/promptRoutes.ts`, `types.ts`, `utils/modelCapabilities.ts`, `tests/*`)**:
        - Automatic per-part resolution mapping: Characters (`[Char_N]`) and forensic Image-to-Prompt analysis are elevated to `MEDIA_RESOLUTION_ULTRA_HIGH` (2,240 tokens/image) ensuring zero micro-detail loss on 4K character face, eye, hair, and clothing references.
        - 4K edit & source base resolution: Auto-maps to `MEDIA_RESOLUTION_ULTRA_HIGH` for 4K outputs, and `MEDIA_RESOLUTION_HIGH` (1,120 tokens) for 1K/2K outputs.
        - Object & Style optimization: Object references (`[Obj_N]`) maintain `MEDIA_RESOLUTION_HIGH` (1,120 tokens); style references (`[Style_N]`) are mapped to `MEDIA_RESOLUTION_MEDIUM` (560 tokens, 50% token savings with zero aesthetic/stylistic degradation).
        - Video input control: Fixed at `MEDIA_RESOLUTION_LOW` (70 tokens/frame) to prevent frame context explosion.
        - Model compatibility gate: Gemini 3/4 image models natively enable per-part resolution, while legacy `gemini-2.5-flash-image` cleanly omits the parameter to prevent API argument errors.
    - **Multi-Turn Conversation Deduplication & Tiered Decay (`plugins/utils/conversationHistory.ts`, `plugins/routes/generateRoutes.ts`, `tests/*`)**:
        - Adjacent-turn redundant source image deduplication: Automatically omits re-uploading identical source images matching the previous turn's model output, saving 1,120–2,240 tokens per turn.
        - Follow-up edit input deduplication: In official conversation mode, turn 2+ edit inputs matching preceding model output without explicit `[Edit_1]` citations are automatically omitted from request parts.
        - Tiered history resolution decay: Latest conversation anchor turn maintains `MEDIA_RESOLUTION_HIGH`, while older turns decay to `MEDIA_RESOLUTION_MEDIUM` (560 tokens).
        - Thought text replay omission: Retains official `thoughtSignature` cryptographic state carrier while suppressing redundant `thought: true` human-readable reasoning clause replays.
        - Broken-chain gap & empty prompt guards: Resets deduplication benchmarks across missing-file skipped turns and provides safe fallback prompt text (`'Continue editing.'`) for empty deduplicated turns.
    - **Token Usage Telemetry Observability (`plugins/utils/mediaResolution.ts`, `plugins/routes/generateRoutes.ts`, `plugins/utils/batchHelpers.ts`, `plugins/routes/promptRoutes.ts`, `types.ts`)**:
        - Full telemetry pipeline: Normalizes and propagates `usageMetadata` (`promptTokenCount`, `candidatesTokenCount`, `thoughtsTokenCount`, `totalTokenCount`, `cachedContentTokenCount`) across unary/stream generation routes, prompt tools, and batch job import payloads.
        - Structured payload integration: Surfaces token usage metrics into response `metadata.tokenUsage`, `sessionHints`, and backend API logs.
    - **4K Client Micro-Detail Preservation (`hooks/usePromptTools.ts`, `utils/imageSaveUtils.ts`, `tests/*`)**:
        - Image-to-Prompt resolution upgrade: Raised `IMAGE_TO_PROMPT_MAX_DIMENSION` from `2048` to `3072` to feed maximum high-frequency detail into `ULTRA_HIGH` prompt generation.
        - Preserved 4K canvas limit: Retained `EDITOR_IMAGE_MAX_DIMENSION = 4096` in `imageSaveUtils.ts` without downscaling destruction.

## v5.2.0 - 2026-10-29

- Release title: Nano Banana Ultra 5.2.0 - Export Results Auto-Close & Filename Local Timestamp Alignment, Output Directory Selective Clear, and Workspace Metadata Viewer Compatibility
- Release summary:
    - **Export Results Auto-Close & Filename Local Timestamp Alignment (`components/ExportResultsModal.tsx`, `utils/savedImageFilename.ts`, `utils/imageSaveUtils.ts`, `utils/workspacePersistence.ts`, `tests/*`)**:
        - Automatic modal close: Upon successful export with zero errors, `ExportResultsModal` displays the completion toast notification and automatically calls `onClose()` to dismiss the dialog.
        - Machine local time timestamps: Replaced legacy UTC timestamps (`toISOString()`) with local machine time (`YYYYMMDD-HHmmss`) across workspace output filenames, export filenames, and workspace snapshot export filenames.
        - Workspace & Extractor filename alignment: Replaced legacy prompt-slug filename generation (`${baseId}_${cleanPrompt}`) with unified workspace filename stems (`buildSavedImageFilenameStem` / `buildResultPartFilenameStem` or stem of existing `savedFilename`), guaranteeing consistent `${normalizedModelId}_${localTimestamp}_${slotNumber}-${shortId}_${workflowSlug}` naming and `-part-XX` numbering across variants and thought images.
    - **Image Metadata Viewer Workspace Compatibility & Standalone JSON Support (`plugins/imageSavePlugin.ts`, `hooks/usePerformGeneration.ts`, `components/MetadataViewerDrawer.tsx`, `utils/imageEmbeddedMetadataReader.ts`, `scripts/metadata-viewer/*`, `tests/*`)**:
        - Native embedded metadata on workspace save: Server `/api/save-image` now writes embedded PNG `iTXt` / JPEG `COM` metadata directly into newly generated image buffers, while `usePerformGeneration` injects complete `baseSidecarMetadata` into result parts and thought images.
        - Workspace output directory integration: In-app `MetadataViewerDrawer` automatically queries `/api/load-image-metadata` when images without embedded metadata are dropped, and supports dropping standalone `.json` sidecar files (with dynamic preview link to `/api/load-image`).
        - Thought/variant parent sidecar inheritance: Result parts (`-part-XX`) missing prompt or model automatically inherit and merge metadata from parent base stem (`<baseStem>.json`) across backend API, in-app drawer, and offline visual tools (`viewer.html`, `reader.cjs`, `launch_viewer.ps1`).
        - Preview re-mount safety: Added `key={currentItem.url}` to preview image elements to prevent hidden preview states from persisting across filmstrip item switches.
    - **Clear Workspace Output Directory Cleanup & Export Reminder (`plugins/routes/workspaceRoutes.ts`, `services/geminiService.ts`, `hooks/useWorkspaceResetActions.ts`, `components/WorkspaceDetailOverlays.tsx`, `App.tsx`, `utils/translations/*`, `tests/*`)**:
        - Export Results safety reminder: The Clear Workspace confirmation modal features a prominent warning banner reminding users to back up their creations via "Export Results" prior to resetting.
        - Selective `./output` directory clearing: Added an optional checkbox allowing users to permanently clear image files and sidecar JSONs in the output folder alongside the workspace reset, backed by a secure backend endpoint (`POST /api/clear-output`).
        - Queued batch job protection: Path traversal guards, file extension whitelisting, and strict protection for `queued_batch_space.json` ensure scheduled batch queues remain untouched during output resets.
        - Multilingual alignment: 100% key parity across all 9 localized language dictionaries (`zh_TW`, `en`, `zh_CN`, `ja`, `ko`, `de`, `es`, `fr`, `ru`).

## v5.1.0 - 2026-10-28

- Release title: Nano Banana Ultra 5.1.0 - Dual-Mode Image Metadata Viewer Integration, Workspace Extractor Retirement, and Composer Round Count Layout Refactor
- Release summary:
    - **Dual-Mode Image Metadata Viewer Integration & Workspace Extractor Retirement (`utils/*`, `components/*`, `scripts/*`, `package.json`)**:
        - Formally integrated `App-Nano_Banana_Workspace_Extractor` into `App-Nano_Banana_Ultra` and retired the standalone extractor project.
        - **Serverless Standalone Mode**: Pure offline HTML viewer (`scripts/metadata-viewer/viewer.html`) operable via direct `file:///` without starting local Node.js or Vite servers. Features responsive image display, filmstrip preview, metadata grid, and one-click prompt copying. Added root-level `run_read_metadata.bat` and PowerShell launcher (`scripts/metadata-viewer/launch_viewer.ps1`) for drag-and-drop batch viewing, plus a zero-dependency CLI inspector (`scripts/metadata-viewer/reader.cjs` / `npm run read:metadata <image>`).
        - **Sidecar `<stem>.json` Auto-Fallback**: Automatically discovers and merges `<stem>.json` sidecars in the same directory or `./output`, guaranteeing complete metadata extraction even when image chunks are stripped or missing.
        - **In-App Slide-out Drawer**: Positioned a dedicated `🔍 讀取參數` button (`composer-open-metadata-viewer`) in the prompt block beside Advanced Settings in `components/ComposerSettingsPanel.tsx`. Opens a slide-out drawer (`components/MetadataViewerDrawer.tsx`) supporting multi-image and JSON sidecar drops, filmstrip navigation, copy prompt, and 3 1-click workspace actions: "Apply Prompt" (`套用提示詞`), "Apply Settings" (`套用設定`), and "Apply Both" (`✨ 同時套用`, auto-closing the drawer).
        - **Settings Lock Protection & Security Hardening**: Preserves `settingsLocked` integrity by blocking settings changes and issuing read-only notices. Hardened offline viewer with DOM-safe APIs (`textContent`, `createElement`) and strict `https?://` URL protocol checks to eliminate DOM XSS risks.
    - **Composer Round Count Layout Refactoring (`components/ComposerSettingsPanel.tsx`, `tests/*`)**:
        - Completely excised the isolated bottom strip (`composer-round-backup-strip`) that previously left ~80% blank whitespace beneath the prompt textarea.
        - Relocated the round count control (`composer-round-count-control`) directly into `composer-queue-actions` beside the generate button, providing a unified, compact, and streamlined action bar.
        - Maintained full round count functionality (popover grid selection, numeric steppers, and independent adjustment when settings are locked) with 100% test pass rate across `ComposerSettingsPanel.roundCount.test.tsx`.

## v5.0.1 - 2026-10-28

- Release title: Nano Banana Ultra 5.0.1 - Deep Forensic Architecture Purification, Dual-Engine Provider & Virtual Image Layer Elimination, Frontend Key Isolation
- Release summary:
    - **Dual-Engine Provider Abstraction & Duplicate Utility Elimination (`services/*`, `utils/*`, `tests/*`)**:
        - Completely excised the dual-engine Provider abstraction layer (`services/providers/types.ts`, `services/providers/localBackendProvider.ts`, `tests/localBackendProvider.test.ts`), inlining result export and directory browsing endpoints directly into `services/geminiService.ts` via standard internal API fetching.
        - Purged client-side duplicate Gemini helper modules (`utils/geminiPromptHelpers.ts`, `utils/geminiApiConfig.ts`, `utils/geminiRequestConfig.ts`, `tests/geminiRequestConfig.test.ts`), unifying request configuration and capability testing exclusively onto backend implementations (`tests/officialSpecAlignment.test.ts`).
        - Removed legacy test service override hooks (`__NBU_LITE_TEST_SERVICE_OVERRIDES__`).
    - **Browser IndexedDB Virtual Image Store & Path Resolver Purge (`utils/*`, `components/*`, `hooks/*`)**:
        - Completely deleted `utils/browserImageStore.ts` (IndexedDB `nbu-lite-browser-images`, virtual path `/lite/session-images/`) and `hooks/useResolvedImageSource.ts`.
        - Removed startup async image preloading in `index.tsx`, eliminating memory/cache overhead and allowing instant application mounting.
        - Restored pure local file resolution in `utils/imageSaveUtils.ts`, repairing a legacy routing bug where filenames starting with `nbu_` were redirected to virtual browser URLs rather than `/api/load-image`.
        - Removed IndexedDB store fallbacks from `saveImageToLocal`, `loadImageMetadata`, `loadFullImage`, and `utils/browserDownload.ts`.
        - Re-engineered `components/LazyHistoryImage.tsx` into a lightweight, pure DOM IntersectionObserver lazy loading component.
        - Removed virtual image resolution hooks from `GeneratedImage`, `WorkspaceProgressDetailPanel`, `WorkspaceViewerOverlay`, `ImageEditor`, and `useWorkspaceEditorActions`.
    - **Dual-Engine Prop Drilling Cleanup & Strict Client Security (`App.tsx`, `components/*`, `vite.config.ts`, `global.d.ts`)**:
        - Removed `supportsQueuedBatch` prop drilling chains across `App.tsx`, `ComposerSettingsPanel`, `WorkspaceSupportRail`, and `ImageEditor`, ensuring batch queue features remain unconditionally active in local API mode.
        - Enhanced frontend security by removing `define` in `vite.config.ts`, ensuring server `GEMINI_API_KEY` is strictly isolated within Node.js middleware and never bundled into client scripts.
        - Removed obsolete `AiStudioHost` and `window.aistudio` typings from `global.d.ts` and legacy Direct mode configuration from `e2e/workspace-generation.smoke.spec.ts`.
        - Purged 11 residual Direct mode and AI Studio tier translation keys across all 9 localized translation files.
        - Net deletion of 3,100+ lines of residual code with 100% test pass rate across 120 test suites (1,015 unit tests) and sub-2.1s production builds.

## v5.0.0 - 2026-10-28

- Release title: Nano Banana Ultra 5.0.0 - Unified Local Engine Architecture, AI Studio Dual-Engine Retirement (Policy Alignment), Extractor-Compatible Result Export with Embedded Metadata
- Release summary:
    - **Unified Local Architecture & Dual-Engine Retirement Aligning with AI Studio Policy Adjustments (`services/*`, `utils/*`, `components/*`)**:
        - Formally retired the dual-engine architecture and AI Studio preview browser direct execution engine in alignment with Google AI Studio's official policy adjustments (preview mode discontinued browser-level consumer subscription quota injection, strictly requiring standard project API keys, rendering client-side direct calls obsolete).
        - Cleanly deleted 17 obsolete direct-provider files, packaging batch scripts (`pack_ai_studio.bat`, `scripts/pack_ai_studio.ps1`), credentials bridge, rate-limit cooldown overlays, and compute pool status monitors (-6,650+ lines).
        - Consolidated application execution flow exclusively onto `localBackendProvider`, eliminating redundant execution mode selectors, IndexedDB dual-save branches, and delayed auth polling.
    - **Zero-Residue Auto-Backup & Storage Alert Cleanup (`utils/translations/*`, `hooks/*`, `App.tsx`)**:
        - Completely removed legacy auto-backup triggers, periodic storage threshold checks (300MB), and warning modals.
        - Purged 19 obsolete translation keys across all 9 localized languages (`en`, `zh_TW`, `zh_CN`, `ja`, `ko`, `es`, `fr`, `de`, `ru`) with zero orphaned keys or translation test regressions.
    - **Extractor-Compatible Result Export with Embedded Metadata (`components/ExportResultsModal.tsx`, `plugins/routes/workspaceRoutes.ts`, `plugins/utils/imageMetadataEmbedder.ts`)**:
        - Introduced a dedicated "Export All Generated Results" (`匯出成品`) feature fully compatible with `App-Nano_Banana_Workspace_Extractor` and standard WebUI / ComfyUI workflows.
        - Zero-dependency lossless metadata injection: embeds uncompressed PNG `iTXt` (`parameters` and `nano_banana_meta` chunks with CRC32) and JPEG `COM` (`0xFF 0xFE` comments with multi-byte safe UTF-8 truncation).
        - Guaranteed idempotency via automatic pre-stripping of existing metadata blocks on re-export.
        - Intelligent primary output deduplication: prevents primary generation results from being duplicated as extra variants from `turn.resultParts`.
        - Safe folder resolution: supports custom relative/absolute paths with quote stripping, Windows illegal character validation (`400 Bad Request`), `./output` collision prevention, Windows native folder browser dialog, and automatic sidecar `.json` metadata merging.
    - **Automated Test Suite Expansion & Clean Regression Pass (`tests/*`)**:
        - Added dedicated test suites for result export UI deduplication (`ExportResultsModal.test.tsx`), backend export route handling (`exportResultsRoute.test.ts`), and PNG/JPEG metadata embedding/idempotency (`imageMetadataEmbedder.test.ts`).
        - Full regression verification: 124 test files (1,039 tests) passing cleanly with zero errors. Production build succeeds in 1.85s with significantly reduced bundle sizes.

## v4.14.0 - 2026-10-28

- Release title: Nano Banana Ultra 4.14.0 - Dual-Engine Persistence Isolation, 404 Shared Endpoint Guardrails, Safety Block Short-Circuiting & Server-Directed Rate-Limit Recovery
- Release summary:
    - **Dual-Engine Workspace Persistence Isolation (`hooks/usePerformGeneration.ts`, `utils/workspacePersistence.ts`, `utils/queuedBatchSpacePersistence.ts`, `App.tsx`)**:
        - Isolated workspace persistence semantics between Local API mode and Direct browser mode. In Local API mode, images and generation assets are directly saved to the local file system; auto-export backup triggers (`checkAndTriggerAutoBackup`) and generation success/growth LocalStorage counters are now bypassed, preventing redundant `.json` export backups and unneeded storage churn.
        - Restricted browser IndexedDB workspace snapshots strictly to Direct browser mode, avoiding redundant local writes when running against the local file-backed provider.
        - Implemented client-side short-circuiting for shared workspace (`/api/workspace/snapshot`) and batch-space (`/api/batch-space/snapshot`) snapshot sync in Direct browser mode, preventing unnecessary HTTP requests when running serverless preview apps.
        - Added an HTTP 404/405/501 circuit breaker to `workspacePersistence.ts`: once a shared workspace endpoint returns Not Found or Not Implemented, all subsequent snapshot requests are short-circuited to prevent continuous log clutter and failing network requests.
    - **Server-Directed 429 Rate-Limit Cooldown & Delay Latch Removal (`services/providers/browserDirectProvider.ts`)**:
        - Fixed rate limit recovery pacing by strictly prioritizing server-directed cooldown delays (`RetryInfo`, e.g., 14s or 28s) over artificially inflated exponential backoff delays (which previously locked the provider into 80-second delays).
        - Actively purges `modelRateLimitBackoffs` upon completion of the rate-limit countdown, ensuring fresh subsequent generation requests do not inherit expired delay penalties.
        - Excluded transient authentication, rate-limit (429), and server congestion (503) retry cycles from updating `setModelLastRequestCompletedAt`, eliminating stacked pacing delays between retries.
    - **Safety Filter Block Short-Circuiting & Blind Retry Elimination (`utils/aiStudioPlan.ts`)**:
        - Categorized safety filter block responses (`safety-blocked` / `policy-blocked`) directly as `abort_no_retry`, stopping fruitless exponential backoff retries when content is flagged by upstream model safety policies.
    - **Compute Pool Stale Status Auto-Decay Reset (`utils/aiStudioPlan.ts`)**:
        - Added a 6-hour (`COMPUTE_POOL_STALE_RESET_MS = 6 * 60 * 60 * 1000`) decay check on persistent compute pool state in browser `localStorage`. Stale exhausted or heavily throttled compute pool counters are automatically reset upon reopening the app after the decay window.
    - **Automated Test Suite Expansion & Clean Regression Pass (`tests/*`)**:
        - Added comprehensive unit and integration tests across `tests/usePerformGeneration.test.tsx`, `tests/workspacePersistence.test.ts`, `tests/queuedBatchSpacePersistence.test.ts`, and `tests/browserDirectProvider.test.ts`. All 127 test files (1,101 tests) passing cleanly with zero errors.

## v4.13.0 - 2026-10-22

- Release title: Nano Banana Ultra 4.13.0 - Deprecation & Complete Retirement of Obsolete Safety Settings, Alignment with Gemini 2.5+ Inherent Safety Architecture
- Release summary:
    - **Deprecation & Complete Retirement of Obsolete Safety Settings (`components/*`, `services/*`, `utils/*`)**:
        - Formally aligned with Google Gemini API official documentation and live API empirical verification confirming that safety filters default to Off in Gemini 2.5 and later models due to model inherent safety (RLHF and post-training alignment).
        - Completely removed legacy `safetySettings` state, configuration selectors, modal settings, type definitions, and API payload mapping across 38 files.
        - Streamlined request payloads, eliminating redundant category filters and simplifying the API contract for both Browser Direct Provider and Local Backend Provider.
    - **UI & Modal Modernization (`components/ComposerAdvancedSettingsDialog.tsx`, `components/WorkspaceSettingsDialog.tsx`, `components/WorkspaceViewControlsModal.tsx`)**:
        - Cleaned up Advanced Settings, Workspace Settings, and View Controls dialogs by removing obsolete safety threshold dropdowns and threshold badges.
        - Streamlined quick parameter pills and inspector panels to focus on essential generation parameters (thinking mode, aspect ratio, image size, output format, seed).
    - **Localization Parity Across All 9 Languages (`utils/translations/*.ts`)**:
        - Safely cleaned up deprecated safety setting localization keys across `en`, `zh_TW`, `zh_CN`, `ja`, `ko`, `es`, `fr`, `de`, and `ru`, maintaining 100% translation key symmetry without orphan keys.
    - **Automated Test Suite Expansion & Clean Regression Pass (`tests/*`)**:
        - Updated test fixtures and mocks to reflect the removal of `safetySettings`. Verified all 127 test files (1,092 tests) pass and production build succeeds with zero errors.

## v4.12.1 - 2026-10-22

- Release title: Nano Banana Ultra 4.12.1 - Production Diagnostics Forensics, Deep 429 Classification Refinement & Telemetry Buffer Protection
- Release summary:
    - **Accurate 429 Error Packet Classification & Zero False-Positive Daily Quota Aborts (`utils/aiStudioPlan.ts`)**:
        - Removed broad `billing details` string matching that previously caused 100% of standard Gemini 429 rate limit responses (which always begin with the boilerplate `"You exceeded your current quota, please check your plan and billing details"`) to be misclassified as `daily_quota_exhausted`.
        - Added regex pattern extraction `/\*\s*Quota exceeded for metric:\s*([^\s,]+)(?:,\s*limit:\s*(\d+))?/i` directly extracting plain-text quota metrics and limits (e.g., `generate_content_paid_tier_input_token_count, limit: 200000` or `generate_requests_per_model, limit: 20`).
        - Transient TPM and RPM limits now correctly enter `transient_rate_limit` with server-directed cooldowns instead of prematurely aborting retries.
    - **Compound Duration String Parsing Support (`utils/aiStudioPlan.ts`)**:
        - Upgraded `parseRetryDelayStringToMs` to parse Go/Protobuf compound duration strings like `"4h35m32.187215148s"` into accurate millisecond values (~`16,532,188ms`), resolving a bug where compound durations were truncated to `4000ms`.
        - Integrated multi-hour retry delays (>= 1 hour) as an accurate signal for daily limit exhaustion.
    - **Multi-Image Batch Early Termination on Daily Quota Exhaustion (`services/providers/browserDirectProvider.ts`)**:
        - In `generateImages`, when any slot genuinely fails due to `daily_quota_exhausted`, immediately halts subsequent batch slots, logging a clear cancellation notice and marking remaining slots with structured failure info without sending redundant network requests.
    - **Model-Scoped Compute Pool Exhaustion & Idempotent Backoff Tracking (`utils/aiStudioPlan.ts`, `services/providers/browserDirectProvider.ts`)**:
        - Scoped `exhausted` state to individual models via `exhaustedModels`, preventing a daily limit on one model (e.g., `gemini-nano-banana-2.1`) from penalizing healthy models (e.g., `gemini-3.1-flash-image`) with 2.0x pacing.
        - Eliminated duplicate rate limit count increments via `WeakSet<object>` tracking across caller and callee catch chains.
        - Excluded `daily_quota_exhausted` errors from setting artificial 12s per-minute backoff delays.
    - **Diagnostic Ring Buffer Protection & Event Metadata Tagging (`utils/debugTerminalEvents.ts`, `components/DebugTerminalPanel.tsx`)**:
        - Coalesces rapid burst workspace snapshot save events within 300ms and caps routine workspace events at 80 entries, preserving generation, error, and retry history across sessions within the 500-event ring buffer.
        - Tagged direct provider events with default `source: 'generation'` and `route: 'browser-direct'` to restore filterability in `DebugTerminalPanel`.
        - Added server delay and metric limit values to the deep error packet card in the diagnostics terminal.
    - **Automated Regression Test Suite Expansion (`tests/*`)**:
        - Added regression tests for real-world TPM (200k), RPM (20), RPD (1k compound duration), batch early termination, and workspace buffer preservation. Verified 127 test files (1,097 tests) passing and zero-error production build.

## v4.12.0 - 2026-10-22

- Release title: Nano Banana Ultra 4.12.0 - AI Studio Shared Compute Pool Architecture Alignment, Deep Error Packet Inspection & Telemetry Monitors
- Release summary:
    - **Shared Compute Pool Architecture Alignment & Unified Adaptive Pacing (`utils/aiStudioPlan.ts`, `services/providers/browserDirectProvider.ts`)**:
        - Formally aligned with Google AI Studio's Build mode infrastructure, confirming that preview apps dispatch standard Gemini API calls using the project's `GEMINI_API_KEY` backed by Google Cloud Project usage tiers and a shared compute pool rather than consumer Google One subscription tiers (Pro / Ultra 5x / Ultra 20x).
        - Eliminated arbitrary subscription tier delays in AI Studio direct mode. Implemented unified baseline pacing (6.0s for Pro image, 3.5s for Flash image, 1.0s for text) augmented by dynamic workload buffers (4K/2K resolution, reference images, high thinking levels) and compute pool health multipliers.
    - **Deep Gemini Error Packet Inspection Engine (`utils/aiStudioPlan.ts`, `utils/rateLimitNotice.ts`, `services/providers/browserDirectProvider.ts`)**:
        - Created `inspectGeminiErrorPacket` to parse balanced JSON payloads and Google RPC protobuf details (`google.rpc.QuotaFailure` violations, `google.rpc.ErrorInfo` reasons, `google.rpc.RetryInfo` retry delays, and HTTP Retry-After headers).
        - Introduced differentiated recovery strategies:
            - `daily_quota_exhausted`: Categorizes `RequestsPerDay`, `limit: 0`, and `BILLING_DISABLED`, immediately aborting with `abort_no_retry` to prevent blind retries.
            - `pool_congestion`: Recognizes 503 `UNAVAILABLE`, `MODEL_OVERLOADED`, and 502/504 errors, applying anti-resonance desynchronized backoff (`congestion_desync_backoff`) with wide 0~4s random dispersion to prevent harmonic herd collisions.
            - `transient_rate_limit`: Extracts exact server retry delays from `RetryInfo` with a leaky-bucket safety margin (2.5s) for deterministic cooldowns.
            - `transient_auth`: Identifies transient AI Studio token refresh delays and bounds retries to at most 1 fast sync attempt.
    - **Reactive Compute Pool Health Store & Telemetry UI Monitors (`utils/aiStudioPlan.ts`, `components/WorkspaceHealthPanel.tsx`, `components/ExecutionModeSelector.tsx`, `components/RateLimitCooldownModal.tsx`, `components/DebugTerminalPanel.tsx`)**:
        - Implemented `useComputePoolStatus` store with 4 health levels (🟢 `healthy`, 🟡 `throttled`, 🟠 `congested`, 🔴 `exhausted`), LocalStorage persistence, and self-healing mechanisms.
        - **Top Navigation Health Panel**: Added `global-health-compute-pool` indicator displaying real-time pool status and countdown.
        - **Execution Engine Selector**: Replaced legacy subscription tier picker with `ai-studio-pool-monitor-card` showing active status, pacing multiplier, and manual reset button (`compute-pool-reset-btn`).
        - **Rate Limit Cooldown Modal**: Replaced old tier badge with deep error category badge, retry strategy badge, and quota metric.
        - **Diagnostics Terminal**: Added real-time compute pool telemetry strip (`debug-terminal-pool-status`) and deep error packet inspection card (`debug-terminal-deep-error-card`).
    - **Full 9-Language Localization Parity (`utils/translations/*.ts`)**:
        - Added 16 new translation keys across all 9 supported languages (`en`, `zh_TW`, `zh_CN`, `ja`, `ko`, `es`, `fr`, `de`, `ru`) with 100% key parity.
    - **Automated Test Suite Expansion & Zero-Regression Verification (`tests/*`)**:
        - Added comprehensive unit and integration tests across `tests/browserDirectProvider.test.ts`, `tests/executionModeSelector.test.tsx`, `tests/RateLimitCooldownModal.test.tsx`, `tests/WorkspaceHealthPanel.test.tsx`, and `tests/DebugTerminalPanel.test.tsx`.
        - Verified 100% pass rate across all 127 test files (1,090 tests passed, +15 new tests) and validated clean production build.

## v4.11.0 - 2026-10-20

- Release title: Nano Banana Ultra 4.11.0 - AI Studio-Compatible 3DGS Revolve Rendering Upgrade & Official Queued Batch Workflow Alignment
- Release summary:
    - **AI Studio-Compatible 3D Gaussian Splatting Revolve Engine Upgrade (`utils/gaussianSplatting.ts`, `components/ImageEditor.tsx`, `utils/editorPromptBuilder.ts`)**:
        - **Multi-Scale À-Trous Disparity Field & Border Background Prior**: Implemented `computeEdgeAwareDepthField` with 4-stage À-Trous cross-bilateral filtering (`steps = [8, 4, 2, 1]`) and border background color estimation, effectively separating foreground subject depth from backgrounds and eliminating depth sinkhole artifacts on dark hair, pupils, and deep clothing textures.
        - **Anisotropic Surface-Tangent Splat Expansion**: Enhanced `GaussianSplat` with `depthGradX` and `depthGradY` gradients. Dynamically stretches ellipse tangents along local surface derivatives and Euler camera rotations (Yaw up to ±90°, Pitch up to ±45°), closing novel-view perspective disocclusion cracks while clamping occlusion boundary edges (`isEdge === true`) to prevent streak tearing.
        - **Back-to-Front Depth Sorting & Transparent WebGL2 Blending**: Sorted point cloud instances back-to-front before instance VBO uploads and disabled depth buffer writes (`gl.depthMask(false)`) during transparent splat rasterization, resolving internal polygon tearing and hollow holes.
        - **Unpremultiplied Chroma-Clean Guard (`#00ff00`)**: Eliminated neon-green bleed in WebGL2 (`u_isChromaKey == 1`) and 2D canvas fallback by discarding sub-threshold fragments (`alpha * v_color.a < 0.18`) and rendering pure opaque foreground cores (`fragColor = vec4(v_color.rgb, 1.0)` / `rgb(r,g,b)`), guaranteeing crisp isolation from the green inpainting mask.
        - **Editor Viewport State Preservation & Production Acceleration**: Fixed Revolve Front camera preset resetting `panX/panY/zoom`, unified `renderMode: 'gaussian'`, and enabled singleton offscreen WebGL2 acceleration for 2D canvas submission exports. Upgraded sample density tiers to `draft: 192`, `standard: 256`, `high: 320`, `submission: 384` via `DENSITY_MAP` and exported `buildGaussianPointCloud`.
        - **Reconstruction Prompt Enhancement**: Augmented `buildEditorPrompt` with geometry synthesis instructions ensuring Gemini synthesizes sharp cohesive surfaces from `[Src_1]` without cloud artifacts.
    - **Queued Batch API End-to-End Workflow & Multimodal Forwarding Alignment (`services/geminiService.ts`, `plugins/routes/batchRoutes.ts`, `hooks/useQueuedBatchWorkflow.ts`, `hooks/useQueuedBatchPresentation.ts`, `components/QueuedBatchJobsPanel.tsx`, `App.tsx`)**:
        - **Local API Multimodal Forwarding**: Updated `buildImageGenerateRequestBody` in `services/geminiService.ts` to forward `styleImageInputs` and `videoInput` to backend routes, restoring multimodal compatibility across Local API mode.
        - **Batch Route Multi-Request Expansion**: Expanded `/api/batches/create` in `plugins/routes/batchRoutes.ts` to generate `1..10` inline requests based on `requestCount`, ensuring multi-image batches output multiple JSONL requests (`request-1`, `request-2`, ...) instead of hardcoding to 1.
        - **JSONL GenerateContentRequest Normalization**: Hoisted `safetySettings`, `tools`, `toolConfig`, `systemInstruction`, and `cachedContent` to the top level of each batch request entry, ensuring strict adherence to Google's official Gemini Batch API JSONL schema.
        - **State Preservation Across Polling & Import**: Updated `mapRemoteQueuedJobToLocal` in `hooks/useQueuedBatchWorkflow.ts` to retain `batchSize > 1` and `styleImageCount` without being overwritten to 1. Forwarded `finalStyleInputs` from editor queue submissions and resolved boolean short-circuit evaluation in batch size reconciliation.
        - **UI Presentation & Metric Badges**: Added `styleImageCount` support in `useQueuedBatchPresentation` and updated `QueuedBatchJobsPanel` to display effective item counts dynamically.
    - **Automated Test Suite Expansion & Zero-Regression Verification (`tests/*`)**:
        - Added unit tests verifying anisotropic depth gradient expansion, occlusion boundary clamping, Chroma-Key clean separation, multimodal queued batch forwarding, batch size polling retention, and JSONL request hoisting.
        - Maintained 100% test success across all 127 test files (1,075 tests) and clean production bundle compilation.

## v4.10.0 - 2026-10-12

- Release title: Nano Banana Ultra 4.10.0 - Google Gemini Official Image Generation Spec Alignment, Style Reference Images & Multimodal Video-to-Image Support
- Release summary:
    - **Official Gemini Image Generation Spec & Resolution Normalization (`types.ts`, `utils/geminiRequestConfig.ts`, `plugins/utils/requestConfig.ts`)**: Fully aligned image generation request contracts with Google's official Interactions API & Image Generation documentation (`ai.google.dev`). Expanded `ImageSize` to accept `'512px'` and introduced automatic bidirectional normalization in `buildImageRequestConfig` across both browser direct and backend plugin providers, guaranteeing that `'512'` is consistently mapped to the canonical upstream `'512px'` format while preserving full backward compatibility with saved workspaces.
    - **Style Reference Images Support (`types.ts`, `utils/modelCapabilities.ts`, `components/PromptReferenceChips.tsx`, `components/WorkspaceSideToolPanel.tsx`, `components/WorkspacePickerSheet.tsx`, `components/ComposerSettingsPanel.tsx`, `hooks/useWorkspaceAssets.ts`, `hooks/useWorkspaceCapabilityConstraints.ts`)**: Added first-class `'style'` role to `StageAssetRole` for artistic style and palette transfer. Updated model capabilities to allocate `maxStyles: 3` for `gemini-3-pro-image` (and 0 for Flash/2.5 models). Integrated amber-themed style reference chips (`🎨 Style`) with hover thumbnails and `[Style_N]` prompt tags, rendered dedicated style uploaders across composer settings and picker sheets, and established automatic constraint trimming when switching between models.
    - **Prompt Parts & Payload Construction (`plugins/utils/imageReferences.ts`, `utils/browserGeminiParts.ts`)**: Enhanced image payload generators to construct `[Style_N]` tagged prompt parts and associate corresponding image parts (inline data and Files API references) seamlessly across client and backend execution paths.
    - **Multimodal Video Input Support (`types.ts`, `utils/modelCapabilities.ts`, `plugins/routes/generateRoutes.ts`, `plugins/routes/batchRoutes.ts`, `services/browserDirectProvider.ts`, `services/localBackendProvider.ts`)**: Added `videoInput?: string` to `GenerateOptions` and `QueuedBatchJob`. Configured `supportsVideo: true` for Flash image models (`gemini-nano-banana-2.1`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image`) and added strict capability validations and Video Part constructors across dual-engine generation and batch queue routes.
    - **Full 9-Language Localization Parity (`locales/*.ts`)**: Added `styleRefs`, `videoRef`, `workspacePickerStyles`, and `workspaceConstraintTrimStyles` across all 9 supported languages (`en`, `zh_TW`, `zh_CN`, `de`, `es`, `fr`, `ja`, `ko`, `ru`), maintaining exact 100% key parity with zero discrepancies.
    - **Dedicated Specification Alignment Test Suite (`tests/officialSpecAlignment.test.ts`)**: Created 16 dedicated unit tests covering `512px` normalization, model capability enforcement, style reference count bounds, video input rejection on unsupported models, and payload part assembly. Expanded full test suite to 127 test files and 1,070 tests passing at 100%.

## v4.9.1 - 2026-10-12

- Release title: Nano Banana Ultra 4.9.1 - Gemini Nano Banana 2.1 Temperature Parameter Removal & Request Config Alignment
- Release summary:
    - **Gemini Nano Banana 2.1 Temperature Capability Correction (`utils/modelCapabilities.ts`)**: Updated `gemini-nano-banana-2.1` capability specification to mark `supportsTemperature: false` per Google's official Gemini API specification (Nano Banana 2.1 operates without temperature/seed overrides and relies strictly on thinking levels). Automatically hides the temperature slider and labels across composer advanced settings, setting summaries, and surface controls.
    - **Dual-Engine Request Config Alignment (`utils/geminiRequestConfig.ts`, `plugins/utils/requestConfig.ts`)**: Updated `buildImageRequestConfig` in both browser direct and backend plugin providers to safely omit the `temperature` parameter from outbound request configurations whenever the active model does not support it, preventing API rejection errors.
    - **Automated Test Coverage Expansion (`tests/capabilityTruth.test.ts`, `tests/geminiRequestConfig.test.ts`, `tests/requestConfig.test.ts`)**: Added comprehensive unit test coverage verifying `supportsTemperature === false` truth mapping and confirming omission of `temperature` from outbound request configurations on Nano Banana 2.1. All 126 test suites (1,054 tests) pass with 100% success rate.

## v4.9.0 - 2026-10-12

- Release title: Nano Banana Ultra 4.9.0 - Gemini Nano Banana 2.1 Flagship Model Integration, Default Migration & Expanded Thinking Matrix
- Release summary:
    - **Gemini Nano Banana 2.1 Flagship Model Integration (`types.ts`, `constants.ts`, `utils/modelCapabilities.ts`)**: Integrated the latest `gemini-nano-banana-2.1` model across all generation paths and established it as the new default model for empty workspaces, interactive generations, and queued batch workflows. Configured full capability specifications: 1K/2K/4K resolutions (with 512px excluded per official spec), all 14 aspect ratios with fixed 2K/4K panoramic grid-tiling artifacts, up to 14 reference images (up to 10 objects and 4 characters), Web Search & Image Search grounding (Image Search capped at 1K), and default quota parameters (RPM 15, TPM 200,000, 1200ms stagger).
    - **Expanded Thinking Level Matrix (`types.ts`, `constants.ts`, `utils/geminiApiConfig.ts`, `plugins/utils/geminiApiConfig.ts`, `utils/workspacePersistence.ts`, `utils/workspaceSnapshotState.ts`, `utils/liveProgressCapabilities.ts`, `utils/imageSidecarMetadata.ts`, `utils/viewerComposerSettings.ts`)**: Expanded `ThinkingLevel` type from `'disabled' | 'minimal' | 'high'` to include `'medium'` (official default for Nano Banana 2.1). Mapped `'medium'` to `@google/genai` SDK's `ThinkingLevel.MEDIUM` in both client and backend engines. Updated history-to-composer state restoration to default 2.1 turns to `'medium'`. Dynamically generated Live Progress capability cells for supported models (matrix expanded from 20 to 32 cells).
    - **Dual-Engine & Backend API Route Alignment (`plugins/routes/batchRoutes.ts`, `plugins/routes/generateRoutes.ts`, `utils/geminiRequestConfig.ts`, `plugins/utils/requestConfig.ts`)**: Updated backend route fallback models and request schema validators to default to `gemini-nano-banana-2.1` and accept `thinkingLevel: 'medium'`.
    - **UI Component & Hook Updates (`components/ModelSelector.tsx`, `components/WorkspacePickerSheet.tsx`, `components/ComposerAdvancedSettingsContent.tsx`, `hooks/useHistoryPresentationHelpers.tsx`, `hooks/usePerformGeneration.ts`, `hooks/useComposerSettingsPanelProps.ts`, `hooks/useGroundingProvenanceView.ts`, `App.tsx`)**: Registered `Nano Banana 2.1` model labels, short labels (`Banana 2.1`), and translation keys. Included 2.1 in Grounding resolution warning and provenance views.
    - **Full 9-Language Localization (`utils/translations/*.ts`)**: Added `modelGeminiNanoBanana21` and `thinkingLevelMedium` across all 9 supported languages (`en`, `zh_TW`, `zh_CN`, `ja`, `ko`, `es`, `fr`, `de`, `ru`).
    - **Active Model Verification & Documentation (`README.md`, `README.zh-TW.md`)**: Verified all 5 active Gemini image models (`gemini-nano-banana-2.1`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image`, `gemini-3-pro-image`, `gemini-2.5-flash-image`) against official Google AI documentation and updated supported model matrices and release overviews.
    - **Automated Test Coverage Expansion (`tests/workspacePersistence.test.ts`, `tests/proModelQuotaHandling.test.ts`, `tests/workspaceSnapshotState.test.ts`, `tests/liveProgressCapabilities.test.ts`)**: Updated unit tests to verify default empty workspace configuration (`gemini-nano-banana-2.1` + `medium`), quota specs, snapshot restoration defaults, and the 32-cell live progress probe matrix. All 126 test suites (1,051 tests) pass at 100%.

## v4.8.1 - 2026-10-01

- Release title: Nano Banana Ultra 4.8.1 - Reference Tag Tooltip Viewport Boundary Fix & Hover Presentation Polish
- Release summary:
    - **Directional Placement for Reference Chips Tooltip (`components/PromptReferenceChips.tsx`)**: Extended `ChipHoverTooltip` with `placement?: 'top' | 'bottom'` support. Configured the top `Reference Tags` row above the prompt textarea to expand downwards (`placement="bottom"`, `top-full mt-2`), projecting smoothly into the spacious textarea area and completely eliminating the top `overflow-hidden` container clipping bug. Kept the bottom `Prompt cited` badges row expanding upwards (`placement="top"`).
    - **Refined Pointer Alignment (`components/PromptReferenceChips.tsx`)**: Upgraded arrow positioning (`-top-1 border-l border-t` for downward, `-bottom-1 border-b border-r` for upward). Configured left-aligned chips to center the pointer directly over the chip icon (`left-5`).
    - **Elimination of Redundant OS Tooltip Overlap (`components/PromptReferenceChips.tsx`)**: Removed the native `title` attribute on chip and badge buttons while preserving full `aria-label` accessibility descriptions, preventing the operating system/browser's default tooltip from clashing with the rich preview card.
    - **Unit Test Coverage Updates (`tests/PromptReferenceChips.test.tsx`)**: Added directional placement assertions verifying `top-full` for chips and `bottom-full` for cited badges. All 126 test suites (1,050 tests) pass at 100%.

## v4.8.0 - 2026-10-01

- Release title: Nano Banana Ultra 4.8.0 - Reference Image Quick-Insert Tags, Live Hover Previews & Prompt Citation Tracking
- Release summary:
    - **Quick-Insert Reference Tag Chips (`components/PromptReferenceChips.tsx`, `components/ComposerSettingsPanel.tsx`)**: Introduced quick-insert tag buttons (`[Obj_1]`, `[Obj_2]`, `[Char_1]`, `[Char_2]`) above the prompt textarea. Clicking any chip inserts the tag at the caret position with smart whitespace handling and immediate focus restoration.
    - **Live Hover Thumbnail Previews (`components/PromptReferenceChips.tsx`)**: Added lightweight hover preview cards with high-fidelity reference thumbnails and labels, allowing users to visually inspect reference image bindings without leaving the composer.
    - **Dynamic Reference Synchronization & Cited Badges Bar (`components/PromptReferenceChips.tsx`)**: Chips automatically sync with the latest reference ordering on upload/reorder/delete. Bottom citation bar scans the prompt for referenced tags, highlights citations with thumbnail previews, detects orphan tags (e.g. deleted images), and provides one-click cleanup.
    - **Composer Integration (`hooks/useComposerSettingsPanelProps.ts`, `App.tsx`)**: Forwarded `surfaceObjectImages` and `surfaceCharacterImages` to ComposerSettingsPanel.
    - **Automated Test Coverage Expansion (`tests/PromptReferenceChips.test.tsx`, `tests/ComposerSettingsPanel.test.tsx`)**: Added 10 dedicated unit tests covering insertion, hover tooltip, orphan tag handling, and composer layout integration. All 126 test suites (1,050 tests) pass with 100% success rate.

## v4.7.2 - 2026-10-01

- Release title: Nano Banana Ultra 4.7.2 - Progressive Batch Generation Preview & Gallery Synchronization Fix
- Release summary:
    - **Synchronous Batch Session Ref Management (`hooks/useBatchPreviewSession.ts`)**: Maintained `activeBatchPreviewSessionRef.current` synchronously across session start, progressive tile completion, and clearing lifecycles. Eliminates React 18/19 batched state update latency where callbacks read stale `null` session references, ensuring continuous tracking throughout multi-image generation rounds.
    - **Progressive Stage & Gallery Synchronization (`hooks/useBatchPreviewSession.ts`, `hooks/usePerformGeneration.ts`)**: Immediately projects completed batch tiles onto the main stage viewport on `ready` and `committed` states, eliminating full-screen loading spinners as soon as the first image finishes. Progressively synchronizes completed images to the gallery and stage without waiting for all images in the round to finish.
    - **Committed Slot Display URL Preservation (`hooks/usePerformGeneration.ts`)**: Preserved `displayUrl` in `onBatchPreviewTileUpdate` during slot commit, eliminating transient `null` preview URL transitions and enabling seamless inspection of committed tiles while subsequent images continue generating.
    - **Shared Dual-Engine Consistency**: Confirmed identical progressive preview and gallery behavior across both Google AI Studio direct browser mode and Local API Node.js backend mode.
    - **Automated Test Coverage Expansion (`tests/useBatchPreviewSession.test.tsx`)**: Added dedicated unit tests validating synchronous same-tick stage preview switching, committed slot preview URL retention, and committed tile selection during active generation. All 125 test suites (1,039 tests) and Playwright smoke tests pass with 100% success rate.

## v4.7.1 - 2026-09-23

- Release title: Nano Banana Ultra 4.7.1 - Lite Edition Parity: Multilingual Window Confirmation, Extended Lifecycle Test Coverage & Browser-Only Test Service Overrides
- Release summary:
    - **9-Language Window Close Warning Localization (`utils/translations/*.ts`)**: Added `windowCloseWarningTitle` and `windowCloseWarningMsg` across all 9 supported languages (`en`, `zh_TW`, `zh_CN`, `ja`, `ko`, `de`, `es`, `fr`, `ru`). Confirmed complete localization parity between Ultra and the standalone Lite edition with zero remaining translation key differences.
    - **Expanded Workspace Lifecycle Unit Test Coverage (`tests/useWorkspaceAppLifecycle.test.tsx`)**: Ported 4 missing lifecycle unit test suites from Lite, expanding the suite from 4 to 8 passing tests (100% pass rate):
        - Intercepting and registering beforeunload confirmation warnings while actively generating (`isGenerating: true`) and verifying event listener cleanup on unmount.
        - API key readiness polling (250ms interval) and verifying cleanup of the 10-second background heartbeat timer.
        - Direct-mode IndexedDB storage warning notifications when browser storage exceeds the 300MB warning threshold.
        - Workspace snapshot auto-export suppression when image count and file size are strictly beneath configured thresholds (`count < 20` and `size < 100MB`).
    - **Browser-Only Test Service Overrides & Playwright Smoke Suite (`services/geminiService.ts`, `e2e/workspace-generation.smoke.spec.ts`)**: Integrated `BrowserOnlyTestGeminiServiceOverrides` and `BrowserOnlyTestGenerateImageContext` supporting `window.__NBU_TEST_SERVICE_OVERRIDES__` and backward-compatible `window.__NBU_LITE_TEST_SERVICE_OVERRIDES__` hooks for deterministic client-side generation mocking across prompt tools and image workflows. Introduced dedicated Playwright E2E smoke tests validating browser batch generation cancellation flows (cancel early before preview, and preview stays stage-only until cancel commits the completed turn).
    - **Zero-Regression Full Suite Verification**: Verified complete passing status across all 125 Vitest test suites (1,037 tests), all Playwright smoke tests, clean Prettier style formatting, and successful Vite production bundle compilation.

## v4.7.0 - 2026-09-21

- Release title: Nano Banana Ultra 4.7.0 - Gemini Batch Queue Official Standardization & App Shell Modularization
- Release summary:
    - **Batch Queue Architecture Official Standardization (`plugins/routes/batchRoutes.ts`, `services/geminiService.ts`, `hooks/useQueuedBatchWorkflow.ts`, `components/QueuedBatchJobsPanel.tsx`)**: Aligned remote batch generation manifests with official Gemini SDK schemas (`@google/genai` v1.31.0+). Removed strict dependency on undocumented SDK methods and added robust schema fallback support for standard `generateContent` requests `{ contents, generationConfig }`. Added standard REST endpoints `/api/batches/list` with pagination, status mapping, and model filtering, and `/api/batches/delete` allowing clean remote resource lifecycle management. Integrated a "Recover Recent Jobs" button in `QueuedBatchJobsPanel` and `useQueuedBatchWorkflow` to reconcile client workspaces with remote Gemini batch jobs on demand.
    - **App Shell Modularization & Line Count Reduction (`App.tsx`, `components/WorkspaceSupportRail.tsx`, `components/WorkspaceDetailOverlays.tsx`, `hooks/useBatchPreviewSession.ts`, `hooks/useStageImageDownloadActions.ts`)**: Decoupled monolithic orchestration in `App.tsx`, reducing overall file size from 3,044 lines down to 2,482 lines (~562 lines reduced) without changing any user-facing workflows:
        - `WorkspaceSupportRail.tsx`: Extracted top-level header support buttons (Progress, Sources, Versions) with `renderWorkspaceSupportRail` returning a direct `<React.Fragment>` to preserve `WorkspaceTopHeader`'s CSS Grid 3-child layout detection.
        - `useStageImageDownloadActions.ts`: Encapsulated stage image and thought image downloads, filename sanitization, and sidecar JSON metadata persistence.
        - `useBatchPreviewSession.ts`: Extracted interactive batch preview session, tile slot mapping, and real-time live streaming progress updates.
        - `WorkspaceDetailOverlays.tsx`: Consolidated 4 workspace detail modals (Progress, Sources/Evidence, Versions, Queued Batch Space) and 2 confirmation dialogs into a unified lazy-loaded overlay container.
    - **Zero-Regression Render Stability & Test Expansion (`tests/phaseBRenderStability.test.tsx`, `tests/WorkspaceDetailOverlays.test.tsx`, `tests/useBatchPreviewSession.test.tsx`, `tests/useStageImageDownloadActions.test.tsx`)**: Verified strict render isolation with zero extraneous re-renders on stage or history surfaces during advanced settings toggling. Added 3 new unit test suites covering the decoupled modules. Expanded automated test suite from 122 files (1,018 tests) to 125 files and 1,033 tests passing at 100%, with clean production Vite bundle compilation.

## v4.6.2 - 2026-09-21

- Release title: Nano Banana Ultra 4.6.2 - 3DGS Solution A+B: Edge-Aware Disparity Fields, Surface Normal Geometry & WebGL2 GPU Acceleration
- Release summary:
    - **Edge-Preserving Cross-Bilateral Depth Fields (`utils/gaussianSplatting.ts`)**: Implemented `computeEdgeAwareDepthField` using a 5x5 bilateral kernel combining spatial proximity with photometric color/luminance contrast gradients. Disparity boundaries automatically lock onto visual edges (hair, clothing, body contours, object silhouettes), producing rich convex 3D volumes inside subjects while completely preventing depth bleeding across backgrounds or planar sheet-folding illusions.
    - **3D Surface Normal Geometry & Occlusion Boundary Tearing (`utils/gaussianSplatting.ts`)**: Implemented `computeSurfaceNormalsAndDiscontinuity` to extract 3D unit normal vectors (\(\vec{n} = (n_x, n_y, n_z)\)) from depth field gradients, allowing Gaussian particles to align and tilt along surface tangents to eliminate perspective gaps during camera rotation. Incorporates depth step discontinuity detection to sharply break silhouette edges and expose clean `#00ff00` green background masks without rubber-sheeting or stretched polygon artifacts.
    - **Hardware-Accelerated WebGL2 GPU Shader Engine (`utils/gaussianSplatting.ts`, `components/ImageEditor.tsx`)**: Introduced `renderGaussianSplatsWebGL2` with GPU instanced triangle strips. Offloads 3D Euler rotations (Yaw/Pitch/Pan/Zoom) and perspective transformations directly to the Vertex Shader, while Fragment Shader delivers smooth Gaussian exponential alpha falloff (\(\exp(-2.0 \cdot r^2)\)) and micro-quad modes. Achieves ultra-smooth 60 FPS interactive manipulation with zero CPU contention across up to 100,000 particles.
    - **Canvas 2D Dual-Mode Seamless Fallback (`utils/gaussianSplatting.ts`)**: Refactored `renderGaussianSplatsToCanvas` to automatically detect WebGL2 capabilities on target canvases while transparently falling back to the optimized Canvas 2D engine in headless testing (Vitest jsdom) or hardware-constrained environments, ensuring 100% backward compatibility and test stability.
    - **100% Google AI Studio Security & Sandbox Compliance**: Requires zero external neural network weight downloads (0 KB payload), zero external CDNs, and zero new npm dependencies, eliminating all CSP, CORS, and iframe sandbox failure modes.
    - **Comprehensive Test Suite Updates (`tests/gaussianSplatting.test.ts`)**: Added 4 unit test suites covering edge-aware bilateral filtering, surface normal extraction, boundary step detection, and dual-mode WebGL2/Canvas 2D fallback. All 122 test files and 1,018 tests pass at 100%.

## v4.6.1 - 2026-09-21

- Release title: Nano Banana Ultra 4.6.1 - Revolve Independent Source Image Channel [Src_1], Universal Multi-Style Prompt & Reference Image Preservation
- Release summary:
    - **Revolve Independent Source Image Channel Decoupling (`types.ts`, `utils/browserGeminiParts.ts`, `plugins/utils/imageReferences.ts`, `plugins/routes/generateRoutes.ts`, `plugins/routes/batchRoutes.ts`, `services/geminiService.ts`, `services/providers/browserDirectProvider.ts`, `services/providers/localBackendProvider.ts`, `hooks/usePerformGeneration.ts`, `components/ImageEditor.tsx`)**: Decoupled Revolve's original source image from `objectImages` (`[Obj_1]`/`[Obj_2]`) into an independent first-class parameter `sourceImageInput`, tagged distinctly as `[Src_1]`. Completely eliminates interference between the Revolve base image and user-uploaded reference images, ensuring user reference images always remain pristine and numbered predictably as `[Obj_1]`, `[Obj_2]`, etc. Gemini receives distinct tokens for the 3D viewpoint canvas (`[Edit_1]`) and the clean source reference (`[Src_1]`).
    - **Universal Style-Agnostic & Subject-Neutral 2-Sentence Revolve Prompt (`utils/editorPromptBuilder.ts`)**: Overhauled the Revolve generation prompt into a concise, 2-sentence contract:
        1. Camera viewpoint specification: `Render [Src_1] from the 3D camera viewpoint in [Edit_1] (yaw=${yaw}°, pitch=${pitch}°${framingText}).`
        2. Scene inpainting and fidelity preservation: `Inpaint the green background areas to complete the scene, preserving the subject, style, lighting, and details from [Src_1].`
           Eliminates all portrait-specific assumptions and photographic biases, making Revolve universally effective across any subject (people, characters, vehicles, architecture, landscapes, products, 3D models) and any artistic style (photographs, anime/manga, digital painting, watercolor, oil painting, CGI).
    - **Removal of Texture-Restricting Negative Constraints (`utils/editorPromptBuilder.ts`)**: Removed negative phrases ("no dots, mosaics, or splatter artifacts") that previously restricted legitimate artistic textures (such as polka-dot dresses, freckles, mosaic tiles, stone grain, or paint splatter art). Circular bubble artifacts were already eliminated by the 240-step continuous micro-quad rendering pipeline introduced in `gaussianSplatting.ts`.
    - **Queued Batch & Editor Action Alignment (`hooks/useQueuedBatchWorkflow.ts`, `hooks/useWorkspaceEditorActions.ts`)**: Forwarded `sourceImageInput` across all immediate generation and queued batch workflows, maintaining full lineage, session snapshot, and state fidelity.
    - **Comprehensive Automated Test Coverage (`tests/editorPromptBuilder.test.ts`, `tests/ImageEditor.revolve.test.tsx`, `tests/useWorkspaceEditorActions.test.tsx`)**: Updated tests to assert independent `[Src_1]` and `[Edit_1]` channels, unpolluted user reference images, and exact argument forwarding. All 122 test files and 1,014 tests pass at 100%.

## v4.6.0 - 2026-09-21

- Release title: Nano Banana Ultra 4.6.0 - Revolve 3D Gaussian Splatting Spatial Perspective, Pan/Zoom Controls & Reframe Geometry Precision
- Release summary:
    - **Revolve 3D Gaussian Splatting Spatial Perspective, Pan & Zoom Manipulation (`components/ImageEditor.tsx`, `utils/gaussianSplatting.ts`, `utils/editorPromptBuilder.ts`)**: Upgraded the Revolve editing workflow to full 3D interactive spatial camera manipulation. Added left dock tool toggles between 3D Orbit (Yaw & Pitch rotation) and Pan (spatial hand translation). Added a dedicated vertical Zoom slider (20% ~ 300%) with quick-reset badge and smooth canvas wheel zoom with modifier keys (`Alt` for Yaw, `Shift` for Pitch). Real-time 3D Gaussian point cloud rendering dynamically applies `panX`, `panY`, and `zoom` projection matrices to both live preview and final canvas rendering. Prompt builder automatically derives spatial framing instructions (e.g., camera zoom factors and reframing offsets) for Gemini generation.
    - **Revolve Mouse Right-Click Hand/Pan Drag Shortcut & Native Context Menu Suppression (`components/ImageEditor.tsx`)**: Bound mouse right-click drag (`button === 2` / `buttons === 2`) as an intuitive instant shortcut for 3D hand/pan translation regardless of whether Orbit or Pan tool is selected. Added `onContextMenu` interception with `e.preventDefault()` on the Revolve event surface to completely prevent intrusive browser context menus during right-click panning.
    - **Reframe Toolbar Clean-Up & Dedicated Right Slider Consolidation (`components/ImageEditor.tsx`)**: Streamlined the Reframe top toolbar by eliminating redundant left 90°, right 90°, magnetic snap, and rotation angle badge controls, consolidating rotation adjustments exclusively to the right-hand vertical slider. Clicking the rotation badge on the right panel instantly resets the angle to 0°.
    - **Classic Horseshoe Magnet Snap Icon & 45° Visual Feedback (`components/ImageEditor.tsx`)**: Redesigned the magnetic snap toggle icon into an unmistakable classic U-shaped horseshoe magnet with dual pole dividers and a prominent `45°` badge. Features an amber glowing active state that immediately communicates 45-degree angle snapping.
    - **Rotated Bounding Box Fit & Fill View Preservation (`components/ImageEditor.tsx`)**: Resolved an issue where clicking Fit View (contain) or Fill View (cover) inadvertently reset rotation to 0°. Implemented exact rotated bounding box trigonometric geometry (\(W|\cos\theta| + H|\sin\theta|\) and \(W|\sin\theta| + H|\cos\theta|\)) to preserve the existing rotation angle while recalculating precise contain and cover scale factors.
    - **9-Language Localization Expansion (`utils/translations/*.ts`)**: Added dedicated localized dictionary keys (`revolveToolOrbit`, `revolveToolPan`, `revolveZoom`, `revolvePan`) across all 9 supported languages (`zh_TW`, `zh_CN`, `en`, `ja`, `ko`, `de`, `es`, `fr`, `ru`).
    - **Comprehensive Automated Test Coverage (`tests/ImageEditor.revolve.test.tsx`, `tests/ImageEditor.rotation.test.tsx`, `tests/editorPromptBuilder.test.ts`)**: Added comprehensive unit test suites covering Revolve Orbit/Pan tool switching, mouse drag panning, wheel zooming, right-click pan shortcut, native context menu interception, Reframe rotated Fit/Fill preservation, and magnetic snapping. All 122 test files and 1,013 tests pass at 100% with zero regressions.

## v4.5.0 - 2026-09-09

- Release title: Nano Banana Ultra 4.5.0 - Full Lite Feature Integration Milestone & Zero-Regression Quota Protection
- Release summary:
    - **Definitive Unification & Integration Milestone**: Marks the complete and definitive integration of all capabilities, safety mechanisms, error handling, and reliability protections from the standalone `App-Nano_Banana_Ultra_lite` edition into `Nano Banana Ultra`, while guaranteeing zero regression for Ultra's advanced multi-tier subscription and adaptive quota management architecture.
    - **Thinking Loop Circuit Breaker (`services/providers/browserDirectProvider.ts`)**: Ported `detectThinkingLoop` to detect repetitive reasoning patterns in model thought outputs via sliding-window phrase frequency analysis (triggering on >= 5 identical clauses of length >= 12) along with an absolute 12,000-character safety limit. Aborts runaway thinking loops with a non-retryable error, preventing runaway token consumption and hang states.
    - **Persistent Cross-Reload Rate Limit Backoff (`services/providers/browserDirectProvider.ts`)**: Persisted model rate limit backoff deadlines into `localStorage` (`nbu_model_rate_limit_backoff_until_${model}`). Prevents browser reloads from bypassing active 429 cooling periods while incorporating self-healing logic to automatically prune corrupted or excessively distant timestamps (> 120s).
    - **Startup Memory Preloading & Workspace Reset Cleanup (`utils/workspacePersistence.ts`, `index.tsx`, `App.tsx`, `utils/workspaceExecutionMode.ts`)**: Introduced `preloadWorkspaceImagesToMemory(snapshot)` to hydrate workspace thumbnails and active stage images into global synchronous memory before UI mount, eliminating thumbnail flicker and latency in large direct-mode workspaces. Introduced `clearStoredWorkspaceSnapshot()` to cleanly purge both localStorage and sessionStorage on workspace reset while calling `clearBrowserSavedImageRecords()` to wipe orphaned IndexedDB blobs. Fixed `setStoredExecutionModeSetting` to immediately mark detection as completed.
    - **Dedicated Quota Exceeded Status & 9-Language Localization (`types.ts`, `utils/generationFailure.ts`, `utils/translations/`)**: Added `'quota-exceeded'` as a first-class `GenerationFailureCode` with top-priority specificity. Automatically classifies 429 and `RESOURCE_EXHAUSTED` responses and renders localized error copy across all 9 supported languages (`zh_TW`, `zh_CN`, `en`, `ja`, `ko`, `de`, `es`, `fr`, `ru`).
    - **Auto-Backup Toast Display Duration Adjustment (`hooks/usePerformGeneration.ts`)**: Extended the auto-backup success notification duration to 8000ms (from 4000ms), giving users ample visibility when snapshots are saved.
    - **Ported & Expanded Unit Test Suites (`tests/geminiCredentials.test.ts`, `tests/geminiRequestConfig.test.ts`, `tests/imageSaveUtils.browserPersistence.test.ts`, `tests/browserDirectProvider.test.ts`, `tests/generationFailure.test.ts`, `tests/workspacePersistence.test.ts`)**: Ported missing Lite test suites into Ultra and expanded existing suites to verify thinking loop detection, rate limit persistence, quota-exceeded classification, and memory lifecycle helpers.
    - **Zero-Regression Quota Protection Guarantee**: 100% preservation of Ultra's Google AI Studio subscription tier system (`pro` 1x, `ultra_5x` 5x, `ultra_20x` 20x), dynamic workload-based pacing calculations (4K, 2K, multi-references, High Thinking), tier safety margins (+4s/+2s/+1s), interactive 429 Cooldown Modal, and Gemini 3.8 Flash model support. Total test suites expanded to 119 files and 992 tests, passing at 100%.

## v4.4.4 - 2026-09-09

- Release title: Nano Banana Ultra 4.4.4 - Sequential Batch Generation Progressive Preview & Direct Mode Large Workspace Thumbnail Resilience
- Release summary:
    - **Sequential Batch Generation Progressive Preview (`services/providers/localBackendProvider.ts`, `services/geminiService.ts`, `App.tsx`)**: Realigned multi-image batch generation (`quantity > 1`) from parallel execution back to a sequential loop (`for (let index = 0; index < batchSize; index++)`), aligning behavior with `App-Nano_Banana_Ultra_lite` and `browserDirectProvider`. Enhanced `App.tsx`'s `handleBatchPreviewTileUpdate` so that as each slot completes (`tile.status === 'ready'`), the main stage immediately previews the freshly generated image and clears full-screen loading spinners if the user has not manually pinned another view. Successive slots process smoothly in sequence and append to the history filmstrip progressively, restoring the "generate one, preview one" workflow without waiting for the entire batch to finish.
    - **Direct Mode Large Workspace Thumbnail Resilience (`components/HistoryPanel.tsx`, `components/RecentHistoryFilmstrip.tsx`, `components/LazyHistoryImage.tsx`, `App.tsx`)**: Resolved an issue in AI Studio / Direct Mode where large workspaces with high turn counts triggered snapshot compaction that cleared `item.url` to stay within localStorage quotas, causing `HistoryPanel` and `RecentHistoryFilmstrip` to misidentify turns as missing media and render gray fallback placeholders until clicked. Updated media preview detection to check `hasPreviewImage = Boolean(item.url || item.thumbnailSavedFilename || item.savedFilename)` and fallback `previewSrc` to `buildSavedImageLoadUrl(...)`. Enhanced `LazyHistoryImage.tsx` with synchronous memory cache lookup (`readBrowserSavedImageRecordSync`) to prevent direct-mode asynchronous flicker and guarded `displaySrc` against unresolved virtual paths. Improved `App.tsx` initial workspace hydration to apply IndexedDB snapshots with higher-fidelity URLs when turn counts match compacted local storage.
    - **Automated Unit Test Coverage (`tests/localBackendProvider.test.ts`, `tests/HistoryPanel.test.tsx`, `tests/RecentHistoryFilmstrip.test.tsx`)**: Added dedicated unit tests verifying sequential slot execution order and lifecycle callbacks in `localBackendProvider`, as well as preview rendering for compacted turns with empty `url` and valid `savedFilename` in both `HistoryPanel` and `RecentHistoryFilmstrip`. Maintained 100% test pass rate across all 116 test suites (969 tests).

## v4.4.3 - 2026-09-07

- Release title: Nano Banana Ultra 4.4.3 - Direct Mode Image Dimensions Measurement & Missing Import Fix
- Release summary:
    - **Direct Mode Image Dimensions Measurement & Missing Import Fix (`services/providers/browserDirectProvider.ts`)**: Resolved a critical `ReferenceError: loadImageDimensions is not defined` runtime exception encountered when finalizing image generation responses in browser direct mode (`buildGenerateResponseFromSdkResponse`). Added the missing module import `import { loadImageDimensions } from '../../utils/imageSaveUtils';` to ensure actual output dimensions (`actualOutput: { width, height, mimeType }`) and `sessionHints.actualImageDimensions` are properly measured and persisted across all supported image models (`gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image`, `gemini-3-pro-image`, `gemini-2.5-flash-image`). Prevents successfully generated API images from falsely failing during client response construction and recording `historySourceFailedLog` errors.
    - **Automated Unit Test Coverage (`tests/browserDirectProvider.test.ts`)**: Added dedicated unit tests verifying that `buildGenerateResponseFromSdkResponse` correctly resolves `actualOutput` dimensions via `loadImageDimensions` on successful image payloads, and gracefully falls back to `null` on image load failure without throwing any unhandled `ReferenceError`. Maintained 100% test pass rate across all 116 test suites (966 tests).

## v4.4.2 - 2026-09-06

- Release title: Nano Banana Ultra 4.4.2 - AI Studio Direct Mode Transient 401 Token Refresh Resilience & Subscription Quota Protection
- Release summary:
    - **AI Studio Direct Mode Transient 401 OAuth 2 / Session Token Refresh Resilience (`services/providers/browserDirectProvider.ts`, `services/geminiService.ts`, `utils/geminiCredentials.ts`)**: Resolved an issue where running in Google AI Studio Direct Mode with a Google AI Pro / Ultra subscription encountered transient `401 UNAUTHENTICATED` errors (`Request had invalid authentication credentials. Expected OAuth 2 access token, login cookie or other valid authentication credential`) on cold starts or after idle periods due to background OAuth token refresh latency. Implemented `isTransientAiStudioAuthError` to detect session token refresh patterns and added a bounded 1.5s delay automatic retry (max 1 attempt) to `retryOperation`, allowing background token refresh to complete and successfully recovering generation without sacrificing slots.
    - **Subscription-First Error Guidance (`hooks/usePerformGeneration.ts`)**: Updated UI error handling so that if repeated auth failures persist in Direct mode, the system guides users that the AI Studio subscription session has expired and advises refreshing the page, rather than erroneously prompting for paid API keys.
    - **Environment Variable Penetration Compatibility (`vite.config.ts`)**: Resolved `process.env.API_KEY` mapping in `vite.config.ts` to check `process.env.API_KEY || env.API_KEY || process.env.GEMINI_API_KEY || env.GEMINI_API_KEY || ''`, ensuring AI Studio natively injected environment variables are accurately propagated.
    - **Automated Test Coverage (`tests/browserDirectProvider.test.ts`)**: Added dedicated unit tests verifying accurate detection of Google 401/OAuth/cookie error strings, successful 1-shot recovery on transient auth errors, and strict 1-retry bounding. 100% test pass rate maintained across all 116 test suites (964 tests).

## v4.4.1 - 2026-09-03

- Release title: Nano Banana Ultra 4.4.1 - Image Editor Shared Settings Resolution Sync & Model Constraint Guard
- Release summary:
    - **Image Editor Shared Settings Resolution Synchronization (`hooks/useWorkspaceEditorActions.ts`)**: Resolved a synchronization issue where entering the Image Editor (`openEditorWithSource`) recalculated `editorInitialSize` using `findClosestImageSize` based on the loaded base image pixel dimensions, which immediately overwrote the user's active composer `imageSize` (e.g., `2K` or `4K`) with `1K` in the editor's floating Shared Controls (`SurfaceSharedControls`). Refactored `openEditorWithSource` to directly preserve and synchronize the homepage `imageSize` whenever supported by the active model (such as `gemini-3.1-flash-image` and `gemini-3-pro-image`), gracefully falling back to a supported size only if the model enforces stricter constraints (such as `gemini-3.1-flash-lite-image` which only supports 1K).
    - **Model Constraint Dynamic Guard Fix (`components/ImageEditor.tsx`)**: Fixed a capability constraint evaluation bug where models without predefined size constraints (`caps.supportedSizes: []`, such as `gemini-2.5-flash-image`) inadvertently triggered `onSizeChange('1K')` on component mount because `!caps.supportedSizes.includes(size)` evaluated to `true`. Added a `caps.supportedSizes.length > 0` prerequisite guard to prevent wiping the user's resolution on unconstrained models.
    - **Preserved Status Quo for Prompts and Exit Behavior**: Retained editor-dedicated prompt and reference isolation as documented in UI guidance, and preserved snapshot restoration behavior when closing the editor without generating.
    - **Automated Test Coverage (`tests/useWorkspaceEditorActions.test.tsx`)**: Added dedicated unit tests verifying that user-selected homepage resolution (e.g. `2K`) is preserved when entering the editor with supported models, and that resolution falls back correctly when unsupported by the target model. 100% test pass rate maintained across all 116 test suites (961 tests).

## v4.4.0 - 2026-09-03

- Release title: Nano Banana Ultra 4.4.0 - AI Studio Large Workspace Resilience, IndexedDB Snapshot Storage, Multi-Tier Memory Cache & Thought Image Persistence Fix
- Release summary:
    - **Dual Workspace Snapshot Persistence & 5MB Quota Wall Overcome (`utils/browserImageStore.ts`, `utils/workspacePersistence.ts`)**: Resolved a critical issue in Google AI Studio / Direct mode where generating multiple images with extensive thought processes caused the cumulative workspace snapshot to exceed the browser's hard 5MB `localStorage` limit, preventing new history items and thought processes from being saved and causing them to vanish upon page reload. Upgraded IndexedDB schema to Version 2 with a dedicated `workspace-snapshots` store, enabling seamless asynchronous persistence and recovery for large creative workspaces up to 1GB with hundreds of generation turns.
    - **Intelligent Aggressive Snapshot Compaction**: Refined the `compactSnapshot` fallback in `saveWorkspaceSnapshot`. When `localStorage` quota pressure is encountered, old turn thought chains (beyond 15 turns) are gracefully compressed and `workflowLogs` are pruned to the latest 100 entries, allowing immediate synchronous restoration from `localStorage` while preserving 100% full-fidelity history and thought processes safely in IndexedDB.
    - **Multi-Tier In-Memory Image Cache Architecture (`cacheBrowserSavedImageRecord`)**: Eliminated cache eviction conflicts where thought process images (e.g. `*-thought-*` / `*-part-*.png`) were mistakenly treated as full-resolution main images and triggered aggressive LRU eviction of recent generation outputs. Rebuilt the memory cache with three independent capacity pools: Full-Resolution Outputs (up to 25 items), Thought Process Images (up to 50 items), and Thumbnails (up to 80 items), ensuring neither main images nor thoughts get evicted during continuous multi-pass generation.
    - **Direct Mode Virtual Path Alignment (`buildLoadImageUrl`)**: Fixed an architectural endpoint regression introduced during the dual-engine merge. In Direct / AI Studio mode, `buildLoadImageUrl` now properly routes to `buildSavedImageLoadUrl` (`/lite/session-images/...`) rather than the local Node server endpoint (`/api/load-image?filename=...`), eliminating 404 network errors and display failures in pure browser environments.
    - **Guaranteed Atomic IndexedDB Image Persistence**: Updated `persistBrowserSavedImageRecord` to properly await IndexedDB transaction completion rather than executing as an unhandled fire-and-forget promise, preventing race conditions and silent disk save aborts during rapid concurrent thought image generations.
    - **Universal Virtual Path Resolution in `LazyHistoryImage`**: Enhanced `LazyHistoryImage.tsx` to detect `filename=` parameters and parse various virtual URI schemes (`/lite/session-images/...`, `browser-img://...`, `/api/load-image?filename=...`), ensuring smooth asynchronous fallback resolution from IndexedDB across all workspace states and legacy snapshots.
    - **Direct Mode Startup Snapshot Hydration (`App.tsx`)**: Added automated startup hydration in Direct mode to asynchronously check and merge richer history from IndexedDB if `localStorage` was constrained or cleared, ensuring zero state loss across sessions.
    - **IndexedDB Cursor Contention Optimization**: Equipped `calculateBrowserSavedImageDbSize` with a 15-second TTL in-memory cache, preventing repetitive 30-second full-database cursor traversals from creating I/O contention with active generation save operations.
    - **Comprehensive Test Verification**: Added unit tests in `tests/workspacePersistence.test.ts` for direct mode large snapshot compaction and in `tests/browserImageStore.test.ts` for IndexedDB snapshot storage, memory cache tiering, and virtual path parsing. 100% test pass rate across all 116 test suites (959 tests).

## v4.3.0 - 2026-09-03

- Release title: Nano Banana Ultra 4.3.0 - Google AI Pro & Ultra Subscription Adaptive Pacing, 429 Anti-Resonance Backoff, Gemini 3.8 Flash Upgrade & Live Rate Limit Cooldown Modal
- Release summary:
    - **Google AI Pro & Ultra Subscription Pacing Restructure (`utils/aiStudioPlan.ts`)**: Upgraded generation pacing across all subscription tiers in AI Studio / Direct mode to prevent `429 RESOURCE_EXHAUSTED` (e.g. `generate_content_paid_tier_input_token_count, limit: 200000`). For **Google AI Pro (1x Baseline Quota)**, extended `gemini-3.1-flash-image` pacing from 5s to 12s, and `gemini-3-pro-image` from 15s to 18s. For **Google AI Ultra (5x Quota)**, tuned Flash image pacing to 6s and Pro image pacing to 9s. For **Google AI Ultra (20x Quota)**, tuned Flash image pacing to 3s and Pro image pacing to 4.5s.
    - **Dynamic Adaptive Workload Pacing (`getAdaptiveModelPacingDelayMs`, `extractPacingWorkloadContext`)**: Introduced intelligent workload-aware delay calculation that dynamically scales cooldown intervals for heavy creative tasks. Adds tier-scaled buffers for 4K/2K resolution (e.g. +4s for Pro, +2s for Ultra 5x, +1s for Ultra 20x), reference image inputs (`characterImageInputs` / `objectImageInputs`, e.g. +3s for Pro), and High Thinking mode (`includeThoughts`, e.g. +2s for Pro). Automatically spaces consecutive 4K multi-reference batch variants (e.g. ~21s on Pro) to cleanly stay under the 200k TPM sliding window.
    - **Tier-Aware 429 Safety Margins & Harmonic Anti-Resonance (`services/providers/browserDirectProvider.ts`)**: Replaced brittle 600ms retry padding in `parseRateLimitWaitMs` with tier-aware safety margins (`getTier429SafetyMarginMs`: 3.5s for Pro, 2.0s for Ultra 5x, 1.5s for Ultra 20x) to prevent boundary collisions with Google's Leaky Bucket. Relaxed maximum retry delay from a strict 60s cap up to 80s with dynamic desynchronization offset when handling severe rolling-window congestion, eliminating 60-second retry lockouts.
    - **Error-Resilient Completion Timestamp Tracking**: Updated `generateSingleImage` to record `setModelLastRequestCompletedAt` in failure/abort catch paths, ensuring failed attempts prevent immediate unpaced burst collisions on subsequent batch slots.
    - **Offline Shared Workspace Snapshot Circuit Breaker (`utils/workspacePersistence.ts`)**: Added automatic circuit-breaker suppression when POST `/api/workspace-snapshot` encounters `Failed to fetch` in pure frontend / Direct mode, preventing repeated background network error storms in the Debug Terminal while preserving complete local storage reliability.
    - **Gemini 3.8 Flash Text LLM & Multimodal Prompt Engineering Upgrade**: Upgraded all text and reasoning tasks—including Smart Rewrite (`enhancePrompt`), Surprise Me (`generateRandomPrompt`), Image to Prompt (`generatePromptFromImage`), and content safety keyword extraction (`identifyBlockKeywords`)—to Google's latest `gemini-3.8-flash` model, officially succeeding `gemini-3.7-flash` with state-of-the-art agentic reasoning and software engineering performance. Maintained full compatibility with `thinkingConfig` (`low`, `medium`, `high`) reasoning depth controls and Google AI Studio subscription pacing across both Local API and Direct browser engines.
    - **Dedicated Rate Limit (429 / RESOURCE_EXHAUSTED) Cooldown Modal (`components/RateLimitCooldownModal.tsx`)**: Introduced an explicit user-facing notification modal that automatically appears when Google AI requests encounter rate limiting (429 or quota bursts). Clearly informs the user that the per-minute quota (IPM / RPM) has been reached, displays active model info and tier badges, and provides transparent generation status instead of silent background stalls.
    - **Live Cooldown Seconds Countdown & Progress Tracking**: Features real-time countdown display (`Math.ceil(remainingMs / 1000)`) updated every half second, accompanied by a dynamic progress bar and retry attempt badge (e.g. `第 1 / 5 次自動重試`), keeping the user fully informed of exact remaining wait times.
    - **User Action Choice: Continue Waiting vs. Cancel Generation**: Equipped the modal with two responsive action paths:
        - **Continue Waiting (`rateLimitActionWait`)**: Dismisses the modal overlay while keeping background cooldown timers active, smoothly and automatically triggering the retry attempt once cooldown expires.
        - **Cancel Generation (`rateLimitActionCancel`)**: Immediately aborts the current generation request and stops all queued retry attempts, clearing active cooldown notices and returning the workspace to an idle state.
    - **Reactive Rate Limit Notice Manager (`utils/rateLimitNotice.ts`)**: Implemented a decoupled publish/subscribe store and `useRateLimitNotice` React hook (`useSyncExternalStore`) to bridge Provider backoff events and UI overlay state seamlessly.
    - **Abortable Countdown Engine (`countdownWithAbort`)**: Refactored Provider delay mechanisms to support fine-grained tick broadcasts with instantaneous abort signal response, ensuring cancel actions take effect immediately without lingering timers.
    - **Complete 9-Language Localization**: Full translation coverage for all rate limit modal keys (`rateLimitModalTitle`, `rateLimitModalDesc`, `rateLimitCountdownLabel`, `rateLimitSecondsUnit`, `rateLimitRetryBadge`, `rateLimitActionWait`, `rateLimitActionCancel`) across Traditional Chinese (`zh_TW`), Simplified Chinese (`zh_CN`), English (`en`), Japanese (`ja`), Korean (`ko`), German (`de`), French (`fr`), Spanish (`es`), and Russian (`ru`).
    - **Comprehensive Test Verification**: Added unit tests covering adaptive workload pacing, tier safety margins, offline snapshot circuit breaking, and rate limit modal interactions. 100% test pass rate across all 115 test suites (953 tests).

## v4.2.0 - 2026-09-02

- Release title: Nano Banana Ultra 4.2.0 - Google AI Subscription Tiers (Pro / Ultra 5x / Ultra 20x) Pacing & Persistent 429 Adaptive Backoff
- Release summary:
    - **Google AI Subscription Tier Management & Adaptive Pacing (`utils/aiStudioPlan.ts`)**: Structured dedicated IPM (Images Per Minute) generation pacing profiles for Google AI subscription plans in AI Studio / Direct mode. In Google AI Studio, multimodal image generation requires a Google AI subscription (Free Tier has quota `limit: 0`). Configured tailored safe pacing intervals and burst limits across all three official tiers:
        - **Google AI Pro (1x Baseline Quota)**: 15s delay for Pro image models (`gemini-3-pro-image`), 5s delay for Flash image models (`gemini-3.1-flash-image`, `gemini-2.5-flash-image`), 2s delay for prompt tools.
        - **Google AI Ultra (5x Quota Multiplier)**: 7s delay for Pro image models, 3s delay for Flash image models, 1s delay for prompt tools.
        - **Google AI Ultra (20x Maximum Quota Pool)**: 3.5s delay for Pro image models, 1.5s delay for Flash image models, 0.5s delay for prompt tools.
        - Persisted subscription tier preferences in `localStorage` under `nbu_ai_studio_subscription_tier` with reactive listener support (`subscribeAiStudioSubscriptionTier`).
    - **Global Model Rate Pacing Guard (`services/providers/browserDirectProvider.ts`)**: Introduced `ensureModelPacingDelay` and `modelLastRequestCompletedAt` tracking per model across both consecutive manual single-image generations and batch variants, proactively preventing transient `429: RESOURCE_EXHAUSTED` concurrency burst limit triggers caused by rapid clicking.
    - **Dynamic 429 / `RESOURCE_EXHAUSTED` Parsing & Persistent Cooldown Window**: Expanded regex parsing to dynamically extract retry timings from server error messages (including `retry-after: (\d+)`, `retry in ([\d.]+)\s*(ms|s|seconds|minutes)`, and `wait ([\d.]+)\s*s`). Eliminated premature cooldown erasure on initial success, preserving active backoff windows to safeguard rolling time frames. Added Full Jitter and dynamic retries (5~6 attempts) with clear terminal and UI progress logs.
    - **Prompt Engineering Tools Rate Limiting Integration**: Fully connected `enhancePrompt`, `generateRandomPrompt`, and `generatePromptFromImage` to model-level pacing and transient rate limit backoff management for `gemini-3.7-flash`.
    - **Execution Engine Selector & UI Tier Switching (`components/ExecutionModeSelector.tsx`)**: Enhanced the execution engine dropdown with a dedicated Google AI Plan switcher (`Google AI Pro`, `Google AI Ultra 5x`, `Google AI Ultra 20x`) whenever AI Studio / Direct Mode is active, allowing users to customize generation pacing on the fly.
    - **Complete 9-Language Localization**: Full translation coverage for subscription tier keys (`aiStudioTierTitle`, `aiStudioTierPro`, `aiStudioTierUltra5x`, `aiStudioTierUltra20x`, `aiStudioTierSelectorTooltip`) across Traditional Chinese (`zh_TW`), Simplified Chinese (`zh_CN`), English (`en`), Japanese (`ja`), Korean (`ko`), German (`de`), French (`fr`), Spanish (`es`), and Russian (`ru`).
    - **Comprehensive Testing & Verification**: Expanded `tests/browserDirectProvider.test.ts` with tier pacing, regex parsing, and backoff tests. Updated `tests/executionModeSelector.test.tsx` for tier UI selection. 100% test pass rate across all 114 test suites (943 tests).

## v4.1.4 - 2026-08-23

- Release title: Nano Banana Ultra 4.1.4 - Round Count Independence & Focused Model Lock Scope
- Release summary:
    - **Fixed Round Count Control Interactivity & Lock Independence**: Resolved an issue where the Round Count controls (`-`, `+`, and the popover number grid trigger) in `ComposerSettingsPanel` were disabled when settings lock (`settingsLocked`) was active. Removed the lock restriction from round count controls so users can always freely increment, decrement, and select round counts from the 1~10 popover grid.
    - **Focused Model Option Lock Scope**: Clarified and enforced the lock scope to strictly guard core model generation parameters (`imageModel`, `aspectRatio`, `imageSize`, `imageStyle`, `batchSize`, `outputFormat`, `temperature`, `thinkingLevel`, `includeThoughts`, `googleSearch`, `imageSearch`, and `safetyThresholds`), ensuring workflow and non-model auxiliary settings (such as round count and auto-export settings) remain fully interactive and customizable.
    - **Comprehensive Unit Testing**: Added dedicated test suite `ComposerSettingsPanel.roundCount.test.tsx` verifying round count decrement/increment boundaries, popover grid selection, and lock independence. Updated `useComposerState.lock.test.tsx` to assert auxiliary state mutability under lock mode. 100% test pass rate across all 114 test suites (937 tests).

## v4.1.3 - 2026-08-19

- Release title: Nano Banana Ultra 4.1.3 - AI Studio Fullscreen Viewer Metadata Loading Fix & Sidecar Hydration Resilience
- Release summary:
    - **Fixed AI Studio Fullscreen Image Viewer Metadata Loading Stalemate**: Resolved an issue in Direct / AI Studio mode where the right-side Generation Metadata panel in the fullscreen image viewer (`WorkspaceViewerOverlay`) remained perpetually stuck in the "Loading..." (`workspaceViewerMetadataLoading`) state.
    - **Expanded Sidecar Persistence Validation (`isPersistedImageSidecarMetadata`)**: Relaxed the strict validation in `utils/imageSidecarMetadata.ts` that previously required disk-based `filename` or `timestamp` properties. Valid generation metadata records containing core attributes (such as `model`, `prompt`, `aspectRatio`, or `style`) from AI Studio memory sessions or restored history items are now recognized immediately as valid sidecars.
    - **Unified Viewer Effective Metadata Resolution (`useWorkspaceViewerProvenanceState`)**: Introduced `effectiveViewerMetadata` to seamlessly combine `viewerSettingsMetadata`, `currentViewedCompletedHistoryMetadata`, `selectedMetadata`, and top-level item fallbacks. Updated `viewerMetadataStatus` to transition immediately to `'ready'` whenever valid metadata is present, preventing viewer metadata fields from getting trapped in loading status.
    - **App-Level Sidecar Hydration Preservation (`App.tsx`)**: Optimized sidecar metadata hydration in `App.tsx` to immediately initialize with existing history item metadata without flashing a loading state, and gracefully preserve existing history metadata if background sidecar file retrieval returns `null`.
    - **Capability-Aware Insight Row Fallbacks (`useGroundingProvenanceView`)**: Refined the `Requested size` insight row in `useGroundingProvenanceView.ts` to return localized `None` (`groundingProvenanceNone`) for models that do not support size control (e.g. `gemini-2.5-flash-image`), rather than incorrectly indicating metadata unavailability.
    - **Comprehensive Unit Testing**: Added targeted test cases in `useWorkspaceViewerProvenanceState.test.tsx` verifying AI Studio in-memory metadata display and history turn fallback flows. 100% test pass rate across all 113 test suites (930 tests).

## v4.1.2 - 2026-08-19

- Release title: Nano Banana Ultra 4.1.2 - Execution Engine Mode Localization, Dynamic Header Badges & Dark Mode Diagnostics Toggle Ergonomics
- Release summary:
    - **Execution Engine Mode Label Modernization Across 9 Languages**: Refined execution engine mode terminology to streamline naming and remove legacy `(Ultra)` and `(Lite)` suffixes. In Traditional Chinese (`zh_TW`), modes are now clearly designated as `本地 API 運行` and `AI Studio 運行` (Simplified Chinese `zh_CN`: `本地 API 运行` and `AI Studio 运行`). In English (`en`), modes now cleanly read `Local API` and `AI Studio`. Japanese (`ja`), Korean (`ko`), German (`de`), French (`fr`), Spanish (`es`), and Russian (`ru`) translations have been completely unified with updated mode labels and selector tooltips.
    - **Dynamic Execution Mode Header Badge Integration**: Modernized `ExecutionModeSelector` auto-detection badge to construct labels dynamically via the translation dictionary (`${executionModeAuto} (${executionModeLocal})` / `${executionModeAuto} (${executionModeDirect})`), eliminating hardcoded `(Ultra)` and `(Lite)` strings and standardizing fallback values across locales.
    - **Dark Mode Diagnostics Terminal Toggle Button Restyling**: Fixed the top navigation bar diagnostics terminal toggle button (`debug-terminal-toggle`) in dark theme to use consistent dark slate styling (`dark:bg-gray-800` instead of semi-transparent light layer) with smooth interactive hover feedback (`hover:bg-slate-100 dark:hover:bg-gray-700`, `dark:hover:border-cyan-400/50`, and `dark:hover:text-cyan-300`), matching surrounding top rail controls with responsive `sm:h-8 sm:w-8` proportions.
    - **Documentation & Test Suite Synchronization**: Updated English and Traditional Chinese `README` documentation to reflect the latest dual-engine architecture terminology and release version. Expanded `executionModeSelector.test.tsx` with multi-language assertion coverage across English, Japanese, and Traditional Chinese locales.
    - **Testing & Verification**: 100% test pass rate across all 113 test suites (928 tests) with clean Prettier formatting and error-free production build.

## v4.1.1 - 2026-08-19

- Release title: Nano Banana Ultra 4.1.1 - Workspace Stage Stability, Lite Mode Thought Images & History Chips Ergonomics
- Release summary:
    - **Fixed 1:1 Square Main Stage & History Empty Height Alignment**: Ensured `StageFrame` in `GeneratedImage` maintains a strict 1:1 aspect ratio (`aspect-square`) across all states (empty, image, loading, error). Updated `WorkspaceUnifiedHistoryPanel` empty state with `aspect-[4/1] w-full` to precisely match the exact height of the 4-column thumbnail row.
    - **Lite Mode Thought Process Image Display Fix**: Integrated `useResolvedImageSource` hook in `WorkspaceProgressDetailPanel` (`WorkspaceProgressThoughtImage`) to resolve virtual browser-stored image paths (`/lite/session-images/...`) to renderable Data URLs, eliminating 404 broken image failures when inspecting thought images in AI Studio Direct (Lite) mode and ensuring thought image downloads operate seamlessly.
    - **Workspace History Header Actions & Metadata Layout Optimization (Option A)**: Refactored repetitive right-side Workspace actions (`Import Workspace`, `Export Workspace`, `Clear Workspace`) into a unified segmented pill group (`[ Workspace: Import ｜ Export ｜ Clear ]`), reducing action bar width by >50%. Consolidated left-side item and branch count badges into a single compact pill (`[ 8 items · 3 branches ]`), ensuring title, status badges, and active version tag stay cleanly aligned on a single horizontal line without awkward wrapping.
    - **Complete 9-Language Localization**: Full translation coverage for all new workspace toolbar action group keys (`workspaceToolbarGroupLabel`, `workspaceToolbarActionImport`, `workspaceToolbarActionExport`, `workspaceToolbarActionClear`) across Traditional Chinese (`zh_TW`), Simplified Chinese (`zh_CN`), English (`en`), Japanese (`ja`), Korean (`ko`), German (`de`), French (`fr`), Spanish (`es`), and Russian (`ru`).
    - **Testing & Verification**: 100% test pass rate across all 113 test suites (925 tests) and clean TypeScript type checks.

## v4.1.0 - 2026-08-19

- Release title: Nano Banana Ultra 4.1.0 - Workspace Layout Proportions Restructure & Prompt Composer Ergonomics
- Release summary:
    - **Header & Support Rail Proportions Swapped**: Rebalanced the top bar layout on desktop (`xl:`) so the primary top header navigation occupies 60% (`xl:w-[60%]`) and the support rail occupies 40% (`xl:w-[40%]`), granting greater prominence to title, model selector, and breadcrumbs.
    - **Lower Workspace Column Swap & Height Matching**: Reorganized the lower workspace shell into a 60/40 split (`xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`). The left column (60%) houses the Generation Input and Settings (Composer), while the right column (40%) neatly nests Generated History on top and the Main Stage on the bottom. Prompt input textarea expands dynamically to ensure total left and right column heights match identically.
    - **4-Thumbnail History Grid**: Refined compact history filmstrip to render 4 items per page (`DESKTOP_HISTORY_PAGE_SIZE = 4`) across a 4-column responsive grid.
    - **Lite / Direct Mode Header Queue Button Gating**: In AI Studio Direct (Lite) mode where queued batching is unsupported, the Queue button is automatically hidden from the top rail, and the Progress and Support buttons automatically expand with `grid-cols-2` to evenly span the 40% header width.
    - **Downwards Popover for Side Tool References**: Adjusted large-screen floating popover positioning for the Reference Tray in `WorkspaceSideToolPanel` to open downwards, preventing horizontal overflow off-screen to the left.
    - **Prompt Font Size Adjuster with LocalStorage Persistence**: Added a vertical control pill below the trash can button in `ComposerSettingsPanel` with Increase (`+`, up to 24px), Reset / Size indicator (14px default), and Decrease (`-`, down to 12px) buttons. Prompt textarea dynamically updates font size and proportional line height, persisted across sessions in `localStorage` under `nbu_prompt_font_size`.
    - **Enter Mode Switcher Iconification & 34px Equal Width Alignment**: Converted the "Enter sends" / "Enter newline" text toggle into sleek SVG Send (Paper plane) and Newline (Return `↵`) icons with tooltips. Aligned button width to 34px (`w-[34px]`), perfectly matching the trash can and font size controller stack in a cohesive vertical column.
    - **Prompt Text & Scrollbar Spacing Optimization**: Reduced prompt textarea right padding from `pr-4` (16px) to `pr-1.5` (6px) and narrowed right overlay reserve from `4.75rem / 5rem` to `2.75rem / 3rem`, reclaiming horizontal typing space and eliminating empty gaps.
    - **Testing & Verification**: 100% test pass rate across all 113 test suites (923 tests) and flawless production build.

## v4.0.2 - 2026-08-19

- Release title: Nano Banana Ultra 4.0.2 - Full Lite Capabilities Integration & Strict Engine-Mode Gating
- Release summary:
    - **Multi-Round Continuous Generation (1~10 Rounds)**: Added multi-round continuous batch generation supporting 1~~10 rounds with dedicated round count stepper, 1~~10 popover grid selector, per-round batch preview session retention, and dynamic cancellation countdown button label (`cancelWithCountdown`). Fully operational across both Local (Ultra) and Direct (Lite) modes.
    - **Auto Snapshot Backup to Downloads**: Introduced auto-export trigger settings (by image count 20/40/60/100, storage size 100MB/200MB/300MB/500MB, or both) that automatically backs up workspace state JSON directly to Downloads. Mode-gated to Direct / Lite mode only (hidden in Local mode where local disk saving already preserves artifacts).
    - **IndexedDB 300MB Storage Capacity Warning**: Added periodic 30s background scan of IndexedDB data usage that triggers a dedicated warning modal with one-click workspace export when storage exceeds 300MB and auto-backup is not active. Mode-gated to Direct / Lite mode only.
    - **AI Studio Connection Resilience & Keep-Alive**: Added 12x (500ms) delayed polling retry for `window.aistudio` injection, 10s background connection heartbeat, and 30s `/favicon.ico` keep-alive ping to prevent Cloud Run container scale-to-zero suspension. Mode-gated to Direct / Lite mode only.
    - **Model Quota Specification**: Added `getModelQuotaSpec` accommodating Gemini 3.1 Flash (15 RPM / 1.2s stagger) and Gemini 3 Pro (2 RPM / 5s stagger) for stable multi-round generation.
    - **Complete 9-Language Localization**: Full translation coverage for all new multi-round and auto-backup keys across Traditional Chinese (`zh_TW`), Simplified Chinese (`zh_CN`), English (`en`), Japanese (`ja`), Korean (`ko`), German (`de`), Spanish (`es`), French (`fr`), and Russian (`ru`).
    - **Testing & Verification**: 100% test pass rate across all 113 test suites (920 tests) and seamless production build.

## v4.0.1 - 2026-08-19

- Release title: Nano Banana Ultra 4.0.1 - Dual-Engine Image Resolution & Queue Controls Refinement
- Release summary:
    - **AI Studio / Direct Mode Image Resolution**: Introduced `useResolvedImageSource` hook and asynchronous asset resolvers (`resolveDisplayImageSource`, `resolveDisplayImageSourceAsync`) to seamlessly resolve virtual session image paths (`/lite/session-images/...`, `browser-img://...`) into full-resolution IndexedDB / cache Data URLs across the main stage (`GeneratedImage`), full-screen viewer (`WorkspaceViewerOverlay`), canvas image editor (`ImageEditor`), and recent history filmstrip (`RecentHistoryFilmstrip`).
    - **Engine-Aware Queue Button Visibility**: Properly bound the "加入佇列 / 將舞台圖加入佇列" (Queued Batch) buttons in both `ComposerSettingsPanel` and `ImageEditor` to `executionCapabilities.supportsQueuedBatch`, cleanly hiding them in Direct / AI Studio mode while keeping them fully operational in Local mode.
    - **Local Mode History Thumbnail Immediate Render**: Fixed `LazyHistoryImage` to render local `/api/load-image` endpoints immediately without waiting for IndexedDB queries, preventing thumbnails from going blank in Local mode.
    - **Editor & Canvas Direct Mode Integration**: Enhanced `useWorkspaceEditorActions` to asynchronously resolve virtual images prior to canvas dimension measurement and inpainting/outpainting entry.
    - **Testing & Verification**: 100% test pass rate across 112 test suites (916 tests).

## v4.0.0 - 2026-08-19

- Release title: Nano Banana Ultra 4.0.0 - Unified Dual-Engine Architecture (Local API & AI Studio Direct)
- Release summary:
    - **Unified Dual-Engine Architecture**: Merged the standalone Nano Banana Ultra (Local Node.js backend) and Ultra Lite (Browser Direct `@google/genai` client / AI Studio) into a single cohesive codebase. The standalone Ultra Lite repository is now merged and retired into this project.
    - **Seamless Engine Switching**: Added automatic environment detection (`auto`) that probes `window.aistudio` or `/api/health`, alongside explicit manual override options (`local` for Ultra and `direct` for Lite / AI Studio) accessible via the top-header engine mode selector.
    - **Dual Storage Persistence**: Integrated adaptive persistence that transparently saves to local filesystem with `.json` sidecars in Local mode and browser IndexedDB in Direct mode, while supporting cross-mode asset resolution and fallback.
    - **Execution Mode UI & Health Diagnostics**: Added a dedicated top-header `ExecutionModeSelector` pill and modernized `WorkspaceHealthPanel` that dynamically monitors the active engine state.
    - **Multilingual Support**: Added localized engine mode labels, tooltips, and diagnostics across all 9 supported languages (`zh_TW`, `en`, `zh_CN`, `ja`, `ko`, `es`, `de`, `fr`, `ru`).
    - **Comprehensive Test Verification**: 100% green test suite across 111 test files and 910 unit/integration tests with zero regressions.

## v3.16.1 - 2026-08-18

- Release title: Nano Banana Ultra 3.16.1 - Localized Prompt Thinking Level Options
- Release summary:
    - **Localized Thinking Level Labels**: Localized the Prompt Thinking Level segment labels and tooltips across all 9 supported languages (e.g. `低` / `中` / `高` in Traditional Chinese, Simplified Chinese, and Japanese; `낮음` / `중간` / `높음` in Korean; `Bajo` / `Medio` / `Alto` in Spanish, etc.), enhancing readability and native user experience.

## v3.16.0 - 2026-08-18

- Release title: Nano Banana Ultra 3.16.0 - Gemini 3.7 Flash Text LLM & Thinking Level Controls
- Release summary:
    - **Gemini 3.7 Flash Text LLM Upgrade**: Upgraded all text-related tasks (prompt enhancement, random prompt generation, image-to-prompt forensic analysis, and content safety keyword extraction) to Google's latest `gemini-3.7-flash` model.
    - **Google GenAI SDK Specification Conformance**: Removed legacy sampling parameters (`temperature`, `top_p`, `top_k`) and transitioned to official `thinkingConfig: { thinkingLevel: ... }` controls in accordance with latest Google GenAI SDK standards.
    - **Selectable Thinking Level (Option B)**: Introduced a glassmorphic Prompt Thinking Level segmented selector (`⚡ Low` / `🧠 Med` / `🔬 High`) integrated directly into the prompt tools toolbar, allowing users to balance latency and reasoning depth. Preference is remembered across sessions.
    - **Internationalization**: Added localized translations for Prompt Thinking Level and descriptions across all 9 supported languages (`zh_TW`, `zh_CN`, `en`, `de`, `es`, `fr`, `ja`, `ko`, `ru`).
    - **Test Coverage**: Updated unit and integration test suites to assert against `gemini-3.7-flash` and `thinkingConfig` parameters.

## v3.15.2 - 2026-07-30

- Release title: Nano Banana Ultra 3.15.2 - Locked Settings Guard Fix
- Release summary:
    - **Locked Settings Guard Fix**: Added `settingsLocked` protection to the "Set quantity to 1" warning action button so that when settings are locked, clicking it displays the notification toast _"Settings are locked. Please unlock them first."_ (`settingsLockedNotice`) and prevents state desynchronization.
    - **Visual Lock Indicator**: Added 🔒 lock icon indicator on the action button when settings are locked.
    - **Test Coverage**: Added Vitest test assertions verifying locked settings interception behavior.

## v3.15.1 - 2026-07-30

- Release title: Nano Banana Ultra 3.15.1 - Memory Send Quantity Warning Actions
- Release summary:
    - **Memory Send Warning Actions**: Added interactive "Set quantity to 1" (`composerSendIntentSetBatchToOne`) and "Cancel" (`composerSendIntentCancel`) action buttons to the batch size limit warning dialog when switching to Memory Send mode.
    - **Interactive Warning UX**: Changed warning dialog trigger to manual mode when switching send intent with `batchSize > 1` so that auto-close timeouts do not dismiss the popover while user is interacting.
    - **Internationalization**: Added localized strings across all 9 supported languages (`zh_TW`, `zh_CN`, `en`, `de`, `es`, `fr`, `ja`, `ko`, `ru`).
    - **Test Coverage**: Added Vitest component tests verifying action button rendering, batch size reset, and dialog cancellation logic.

## v3.15.0 - 2026-07-22

- Release title: Nano Banana Ultra 3.15.0 - Gemini 3.6 Flash Text Model Upgrade
- Release summary:
    - **Text LLM Upgrade**: Upgraded all text-related tasks (prompt enhancement, random prompt generation, image-to-prompt analysis, and safety content analysis) to Google's latest `gemini-3.6-flash` model.
    - **Test Suites**: Updated backend integration test assertions to verify `gemini-3.6-flash` request payloads.

## v3.14.1 - 2026-07-11

- Release title: Nano Banana Ultra 3.14.1 - Auto-Ratio Locking & ShowNotification Integration Fix
- Release summary:
    - **Auto-Ratio Locking**: Prevented reference image uploads from triggering auto-ratio toast notifications, log messages, and aspect-ratio updates when settings are locked.
    - **ShowNotification Integration**: Fixed missing `showNotification` prop pass-through in `useComposerSettingsPanelProps` to resolve type warnings inside `App.tsx`.
    - **Test Coverage**: Added Vitest test cases checking that no ratio adjustments or logs are emitted on reference image uploads when the lock is active.

## v3.14.0 - 2026-07-11

- Release title: Nano Banana Ultra 3.14.0 - Global Settings Locking System
- Release summary:
    - **Settings Locking System**: Implemented a glassmorphic Lock Settings toggle switch in the primary settings row next to the styles strip.
    - **Guarded Settings States**: Blocked programmatic/user updates to generation model, aspect ratio, image size, batch size, style, temperature, output format, thinking level, and web search configurations when settings are locked.
    - **Guarded Workflows**: Reference image aspect-ratio adjustments, workspace resets, and viewer/editor snapshot restores respect settings lock status and skip changing locked configuration values.
    - **Locked UI Intercepts**: Clicks on locked panel buttons display a toast warning notification saying _"Settings are locked. Please unlock them first."_ instead of opening the panels.
    - **Full Localization**: Integrated translation keys for English, Traditional Chinese, Simplified Chinese, Japanese, Korean, German, Spanish, French, and Russian.
    - **Test Coverage**: Added Vitest test cases validating lock toggle state and update guard logic.

## v3.13.0 - 2026-07-06

- Release title: Nano Banana Ultra 3.13.0 - Bright Green Paint Mask & Streamlined Prompt Semantics
- Release summary:
    - Replaced the transparent-alpha mask rendering with a solid bright green `(R:0, G:255, B:0)` mask on the submission canvas for both Inpainting (retouch mask pen) and Outpainting (reframe) modes.
    - Updated `buildEditorPrompt` to provide highly concise, direct green-mask instructions to the model, eliminating verbose white-box avoidance prompts.
    - Simplified the Doodle mode prompt to focus on spatial guidance, natural blending, and text label instructions, removing redundant blank-region instructions.
    - Updated Vitest unit tests to verify the condensed green-mask instructions across all editing variations.

## v3.12.0 - 2026-07-06

- Release title: Nano Banana Ultra 3.12.0 - High Thinking Warning & Streaming Loop Circuit Breaker
- Release summary:
    - Implemented a settings warning block inside the advanced parameters card when "High Thinking" is enabled with a "Temperature" setting above 1.0, alerting the user about potential infinite reasoning loops.
    - Implemented an advanced repetitive thought loop circuit breaker that parses the thoughts stream for identical clauses (>= 10 characters repeated 5 or more times) and terminates the generation immediately.
    - Added security nets to prevent freezing: aborting generation if thought characters exceed 12,000 or if the stream duration exceeds 180 seconds without a completed image.
    - Integrated a new `'thinking-loop'` error code to failure mapping logs, ensuring all retry recovery mechanisms are skipped.

## v3.11.0 - 2026-07-02

- Release title: Nano Banana Ultra 3.11.0 - Nano Banana 2 Lite Model Integration & Documentation Split
- Release summary:
    - Added support for the new **Nano Banana 2 Lite** (`gemini-3.1-flash-lite-image`) model in settings, capabilities configuration, translation files, and UI dropdowns. Configured precise model capability limits: 1K (1024px) supported resolution, 14 aspect ratios, up to 14 object references, 0 character references, and thinking levels (minimal/high).
    - Split `README.md` into separate English (`README.md`) and Traditional Chinese (`README.zh-TW.md`) documentation files.

## v3.10.20 - 2026-06-10

- Release title: Nano Banana Ultra 3.10.20 - Stage Selection Sync & Failed Slot Layout Fixes
- Release summary:
    - Fixed an issue where the generated image was not automatically selected and displayed on the stage upon completion due to URL format mismatches during sync state orchestration.
    - Fixed a bug during batch generation (quantity > 1) where failed slots temporarily disappeared from the history panel by calculating the page layout offset (`shift`) based on active (uncommitted) preview tiles instead of the initial batch size.

## v3.10.19 - 2026-06-10

- Release title: Nano Banana Ultra 3.10.19 - Shifted Paginated Slice Layout
- Release summary:
    - Replaced the history panel layout logic with a Shifted Paginated Slice strategy. Active preview tiles occupy slots on the first page, and overflowing completed history items are shifted dynamically to subsequent pages based on the responsive `pageSize` (6 on desktop, 4 on mobile), preventing layout wrapping/height shifts while keeping all history items accessible via pagination during generation.

## v3.10.18 - 2026-06-10

- Release title: Nano Banana Ultra 3.10.18 - Global Backoff and Utility Retries
- Release summary:
    - Fixed an issue in `retryOperation` where the global backoff cooldown lock (`globalRateLimitBackoffUntil`) was bypassed after the final retry attempt failed with a 429 error (since updates were previously constrained inside `retries > 0` branches).
    - Wrapped prompt engineering utilities (`enhancePromptWithGemini`, `generateRandomPrompt`, `generatePromptFromImage`) in `retryOperation` to support automatic transient retry and honor the global rate limit backoff cooldown.

## v3.10.17 - 2026-06-10

- Release title: Nano Banana Ultra 3.10.17 - History Layout Pagination Optimization
- Release summary:
    - Optimized the pagination layout inside `WorkspaceUnifiedHistoryPanel` by removing the preview slot reservation logic. Active generating slots (`previewTiles`) are now displayed inline on the first page alongside completed history entries, preventing completed items from being pushed to the next page and eliminating layout shifts during batch generation.

## v3.10.16 - 2026-06-10

- Release title: Nano Banana Ultra 3.10.16 - Cooperative Global Backoff Lock
- Release summary:
    - Implemented a cooperative global backoff lock in `retryOperation` to throttle and align parallel retry rates. When any slot hits a 429 rate limit, all other slots cooperate by delaying their next execution until the rate limit resets, incorporating a randomized release jitter of `0ms ~ 1000ms` to prevent concurrent thundering herd hits.

## v3.10.15 - 2026-06-10

- Release title: Nano Banana Ultra 3.10.15 - Dynamic 429 Retry Delay
- Release summary:
    - Implemented dynamic retry delay parsing in `retryOperation` for 429 rate limit errors. If the server response specifies a concrete wait time (e.g. "Please retry in X.Xs"), the client waits exactly that duration (plus safety buffer and jitter) instead of forcing a 60-second cooldown, significantly speeding up recovery on fast-reset limits.

## v3.10.14 - 2026-06-10

- Release title: Nano Banana Ultra 3.10.14 - 429 Retry Optimization
- Release summary:
    - Optimized the 429 `RESOURCE_EXHAUSTED` rate limit retry strategy inside `retryOperation` by enforcing a minimum 60-second cooldown delay (plus random jitter) to give API quotas sufficient time to recover under severe rate limiting, aligning with the protective measures in the Lite version.

## v3.10.13 - 2026-06-06

- Release title: Nano Banana Ultra 3.10.13 - Batch Concurrency & Retry Jitter Optimization
- Release summary:
    - Optimized batch image generation for `quantity > 1` by increasing the staggered parallel request delay from `300ms` to `1000ms`, significantly lowering the API concurrency pressure.
    - Introduced a random retry jitter of `0ms ~ 1500ms` and reduced the safety buffer to `600ms` in `retryOperation` for 429/RESOURCE_EXHAUSTED errors to prevent synchronized concurrent retries (thundering herd effect) when multiple slots are throttled.
    - This optimization is introduced to align with the Lite version's rate-limiting measures for Google AI plans (e.g., Google AI Pro or Google AI Ultra subscriptions) in Google AI Studio, rather than paid pay-as-you-go developer APIs.

## v3.10.12 - 2026-06-05

- Release title: Nano Banana Ultra 3.10.12 - Gemini API 429 Retry Robustness
- Release summary:
    - Fixed an issue where Gemini API 429 rate limit exceptions (RESOURCE_EXHAUSTED) containing the word "quota" (e.g. "You exceeded your current quota...") were misclassified as deterministic quota errors and failed to trigger retry loops.
    - Relaxed the deterministic quota detection in `retryOperation` for 429 rate limit errors, implemented regex to parse dynamic retry cooldown time (e.g., "Please retry in X.Xs") from error messages, and extended the maximum retry delay constraint to 60 seconds.
    - This robustness enhancement is introduced to align with the Lite version's rate-limiting measures for Google AI plans (e.g., Google AI Pro or Google AI Ultra subscriptions) in Google AI Studio, rather than paid pay-as-you-go developer APIs.

## v3.10.11 - 2026-06-03

- Release title: Nano Banana Ultra 3.10.11 - LazyHistoryImage Src Warning Fix
- Release summary:
    - Resolved React console warnings and redundant duplicate page requests by passing `undefined` to `img` tags' `src` attributes when URLs are empty or initializing in `LazyHistoryImage.tsx` (`src={imageUrl || undefined}`).

## v3.10.10 - 2026-06-02

- Release title: Nano Banana Ultra 3.10.10 - Compact Snapshot Serialization & Empty Image Src Warning Fix
- Release summary:
    - Ported critical stability and warning fixes from the Lite version to the Full version.
    - Switched workspace snapshot JSON serialization inside `workspacePersistence.ts` to compact format by removing `null, 2` formatting parameter, preventing browser V8 engine Out-Of-Memory/Invalid string length crashes when serializing large base64 image datasets.
    - Resolved empty-string `src=""` console warnings and duplicate page request behaviors on standard HTML `<img>` elements by using `undefined` fallbacks:
        - Updated `GeneratedImage.tsx` (`src={activeImage || undefined}`)
        - Updated `HistoryPanel.tsx` (`src={tile.previewUrl || undefined}`)
        - Updated `ImageEditor.tsx` (`src={initialImageUrl || undefined}`)
        - Updated `ImageUploader.tsx` (`src={displayImage || undefined}`)

## v3.10.9 - 2026-05-31

- Release title: Nano Banana Ultra 3.10.9 - E2E Test Output Isolation & Fragile Backup Mechanism Cleanup
- Release summary:
    - Isolated E2E testing output state by introducing a dedicated `output-test/` directory to prevent E2E runs from polluting the developer's manual workspace.
    - Simplified the testing lifecycle by removing fragile backup and restore setup/teardown logic (`outputStateIsolation.ts`, `globalSetup.ts`, and `globalTeardown.ts`), ensuring workspace recovery works reliably even if tests are aborted.
    - Updated E2E test specs to verify output assets in the correct isolated test folder.
    - Resolved TypeScript compilation errors in `playwright.config.ts` regarding named exports of `defineConfig` for CommonJS/ESM module compatibility.

## v3.10.8 - 2026-05-29

- Release title: Nano Banana Ultra 3.10.8 - Legacy Model Normalization, Compatibility Protection & Extended Test Coverage
- Release summary:
    - Resolved a critical React runtime error (`supportsGoogleSearch` undefined crash) when loading old workspace snapshots containing deprecated preview image models.
    - Added a robust `normalizeSavedImageModel` persistence sanitizer helper to automatically migrate legacy model names to current official ones.
    - Augmented the `MODEL_CAPABILITIES` dictionary with legacy property aliases mapping deprecated strings to current valid capability objects as a dual-layer safeguard.
    - Extended unit test coverage in `workspacePersistence.test.ts` and `promptHelpers.test.ts` to verify legacy model validation, style sensitivity, and forensic visual protocol instructions.

## v3.10.7 - 2026-05-29

- Release title: Nano Banana Ultra 3.10.7 - Official Google Gen AI Model Name Migration
- Release summary:
    - Updated Google Gen AI image generation model names to their official standard names (`gemini-3.1-flash-image` and `gemini-3-pro-image`) across types, UI components, capabilities definition, request configs, test cases, and translations, in alignment with official Google Gen AI specifications.

## v3.10.6 - 2026-05-26

- Release title: Nano Banana Ultra 3.10.6 - Comprehensive TypeScript Type Error Fixes Across Frontend & Backend Plugins
- Release summary:
    - Resolved all remaining compilation errors and warnings to achieve 100% successful type-check (`tsc --noEmit`).
    - Frontend UI & Hooks: Refactored union types, narrowed conditional assignments, corrected component prop types, and updated type definitions in `types.ts`, components (`GeneratedImage.tsx`, `GroundingProvenancePanel.tsx`, `SketchPad.tsx`, `WorkspaceProgressDetailPanel.tsx`, etc.), and hooks.
    - Backend Plugins: Fixed type assertions for image models/sizes in `batchRoutes.ts` and `generateRoutes.ts`, typed response structures utilizing `GroundingMetadata`, resolved stream events in `writeNdjsonEvent`, and prevented closure-bound type narrowing regressions in `batchHelpers.ts`.
    - Testing Environment: Fixed named exports imports (`defineConfig`, `devices`) from `@playwright/test` in `playwright.config.ts`.

## v3.10.5 - 2026-05-26

- Release title: Nano Banana Ultra 3.10.5 - Fullscreen Image Viewer Overflow Fix
- Release summary:
    - Fixed a potential fullscreen image overflow in `WorkspaceViewerOverlay.tsx` by adding `h-full w-full` styling constraints to the image container `div` to ensure layout robustness.

## v3.10.4 - 2026-05-25

- Release title: Nano Banana Ultra 3.10.4 - Lite Feature Synchronization, App.tsx Code Fixes & Comprehensive Test Resolutions
- Release summary:
    - Synchronized key optimizations from the Lite version to ensure robustness. This includes a robust history continuation logic using `history.reduce` based on `createdAt` (independent of array order), and an extended window unload warning to guard draft prompt status and ungenerated reference assets.
    - Wrapped stage generation callbacks with stable hooks in `App.tsx` to prevent downstream `WorkspaceStageViewer` re-renders and optimize UI performance.
    - Fixed 5 critical TypeScript compiler warnings and errors in `App.tsx`, resolving `ResultPart` type narrowing (distinguishing `ResultTextPart` and `ResultImagePart`), `searchEntryPointRenderedContent` argument conversions, `ImageEditor` error bindings (`error?.summary`), and `setGroundingMode` signature mismatch.
    - Fully resolved all TypeScript compile errors and runtime test failures inside the `tests/` directory (including `useGroundingProvenanceView`, `useLegacyWorkspaceSnapshotMigration`, `debugTerminalEvents`, `LazyHistoryImage`, `SketchPad`, `officialConversationRequest`, `queuedBatchRequest`, `useComposerSettingsPanelProps`, `useWorkspaceOverlayAuxiliaryProps`, `QueuedBatchJobsPanel`, and `GroundingProvenancePanel`), achieving a 100% test pass rate with 882/882 tests passing successfully.

## v3.10.3 - 2026-05-25

- Release title: Nano Banana Ultra 3.10.3 - Image to Prompt Forensic Precision & First Switch Language Fix
- Release summary:
    - Enhanced the "Image to Prompt" feature detail resolution by incorporating a strict Visual Forensic Protocol in the system instructions to explicitly extract subject expressions, fabric/surface textures, multi-layer background elements, precise color hues, camera focus, and rendering properties.
    - Micro-adjusted the generation temperature to 0.3, enhanced the user prompt for forensic-level details, and updated the integration test suites.
    - Fixed a language switch bug where the "Image to Prompt" (Image-to-Prompt) tool would still generate English prompts on the first language switch. Wrapped `onImageToPrompt` with an arrow function to ensure it dynamically resolves to the latest handler reference instead of capturing a stale reference.

## v3.10.2 - 2026-05-23

- Release title: Nano Banana Ultra 3.10.2 - Gemini 3.5 Flash Model Upgrade
- Release summary:
    - Gemini model upgraded to 3.5 Flash:
        - upgraded prompt enhancement, random generation, and image-to-prompt routes from the old preview model `gemini-3-flash-preview` to the official `gemini-3.5-flash` model
        - upgraded safety content analysis tool (`identifyBlockKeywords`) to use the official `gemini-3.5-flash` model
        - updated integration test suites and assertions to verify payload structures against the updated `gemini-3.5-flash` model

    - Prompt tools logic enhancements:
        - added missing error toast notification (`showNotification`) inside the `handleSurpriseMe` catch block in the prompt tools hook to align error feedback with other tools
        - de-structured and enhanced the image-to-prompt output: updated `buildImageToPromptInstruction` and route contents to request an unstructured but highly comprehensive pure prompt with absolute forensic precision (describing primary subject details, environmental layers, lighting, color gradient, camera composition, and art medium styles) to eliminate headings that polluted the image generator while capturing maximum visual detail
        - redesigned the random prompt scaffolds into a 3-tier hybrid strategy: completely open-ended random generation, a semi-structured template framework, and an "anti-common-sense" pairing strategy to maximize surprise and variance
        - simplified outbound route content payloads for prompt enhancement and image-to-prompt to remove rules redundancy and prevent system instruction clashes (saving token usage and avoiding hallucination)
        - added style sensitivity rules inside prompt enhancer and random generator system instructions to preserve and enhance non-photorealistic art styles (such as Anime, vector art, watercolor, flat design) instead of injecting realistic photo camera tags (4k lens, cinematic lighting, realistic texture)

## v3.10.1 - 2026-05-21

- Release title: Nano Banana Ultra 3.10.1 - Workspace Reset Terminal Sync Clear
- Release summary:
    - workspace reset terminal sync clear:
        - clearing the workspace now automatically triggers a cleanup of the diagnostics terminal's local event history in localStorage, instead of keeping terminal traces persisted indefinitely
        - a workspace-clear synchronization event now propagates the clear command across active component trees so the terminal UI updates to empty immediately

## v3.10.0 - 2026-05-18

- Release title: Nano Banana Ultra 3.10.0 - Advanced Safety Controls & Grounding-Adjacent Sync
- Release summary:
    - adjustable Gemini safety controls inside Advanced Settings:
        - Ultra now exposes the four officially adjustable Gemini safety categories directly inside the existing Advanced Settings flow instead of keeping those thresholds hardcoded behind the scenes
        - harassment, hate speech, sexually explicit, and dangerous content can each be set to model default, off, block none, block only high, block medium and above, or block low and above through a subtle slider-based panel

    - safety panel regrouped under grounding with one-step batch alignment:
        - the Safety filters card now lives in the right column directly below Grounding mode so the control stays available without becoming a loud primary-surface setting
        - the expanded panel now includes one sync-all slider for aligning all four safety categories in one move, while still keeping individual per-category overrides available underneath

    - shared safety behavior across generation surfaces:
        - the same safety threshold state now persists through the workspace settings draft flow and continues to apply consistently across main generation and prompt-tool request paths instead of splitting into separate hidden contracts
        - saved workspace state and restored sessions keep the selected safety thresholds together with the rest of the composer configuration

## v3.9.0 - 2026-05-18

- Release title: Nano Banana Ultra 3.9.0 - Diagnostics Terminal & Correlated Local API Tracing
- Release summary:
    - hidden diagnostics terminal for workspace debugging:
        - Ultra now includes a hidden diagnostics terminal overlay opened from the top header, with request/response/error/stream/retry/log event capture in one place instead of leaving debugging scattered across browser tools and console output
        - the terminal keeps a local persisted event history with filtering by event kind, source, route, search text, and correlation id, and adds focused JSON inspection plus export/clear actions for session-level troubleshooting

    - broader frontend diagnostic instrumentation across real workspace flows:
        - interactive image generation, prompt tools, retry handling, workspace snapshot persistence, shared queued-batch space persistence, and image file save/load flows now emit structured debug events with redaction-safe summaries instead of exposing raw sensitive payloads
        - existing workflow log messages are now mirrored into the diagnostics terminal, so generation orchestration state can be read alongside transport-level request and response traces

    - backend request-id correlation across local API routes:
        - prompt, batch, workspace, image generation, live-progress streaming, and local image file routes now share one `X-NBU-Debug-Request-ID` correlation contract, echo that id on responses where applicable, and emit structured request/response/error logging through the local API helper layer
        - generate-stream and raw file-response paths now preserve the same correlation through stream open/complete/failure handling and file-backed image reads, making cross-layer tracing possible from the browser terminal all the way through the local backend route owners

## v3.8.1 - 2026-05-18

- Release title: Nano Banana Ultra 3.8.1 - Live Progress Ordering Drift Hardening
- Release summary:
    - live-progress ordering drift hardening:
        - live-progress streaming now continues emitting newly observed thought/result parts when provider chunks partially reorder or replace earlier stream content
        - stream summaries still mark these cases as `unstable-ordering` so Progress does not overclaim fully stable live progress

## v3.8.0 - 2026-05-16

- Release title: Nano Banana Ultra 3.8.0 - Lite Workspace Import Conversion & Local Output Recovery
- Release summary:
    - direct Lite workspace import with embedded image assets:
        - Ultra now accepts Lite workspace exports that embed `assets.savedImages` inside the workspace JSON instead of only handling the shared snapshot wrapper without the real image payloads
        - imported Lite workspace assets are converted before review so the imported workspace can open with usable local image references instead of silently dropping embedded image data

    - local output-file materialization for imported Lite assets:
        - embedded Lite images now save out as separate files inside the local `output/` folder with matching sidecar metadata instead of remaining trapped inside one giant JSON export
        - this conversion covers main generated images, saved thumbnails, embedded thought images, and stage-source assets so imported Lite workspaces can recover the same visual surfaces through the standard file-backed Ultra paths

    - safer repeated imports and truthful review feedback:
        - imported Lite asset filenames now dedupe safely on write instead of risking overwrite collisions when the same workspace is imported more than once
        - the import review now shows a conversion summary for embedded Lite assets, including how many were embedded, converted, renamed, or skipped before replace or merge actions proceed

## v3.7.2 - 2026-05-16

- Release title: Nano Banana Ultra 3.7.2 - Reference Image Persistence During History Viewing
- Release summary:
    - preserved workspace object and character references while viewing history:
        - opening or viewing another history image no longer silently clears the current object and character reference images
        - continue and branch actions from history now keep the current workspace references instead of discarding them through the shared history-selection path

    - explicit reference clearing remains intentional:
        - object and character reference images are removed only through the user-controlled clear-references action, while stage-source clearing and failed-turn state handling keep their existing behavior

## v3.7.1 - 2026-05-16

- Release title: Nano Banana Ultra 3.7.1 - Background Cancel Finalization & Safe Prep Unlock
- Release summary:
    - background finalization after cancel:
        - after canceling a multi-image run, the workspace now transitions into a dedicated finalizing state instead of leaving the whole foreground UI frozen until the canceled batch fully settles and writes completed results
        - the cancel action now hands off cleanly into background finalization while the run owner finishes persistence, history promotion, and cleanup

    - safe prep controls unlock during finalization:
        - while a canceled run is still finalizing, prompt editing and generation settings can now be adjusted immediately so the next idea can be prepared without waiting for all persistence work to finish
        - this early unlock is limited to safe prep surfaces only, keeping the broader generation contract truthful instead of pretending the run has fully ended before history commit is complete

    - history and viewer truthfulness preserved during the finalizing window:
        - fullscreen viewer, history-linked actions, and fresh generation actions remain locked until the completed results are formally written into history, so users cannot interact with half-finalized batch state
        - the composer now shows an explicit `Finalizing cancelled run` state and guidance instead of leaving an active cancel affordance visible after the cancel request has already been accepted

## v3.7.0 - 2026-05-16

- Release title: Nano Banana Ultra 3.7.0 - Per-Slot Preview Unlock, Partial Cancel Commit & Disconnect-Aware Batch Cancel
- Release summary:
    - preview-only unlock for interactive multi-image generation:
        - when a batch is generating, each ready preview tile can now be selected individually and shown on the main stage immediately instead of waiting for the full batch to finish
        - those early ready tiles stay as stage-only previews during generation, so fullscreen viewer and other history-linked actions remain locked until the batch is finalized into real history items

    - truthful partial cancel behavior for multi-image generation:
        - pressing `Cancel` now aborts only unfinished slots while preserving any already completed results, instead of holding the whole batch hostage until every slot resolves
        - completed results now commit cleanly into history after cancel, while canceled unfinished slots no longer surface as misleading failed preview/history entries
        - generation cancel ownership now stays with the generation orchestrator, avoiding premature local unlock races from UI action handlers

    - disconnect-aware backend abort handling:
        - the local generate and generate-stream routes now bind client disconnects to a route-level abort controller, pass that abort signal through the Gemini request config, and stop writing stream/failure payloads after disconnect
        - this keeps canceled or disconnected interactive batch runs from continuing to generate and emit stale late results after the client has already gone away

## v3.6.8 - 2026-05-14

- Release title: Nano Banana Ultra 3.6.8 - Gemini Enum Request Alignment
- Release summary:
    - Gemini request enum alignment for AI Studio and SDK-backed image flows:
        - interactive Gemini image requests now keep app-facing thinking states such as `minimal`, `high`, and `disabled` in product state while converting outbound `thinkingLevel` values to official Gemini enum tokens only at the API boundary
        - disabled thinking now omits `thinkingLevel` from outbound Gemini requests instead of sending a non-existent disabled enum value

    - centralized outbound Gemini request constants:
        - response modalities and permissive safety settings now resolve through one shared Gemini API config helper, keeping outbound `IMAGE` / `TEXT` modalities and existing `BLOCK_NONE` safety behavior consistent across request paths
        - prompt-helper paths continue using the same centralized permissive safety settings contract instead of maintaining duplicate local definitions

    - preserved batch-safe request shaping:
        - queued batch request shaping now continues to exclude interactive-only thinking config while preserving the existing batch-safe image, modality, temperature, and safety-setting behavior

## v3.6.7 - 2026-05-06

- Release title: Nano Banana Ultra 3.6.7 - Precise Workflow Labels, Status Copy Refresh & Deterministic Saved Filenames
- Release summary:
    - precise workflow label normalization across runtime surfaces:
        - generation mode handling now resolves through one shared normalization helper instead of repeated local `includes(...)` checks, so text-to-image, reference-image generation, follow-up edit, editor edit, retouch, and reframe all map through one canonical runtime contract
        - generated-image cards, queued batch panels, provenance surfaces, import-review summaries, workspace generation context, and provenance continuation logic now use the same workflow semantics and localized label resolution instead of mixing fragile English substring checks with hard-coded fallback text

    - broader workflow-label localization parity:
        - maintained locale dictionaries now include dedicated precise workflow keys for `Text to Image`, `Reference Image Generation`, and `Editor Re-render`, so the product no longer falls back to older short labels or English-only wording on those workflow surfaces
        - queued batch and viewer-facing workflow readback now consistently show the newer precise workflow naming family, including localized editor rerender wording and the new reference-image generation label instead of older mixed `Img2Img`-style shells

    - refreshed shell branding and runtime status copy:
        - the fixed workspace footer now reads `Powered by Gemini AI`, matching the updated product branding instead of the older Gemini footer wording
        - header health chips now use the shorter `Server` and `API Key` naming family across maintained locales instead of the older `Local API` and `Gemini Key` labels, while preserving the existing translation-driven runtime path

    - deterministic model-aligned saved filename contract:
        - interactive generation and queued batch import now save primary images with one explicit filename-stem helper using `{modelId}_{yyyyMMdd-HHmmss}_{slotNumber}-{shortId}_{workflowSlug}`, so saved filenames align with the actual model id and workflow instead of older prefix-plus-random naming
        - workflow slugs now stay stable and ASCII-safe through the saved filename contract, with canonical values such as `txt2img`, `ref2img`, `followup`, `editor-edit`, `editor-retouch`, and `editor-reframe`
        - result-part images now derive from the same saved primary basename when available, and newly generated thumbnails continue following the saved primary basename through the `-thumbnail` suffix instead of drifting onto unrelated stems

## v3.6.6 - 2026-04-23

- Release title: Nano Banana Ultra 3.6.6 - Stage-Image Wording Parity, Locked Reference Ratio Priority & Visible Ratio-Switch Feedback
- Release summary:
    - unified stage-image wording across maintained locales:
        - stage follow-up actions now consistently use the newer `stage image` naming family instead of older mixed `this image` wording, so continue, queue, source labels, and follow-up-source surfaces all describe the active stage source with one product vocabulary
        - maintained locale dictionaries now keep the same stage-image wording contract across action buttons, queue actions, source badges, and follow-up metadata instead of mixing older literal or context-specific variants

    - locked leading-reference aspect-ratio policy:
        - automatic aspect-ratio selection now derives from the leading ordered reference asset rather than loosely from uploaded-reference lists, so the active ratio always follows the reference that actually owns the front position in the workspace
        - uploaded reference images still pick the nearest supported output ratio from their real image dimensions, while a saved sketch reference now carries its own ratio metadata and can drive composer ratio selection directly without being reinterpreted through image probing

    - sketch-first reference priority and stable slot behavior:
        - when a sketch reference is added, it now stays pinned at the front of the reference list and takes precedence over later uploaded references for automatic ratio control
        - if reference capacity is already full, adding a front-priority sketch now removes the trailing existing reference instead of displacing the sketch, keeping the sketch as the first active reference under the fixed ordering policy
        - sketch-derived ratio context now survives workspace persistence paths so restored workspaces keep the same sketch-priority ratio behavior instead of losing that state after save or reopen

    - truthful ratio-switch notifications:
        - whenever automatic ratio selection changes the composer to a different supported ratio, the workspace now shows a toast announcing the new `X:Y` value so the switch is visible instead of silent
        - ratio-change notifications and related workspace logs now fire only on real ratio changes, avoiding repeated noise when the leading reference updates but resolves to the same effective aspect ratio

## v3.6.5 - 2026-04-22

- Release title: Nano Banana Ultra 3.6.5 - Grouped Queue Tracking, Localized Runtime Labels & Cleaner Detail Navigation
- Release summary:
    - grouped queued-batch submission tracking:
        - queued quantity now fans out into separate official batch jobs instead of one multi-request child payload, and the queued-jobs panel regroups those sibling jobs under one submission card with per-item numbering, grouped status chips, and clearer import/open cleanup flows
        - restored queue space now keeps only submission-group-aware batch records, so older legacy queue entries that cannot round-trip through the grouped tracking model no longer come back as misleading import-ready jobs

    - broader runtime localization parity:
        - output format, thinking level, grounding mode, aspect-ratio labels, and temperature readback now resolve through translation-backed runtime labels across advanced settings, shared controls, viewer metadata, provenance details, and picker/tooltips instead of mixing localized shells with hard-coded English control text
        - maintained locale dictionaries now carry matching runtime wording for queue launchers, queue actions, queued-result badges, import-review execution labels, and advanced-settings summaries so the shell reads as one coherent localized product surface

    - cleaner support and reset guidance surfaces:
        - the Progress and Support detail views now open directly from the top launcher rail without the older in-modal tab chip switcher, keeping those support surfaces as single-purpose detail entries instead of one shared tabbed header
        - Clear Workspace guidance now tells the truth about what resets locally versus what stays available in the shared queued-batch space, and recommends exporting the workspace before destructive reset

    - all-locale queue wording cleanup:
        - queue stage, reference-driven, prompt-only, and follow-up wording was rewritten across maintained locales so queued actions consistently distinguish fresh batch submission from stage-image continuation instead of reusing older mixed or overly literal phrasing
        - history and imported-result surfaces now use the newer queued-result naming family, aligning the queue launcher, queued jobs panel, and restored-result badges under the same product vocabulary

    - prompt textarea lane refinement:
        - the main prompt textarea now keeps its native scrollbar in a dedicated lane between typed content and the inline clear / Enter-behavior controls instead of leaving the scrollbar pinned to the far-right edge of the whole prompt card
        - the inline clear button and vertical Enter toggle now share one local right-side spacing contract, so both controls shift right together while staying aligned with the textarea reserve width

## v3.6.4 - 2026-04-21

- Release title: Nano Banana Ultra 3.6.4 - Canonical Empty-Workspace Baseline, Queue Truth & Composer Shell Refinement
- Release summary:
    - canonical empty-workspace baseline:
        - fresh workspace load and `Clear Workspace` now resolve through one explicit empty-workspace composer baseline, keeping `Nano Banana 2`, `1:1`, `2K`, `1x`, `Images only`, `1.0`, `Minimal`, and `Grounding Off` aligned as the shared reset/start point

    - finer temperature control:
        - advanced settings temperature slider and numeric input now move in `0.05` increments instead of `0.1`, allowing narrower generation tuning without forcing a full tenth-step jump
        - temperature values now stay on one shared `0.05` contract across settings edits, viewer-applied settings, restored workspaces, generated metadata, and request assembly instead of drifting between different paths

    - more truthful temperature readback across surfaces:
        - advanced settings, composer summaries, shared controls, and viewer metadata now all render temperature with one decimal when exact and two decimals only when needed
        - values such as `1.05` now reopen, summarize, and round-trip as `1.05` instead of being flattened to `1.1`

    - truthful fresh-vs-follow-up generation and queue semantics:
        - `Generate` now stays a fresh prompt-driven action even when a stage image is visible, instead of silently switching into staged-image continuation behavior
        - `Continue with this image` is now the dedicated stage-image follow-up path, and queued submission mirrors the same split through `Queue` and `Queue with this image`
        - queue mode wording now tells the truth when a staged image is being ignored for a fresh queued generate, while reference-backed requests still surface as image-conditioned or mixed-mode flows where applicable

    - unified queue actions and top-shell queue ownership:
        - queue submit actions now sit directly with the main generate actions inside the composer action card instead of reading as a separate footer-owned workflow
        - queued submit wording was shortened to the final `Queue` and `Queue with this image` action labels, matching the fresh-vs-follow-up split and the main generate action pattern
        - the standalone queue-status entry moved out of the composer footer and into the desktop top launcher rail beside `Progress` and `Support`, so queued batch details now open from one shared shell-owned entry point

    - compact inline Enter behavior control:
        - the Enter behavior control now lives inside the prompt textarea as a compact vertical toggle instead of an external action strip
        - the selected thumb now stays visually aligned with the real send/newline mode instead of drifting out of sync with the active behavior
        - maintained locale dictionaries now use fixed two-line Enter labels so the compact toggle width stays stable across languages instead of relying on natural wrapping heuristics
        - prompt safe-area spacing around the inline Enter toggle and clear button was tightened so the bottom and right text clearance better match the top inset

    - desktop shell and reset-flow polish:
        - the desktop top shell now uses a `40/60` split between the main header bar and the launcher rail, and the right rail renders equal-width `Progress`, `Support`, and `Queue` launchers
        - `Clear Workspace` confirmation now opens through the app-level overlay stack instead of an inline history-panel overlay, so the reset dialog presents as one top-layer modal over the workspace shell

## v3.6.3 - 2026-04-20

- Release title: Nano Banana Ultra 3.6.3 - Leaner Shell Ownership, Narrower Settings Surfaces & On-Demand Detail Panels
- Release summary:
    - leaner workspace shell ownership:
        - editor entry state, batch preview and progress state, detail-modal state, queued-batch detail state, and floating shell control ownership now live behind dedicated workspace shell hooks instead of being scattered inline across the main app surface
        - Progress, Sources, and viewer-provenance state now derive through dedicated shell paths, keeping active detail views, restored workspaces, and archived-turn support flows aligned through one shared ownership model

    - narrower settings and picker surfaces:
        - generation settings, advanced settings, and picker-sheet flows now consume surface-specific contracts instead of inheriting older wide compatibility prop sets from the full composer toolbar path
        - advanced settings now runs on an explicit minimal settings contract, while the composer, picker, editor, and stage surfaces no longer carry stale props that had stopped affecting runtime behavior

    - on-demand detail panels:
        - Progress, Sources, Versions, and Queued Batch Jobs detail panels now load only when their detail surface opens instead of being bundled into the initial workspace shell payload
        - the initial workspace shell stays lighter while preserving the same detail modal and support-surface workflows after open

    - dead shell residue removal:
        - removed leftover no-longer-shipped workspace wording and stale shell traces tied to retired prompt-history, template, old header-counter, and obsolete stage-context paths
        - shared controls, viewer, generated-image, editor, and import-review paths now expose only the runtime inputs that still belong to the current product surface

## v3.6.2 - 2026-04-19

- Release title: Nano Banana Ultra 3.6.2 - File-Backed Batch Source, Response-File Import Readiness & Queue Continuation Policy
- Release summary:
    - file-backed official batch transport:
        - queued batch creation now uploads queue input images through the File API, writes newline-delimited batch request manifests, uploads that manifest as a reusable file resource, and creates official batch jobs from that uploaded source instead of relying on inline request arrays
        - queued batch request assembly now uses a dedicated manifest-normalization path, preserving queue-supported image settings while removing interactive-only controls that do not belong in the official image batch manifest shape

    - response-file import readiness and failure truth:
        - queued batch import now supports response-file-backed jobs, so completed batches can be imported from downloaded JSONL result payloads rather than depending only on inline response bodies
        - queued job readiness now tracks whether a batch has any importable payload, including downloaded response files, so `no payload` and `extraction failure` remain separate product states instead of collapsing into one generic import outcome
        - queued batch finish reasons now surface as readable humanized detail instead of collapsing into generic fallback wording when the provider returns a concrete non-neutral finish reason

    - queued job continuation policy:
        - Independent send can queue both composer stage-image submissions and queued editor edits as standalone batch jobs without implying official memory continuation
        - Memory send can queue only from a fresh new-conversation state, while editor queue stays hidden in memory mode instead of appearing as a supported continuation path

## v3.6.1 - 2026-04-19

- Release title: Nano Banana Ultra 3.6.1 - Viewer Settings Apply, Stable Viewer Context & Truthful Viewer Metadata
- Release summary:
    - viewer settings reuse from history:
        - added `Apply Settings to Composer` in the viewer so a viewed history item can send its generation settings back to the composer without replacing the current prompt
        - viewer-applied settings now respect the viewed model’s supported controls, so unsupported ratios, sizes, thinking modes, and grounding options fall back to valid composer state instead of surfacing mismatched values

    - calmer viewer browsing flow:
        - browsing different history items inside the viewer no longer immediately changes branch source, continue source, or other lineage-linked workspace context
        - the viewed item stays as a preview until the viewer closes or the user applies something back to the main workspace

    - cleaner workspace history after clear:
        - `Clear Workspace` no longer leaves behind empty history cards that have no real prompt or image content
        - restore and history views now ignore those ghost entries while keeping legitimate placeholders that still contain meaningful state

    - more truthful viewer metadata:
        - saved history items and reopened viewer entries now show settings and metadata that match what the selected model could actually honor
        - models that do not support requested size or certain advanced options no longer reopen with stale or misleading values in the viewer
        - requested size and actual output size are now treated separately in the viewer, so reopened items do not imply unsupported requested settings

    - clearer prompt tool failure feedback:
        - `Auto Rewrite` and `Image to Prompt` now show an immediate localized failure toast on the main workspace surface when the helper request fails
        - invalid image input still uses its dedicated validation toast instead of stacking an extra generic failure message

## v3.6.0 - 2026-04-18

- Release title: Nano Banana Ultra 3.6.0 - Independent Batch Space, Truthful Queue Import State & Clearer Queue Action Naming
- Release summary:
    - independent queued-batch space and persistence:
        - queued batch jobs now live in their own app-level batch space instead of being stored as part of the current workspace snapshot, so switching workspaces, restoring snapshots, and resetting a workspace no longer makes queued jobs appear to belong to one workspace
        - added a dedicated queued-batch persistence contract with its own local storage key and shared backup route, allowing tracked jobs to survive reloads and workspace changes without reintroducing workspace ownership
        - workspace snapshot save, restore, import, export, and reset flows now treat queued jobs as external shared state rather than as workspace content
        - legacy workspace snapshots that still carried queued jobs are now normalized into the dedicated batch-space model instead of preserving the older coupled ownership pattern

    - truthful queued-batch import and recovery semantics:
        - removed the older recent-job recovery model and the extra queue-list backend route, so the product no longer implies that queued jobs can be rediscovered from workspace-local context after the fact
        - queued-batch import, open-imported-results, and related action truth now derive from imported history in the currently active workspace instead of relying on a cross-workspace imported flag such as `importedAt`
        - completed queued jobs remain in the dedicated batch space after import, while workspace-local affordances such as reopening imported results stay scoped to the workspace that actually imported them
        - queued job normalization, polling state, and import-ready logic now reflect the shared batch-space contract consistently across runtime persistence, restore flows, and queued-job utilities

    - clearer queue action naming:
        - renamed the queue submit action to `Send to Queue` while keeping the status surface titled `Queued Batch Jobs`, making the submit action and the queue-status entry clearly distinct
        - aligned queue helper copy and accessibility labeling with the submit-vs-status split, and propagated the same submit wording to other queue-submit surfaces such as the editor

    - reset and restore alignment for shared batch space:
        - reset workspace now clears workspace-local snapshot state immediately while intentionally preserving the shared queued-batch space, so reset no longer implies that batch-space jobs are part of the workspace being cleared
        - workspace snapshot persistence now writes the empty local workspace state eagerly during reset, preventing stale prompt or history state from surviving into a fresh reload while the shared queued-batch space remains available

    - localized queue wording and queue-state UI alignment:
        - updated maintained locale dictionaries so the new queue submit wording and related queue terminology stay consistent outside English
        - refreshed queue-related component, translation, and restore-flow contracts to match the dedicated batch-space model and the clearer queue action naming

## v3.5.8 - 2026-04-18

- Release title: Nano Banana Ultra 3.5.8 - Localized Failure Surfaces & Adaptive Compact Composer Layout
- Release summary:
    - localized stage and failure surfaces:
        - failed stage messages, reopened failed history turns, queued batch import errors, and related failure notices now all render through one shared canonical failure formatter, so visible error copy stays aligned with the current UI language instead of leaking raw provider wording or mixed-language fallback text
        - restored and already-saved failed history items now rebuild canonical failure metadata from legacy stored error text plus persisted response hints, so older workspace snapshots can relocalize correctly after reopen instead of freezing previously saved language output
        - dynamic failure values such as policy block reasons, finish reasons, and blocked safety categories now resolve through maintained locale dictionaries rather than surfacing raw enum tokens like `IMAGE_SAFETY` or `PROHIBITED_CONTENT` directly to users
        - stage error state now preserves both raw failure context and localized display state separately, allowing the active stage failure message to refresh cleanly when the UI language changes or when a failed history item is reopened onto the stage

    - always-open composer tools on non-desktop layouts:
        - removed the outer composer Image Tools collapse on non-desktop layouts so the tool surface is visible immediately instead of requiring an extra expand step before use
        - removed the outer composer Advanced settings collapse on non-desktop layouts so the advanced-settings entry point stays directly available in compact composer flows
        - kept References as its own separate inner toggle so compact layouts still avoid forcing the full reference uploader open by default

    - image-tools layout now adapts to the composer slot position:
        - when Image Tools is stacked above the instruction textarea, the Image Tools body now switches to a two-column layout with Upload Image To Repaint and Repaint Current Image on the left and Draw Reference Sketch plus References on the right
        - when Image Tools sits to the left of the instruction textarea in the side-by-side composer layout, the Image Tools body stays in the original single-column stack instead of adopting the two-column grouping

## v3.5.7 - 2026-04-17

- Release title: Nano Banana Ultra 3.5.7 - Queued Batch Import Detail, Safer Queue Profile & Clearer Queue Cards
- Release summary:
    - queued-batch import detail and restore persistence:
        - queued batch jobs now keep structured per-result import issues instead of only collapsing all-failed imports into one summary string, so different failures inside the same batch can stay visible after import attempts
        - the queued jobs panel now renders those indexed import issue lines directly on the job card, making mixed outcomes such as no-image, text-only, and timeout-style failures readable without opening local storage or dev tools
        - queued batch import issue detail is now preserved through workspace snapshot persistence and restore, so reopened workspaces keep the same failed-import context on tracked queue cards

    - queue-only safer request profile:
        - queued batch submission now normalizes to an image-only batch profile instead of inheriting interactive text-plus-image output settings, reducing cases where queued jobs complete without importable image bytes
        - queued batch submission now explicitly disables returned thoughts for the queue path while leaving normal interactive generation behavior unchanged
        - the queue-mode tooltip wording now states that queued jobs use image-only output and do not request returned thoughts, so the queue action no longer silently differs from the currently visible interactive advanced settings

    - authoritative queued-job counts and visible batch resource names:
        - recovered and refreshed queued jobs now correct stale local request counts using authoritative remote batch data, including inline response counts when Gemini omits `batchStats.requestCount`
        - queued batch import also corrects stale request counts from the returned import result length when the provider still does not send batch request counts, keeping imported history sidecar metadata aligned with the real batch size
        - queued job cards now display the authoritative request count instead of relying only on the older local seed count, fixing recovered jobs that previously stayed stuck at `1 request(s)`
        - queued job cards now show the raw `batches/...` resource name directly on the card, so remote batch lookup and re-import troubleshooting no longer depend on local storage inspection

## v3.5.6 - 2026-04-17

- Release title: Nano Banana Ultra 3.5.6 - Failed Thought Rediscovery, Progress Failure Cues, App-Scoped Vitest Contracts & Style-First Prompt Recipes
- Release summary:
    - Progress-only failed thought rediscovery:
        - kept failed-generation thinking review inside the existing Progress path rather than broadening failed entry points into the main viewer, filmstrip, or versions surfaces
        - broadened archived Progress derivation so thought-bearing failed turns from full workspace history are merged into the archived Progress navigator, allowing failed thought text and thought images to be reopened even when the failed turn is no longer the active history selection
        - preserved selected Progress entry precedence during dedupe so explicitly reopened failed turns continue to surface their own persisted thought artifacts instead of being replaced by success-first branch summaries
        - added a small failed status chip in the archived Progress navigator and selected detail header, making failed thought streams recognizable without introducing extra CTA surfaces elsewhere in the workspace
        - kept the Progress support-rail signal active when archived failed thought artifacts exist, so persisted failed thinking remains discoverable through Progress after generation failure

    - app-scoped Vitest entry contracts:
        - added a dedicated `vitest.config.ts` at the app root so unit-test discovery, test-directory boundaries, and project alias resolution now live in one explicit project-scoped contract instead of being inferred from whichever working directory launched Vitest
        - updated the supported unit-test runners to point explicitly at that app-scoped Vitest config, including the repo wrappers and VS Code launch entries, so project-local testing stays anchored to `App-Nano_Banana_Ultra` while the parent workspace can still keep shared task and launch surfaces
        - kept `vitest` and `jsdom` isolated inside `dev-environment/` while making the supported `npm run test -- ...` and wrapper-driven unit-test paths resolve through the project contract instead of depending on bare `npx vitest` behavior or root-level dev dependencies

    - style-first prompt recipes and cross-path style consistency:
        - replaced the older suffix-only style prompt assembly with a shared style-first prompt builder so selected styles are now front-loaded as the governing visual treatment instead of being appended as trailing descriptor noise after long user prompts
        - changed the final image prompt structure to separate selected style, style directive, style anchors, and subject-scene intent, making prompt-heavy requests keep the chosen style dominant while still preserving the user's requested content and composition intent
        - applied that shared style prompt builder across interactive single-image generation, live-progress streaming requests, and queued batch submission so style behavior no longer diverges between those request paths
        - added a stronger per-style prompt directive for every active style in the central style registry, giving each style an explicit high-level rendering instruction in addition to its existing anchor descriptors so related styles can separate more clearly
        - upgraded style-transfer fallback prompts to use the same selected-style, directive, and anchor structure, so reference-image style transfer and style-only fallback requests now speak the same stronger prompt language as normal image generation
        - preserved existing style ids, labels, and normalization behavior while strengthening only the prompt contract, so stored style selections remain compatible with the current workspace, history, and sidecar metadata flows

## v3.5.5 - 2026-04-16

- Release title: Nano Banana Ultra 3.5.5 - Response Removal, Live Progress Streaming, Failure Persistence, Fan-Out & Capability Probe
- Release summary:
    - response-surface removal and Progress-first support flow:
        - removed the remaining user-facing `Response` surface from the top support rail, support-detail modal flow, and viewer overlay so the workspace support model now stays focused on `Progress` and `Sources`
        - removed the viewer-side standalone result-text presentation because the current image-generation paths do not reliably produce a separate user-facing text result worth keeping as a primary surface
        - preserved ordered provider result artifacts end to end through a shared `resultParts` contract that distinguishes thought text, output text, thought images, and output images instead of flattening everything into one generic text field
        - changed Progress to render chronological thought artifacts from those structured result parts, so persisted and reopened turns can show mixed thought text plus thought images in the same ordered stream
        - widened the desktop Progress detail modal so the thinking surface can support a broader two-column reading layout without changing the Sources modal width
        - replaced the older mixed Progress / Workflow / latest-thought / all-thought stack with a clearer structure that keeps only a compact Progress summary plus Workflow summary at the top and moves detailed reading into a dedicated master-detail body
        - split Progress navigation into separate live-slot and archived-turn sections, so active multi-image thought streams no longer compete visually with archived history in one flattened list
        - changed the selected-detail side to show one chosen live slot or archived turn at a time, including prompt preview, chronological thought text and thought images, and lightweight status cues for live state
        - changed default Progress selection to prefer the first live slot while generation is active and otherwise fall back to the newest archived thought entry, while still preserving manual user selection until that entry disappears

    - real-time live progress transport and truthful Progress activation:
        - added a dedicated `/api/images/generate-stream` NDJSON route for eligible interactive image requests so thought parts can arrive incrementally before the final image completes instead of only appearing after the full response finishes
        - changed the client generation service to prefer the live stream path for eligible single-image interactive requests and fall back to the existing blocking route only when the stream path is unavailable before any live event arrives
        - added App-level transient live-progress session state so in-flight streamed thought parts are merged directly into the Progress surface while generation is active rather than waiting for final history persistence
        - tightened the Progress signal so it lights up only when real thought artifacts exist, instead of activating merely because generation is currently running
        - added live-progress truthfulness tracking around transport-opened state, ordering stability, visible pre-completion thought artifacts, hidden thought-signature presence, and final-render arrival so the app can distinguish true live thought progress from weaker or misleading provider behaviors

    - failure persistence, multi-slot fan-out, and selected failed-item visibility:
        - changed streamed failure handling so stable pre-failure thought artifacts are merged back into failed partial responses when the provider emits visible thought parts but never produces a final image, preventing those failure-side process artifacts from disappearing at completion time
        - extended live-progress events with slot and batch-session metadata so interactive multi-image requests can be tracked as independent slot streams without introducing a separate transport contract
        - moved eligible `interactive-batch-variants` image generation onto a bounded per-slot fan-out path, letting multi-image interactive runs expose live slot progress instead of staying locked behind one shared blocking batch request
        - changed App live-progress state to track slot-scoped batch sessions and render active slot progress in parallel panels inside `Progress`, replacing the earlier merged multi-slot feed with independently readable per-slot streams
        - preserved failed history-turn artifacts through reopen and selection flows, so stored `thoughts` and `resultParts` survive failed-stage transitions instead of being cleared when the failed item becomes the active selection
        - changed archived Progress derivation to prioritize the explicitly selected history item, including failed turns, ahead of successful branch summaries so selecting a failed item now surfaces its own persisted thought text and thought images after completion or restore

    - explicit capability gate and live acceptance matrix:
        - introduced a dedicated live-progress capability matrix keyed by model, execution mode, output format, thinking level, and `includeThoughts`, replacing the looser earlier assumption that any streaming-capable path should surface live Progress
        - restricted live-progress eligibility to truthful interactive paths such as batch-size-1 `single-turn` and `chat-continuation` requests with visible-thought support enabled, while keeping unsupported paths out of the live Progress contract
        - added a `/api/images/live-progress-probe` route so finer-grained capability cells can be exercised against real provider behavior instead of relying only on static capability tables
        - aligned the shipped runtime truth so excluded model paths, including current `gemini-2.5-flash-image` live-thought cases, stay outside the live Progress acceptance contract even if other image generation flows remain available

    - repo-tracked dev environment and app-scoped workspace execution:
        - moved Vitest, Playwright, jsdom, and Prettier into a dedicated `dev-environment/` manifest with its own lockfile so the root product manifest stays limited to runtime, UI, and build dependencies
        - added repo-local install, test, e2e, format, and SDK-search wrappers so local tooling no longer depends on hard-coded VS Code internal tool paths
        - hardened app-scoped execution by pinning `cwd` to `App-Nano_Banana_Ultra`, preventing tests and generated output from drifting outside the app directory
        - promoted `tests/`, `e2e/`, and `playwright.config.ts` from local-only assets to tracked repository contracts so clean clones receive the same verification surface already implied by the tracked dev-environment manifest and wrapper scripts
        - kept generated artifacts such as `output/`, `coverage/`, `test-results/`, and `playwright-report/` ignored, so the repository continues to track source and contracts rather than local runtime byproducts
        - reserved `tests-local/`, `e2e-local/`, and `playwright.local.config.ts` as ignored scratch space for personal experiments and one-off debug flows instead of mixing them into the shared test surface

## v3.5.4 - 2026-04-15

- Release title: Nano Banana Ultra 3.5.4 - Interactive Failure Truthfulness, Structured-Output Removal & Explicit Finish-Reason Handling
- Release summary:
    - interactive failure truthfulness and localized error rendering:
        - unified interactive image failure classification around the shared `utils/generationFailure.ts` helper so the live generate route, failed-stage rendering, failed-history reopen flows, and batch-import parity all read from the same canonical failure contract instead of mixing raw strings with local fallback rewrites
        - expanded `/api/images/generate` failure payloads so the frontend now receives structured failure metadata including failure code, finish reason, prompt-block reason, extraction issue, and blocked safety categories rather than having to infer stage copy from generic error strings alone
        - changed failed stage and reopened failed history items to render localized summary-plus-detail error states, keeping the canonical failure metadata intact while removing the older reliance on opaque backend English error text as the primary user-facing message
        - added explicit image-model safety handling for finish reasons such as `IMAGE_SAFETY`, `IMAGE_PROHIBITED_CONTENT`, `BLOCKLIST`, and `PROHIBITED_CONTENT`, so blocked image generations now surface as safety-filter failures instead of falling through to generic no-image or missing-parts messaging
        - replaced the earlier `server received an incomplete model response` wording with neutral insufficient-signal copy when the provider returns too little evidence to identify a trustworthy cause, while still preserving technical extraction detail such as missing candidates or missing content parts
        - when one result in the same interactive batch is explicitly safety-blocked and another result remains ambiguous, the ambiguous failed item can now carry a UI-only contextual note that it may have been suppressed for the same reason without rewriting its canonical failure classification
        - adjusted failure classification so explicit non-neutral finish reasons such as `IMAGE_OTHER` now take precedence over structural extraction fallbacks like `missing-parts`, allowing those cases to surface as truthful `no image data` failures with the returned finish reason instead of being collapsed into the generic insufficient-signal path
        - preserved extraction diagnostics alongside those finish-reason-driven failures so product surfaces and future debugging can still inspect whether the provider returned missing candidates, missing parts, or other partial response shapes without losing the higher-signal finish reason
        - separated visible text content from internal thought-summary content inside the shared failure helper, so thought-only no-image responses no longer collapse into the misleading `text-only` failure path
        - thought-summary-only failures now surface through the broader `no image data` path with explicit detail that only thought summaries were returned, which better matches the live provider payloads observed during structured-output research

    - structured-output verification and shipped runtime removal:
        - added a real-provider structured-output matrix harness covering `gemini-3-pro-image-preview`, `gemini-2.5-flash-image`, schema transport, and prompt-instruction control paths, so the product no longer relies on docs-only capability assumptions for image-model structured outputs
        - disabled app-facing structured-output generation on the current image-model paths after live verification showed that `gemini-3-pro-image-preview` falls into `STOP` plus no-image thought-only responses on schema requests and `gemini-2.5-flash-image` rejects schema transport with `JSON mode is not enabled for this model`
        - treated prompt-instruction transport as research evidence only rather than a shippable fallback, because it was not reliable enough to preserve the product contract of trustworthy structured JSON returned alongside image generation
        - removed structured-output request transport, schema plumbing, structured-data parsing, viewer and response rendering, advanced-settings controls, and reuse actions from the active product surface instead of keeping a partial legacy compatibility path
        - preserved the image-to-prompt flow while simplifying results to plain response text and failure metadata, so the workspace no longer advertises or renders structured-output behavior anywhere in the active runtime

    - small UI polish:
        - the main composer style strip now renders `Style: None` with muted neutral styling instead of the active fuchsia accent, so unset style state appears visually distinct from active style selections
        - tightened the Enter behavior toggle in the generate card so it uses less space on both desktop and mobile while preserving the same two-state vertical interaction

    - product-repo surface alignment:
        - clarified in the official README that the formally tracked repo surface is limited to product runtime, UI, and build concerns, while local-only development assets such as `docs/`, `tests/`, `e2e/`, Playwright config, and Prettier config remain outside the published repo contract
        - removed tracked test, e2e, and formatter scripts from `package.json` and dropped the Vite test block so the shipped repo entry points no longer advertise local-only tooling that is intentionally excluded from the formal product repo surface

## v3.5.3 - 2026-04-14

- Release title: Nano Banana Ultra 3.5.3 - Unified Generate Bar, Primary Enter Routing & Composer Enter Copy Refresh
- Release summary:
    - unified composer generate bar and embedded Enter control:
        - rebuilt the composer bottom action area into one full-width generate surface instead of the earlier split layout, so the primary generate controls now read as one continuous action bar across the composer width
        - moved the Enter behavior control into the far right of that same generate surface and restyled it as a vertical two-state toggle, aligning it more closely with the existing send-intent toggle language while keeping the interaction dedicated to keyboard behavior
        - tightened the selected Enter toggle geometry so the active top or bottom state now follows the outer control corners instead of reading as a smaller inset pill

    - Enter now follows the visible primary generate action:
        - pressing Enter in the composer now always routes through the same primary CTA logic shown on screen instead of bypassing it, so keyboard submit stays aligned with the current action state
        - when no stage image is active, Enter triggers the main `Generate` action; when a stage image is active, Enter triggers the staged-image primary action instead of falling back to a fresh-generate path

    - composer Enter wording refresh across maintained locales:
        - updated the Enter behavior labels from the older short chip wording to the clearer `Press Enter to Send` and `Press Enter for New Line` phrasing
        - propagated the same wording intent across the maintained localized composer dictionaries so the refreshed Enter behavior copy stays consistent outside English

    - style hard migration and selector cleanup:
        - promoted `Vintage Polaroid` to the broader canonical style `Vintage Instant Photo` and promoted `Comic Book` to `Comic Illustration`, so new state now writes the updated style ids while restored legacy workspace snapshots, history items, queued jobs, and saved sidecar metadata are upgraded into the new canonical names automatically
        - moved style icon rendering onto shared registry-driven icon ids instead of keeping one large style-name switch inside the selector, which keeps the category browser unchanged while making future style maintenance and additions less repetitive
        - tightened the rewritten style descriptors so broad styles stay reusable without locking the output into overly specific scene assumptions, especially across `Vintage Instant Photo`, `Comic Illustration`, `Cyberpunk`, `Vaporwave`, `Fantasy Art`, `Graffiti`, `Neon`, `Doodle`, and `Miniature`
        - added maintained-locale labels for the new canonical style names so the renamed styles stay consistent across the supported UI dictionaries

    - art style category chip wrapping:
        - the Art Style theme/category chips in the styles sheet now wrap onto additional lines instead of staying in one horizontally scrolling strip, so the category bar remains inside the sheet width on narrower layouts
        - category chips now allow longer localized labels to break within the button when needed, preventing the category row from overflowing its container or showing a horizontal scrollbar

    - shared-controls surface simplification and no-style contract:
        - the floating shared-controls card now places the `Shared` badge and `Settings` title on a single header row, removes the old standalone summary strip, and turns the action area into a vertical stack of buttons with their own embedded summary chips
        - full shared-controls surfaces now expose only Prompt, Generation Settings, Advanced settings, and References, while sketch surfaces stay limited to Model and Ratio, removing Styles from the shared-controls surface model entirely
        - any generate or follow-up action triggered while a shared-controls surface is open now uses an effective style of `None`, so surface-local editor and sketch workflows no longer inherit the main page style even though the main composer still keeps the user’s saved style selection

## v3.5.2 - 2026-04-13

- Release title: Nano Banana Ultra 3.5.2 - Editor Entry Performance, Final-Frame Editor Contract, Shared Settings Parity & Viewer Contrast Polish
- Release summary:
    - editor entry preparation and large-image responsiveness:
        - large sources now complete any required 4K editor preparation before the editor canvas mounts, preventing the earlier duplicate mount-time re-encode and the second visible stall when entering the editor with oversized images
        - oversized upload and stage-based editor sources now follow the same shared preparation path, so the editor opens on the already-prepared image instead of redoing the same resize work after the surface is visible

    - final-frame editor preservation contract:
        - reframe and retouch submissions now treat the final submitted editor canvas as the approved composition, preserving already-visible content by default instead of inferring different prompt families from whether the frame came from pan, crop-zoom, or other geometry history
        - blank or transparent editor regions are now described as the only areas to regenerate, while fully covered reframe submissions fall back to detail-recovery wording without asking the model to re-center, zoom out, or recompose the scene
        - strengthened the editor prompt contract so transparent cutouts and blank canvas regions are explicitly treated as missing image areas to render, reducing cases where the model preserves them as unintended white blocks or matte rectangles

    - shared controls advanced-settings chip parity:
        - the shared-controls Advanced settings summary now follows the same visibility rules as composer, hiding chips for unsupported features, unavailable controls, and values currently set to `off`
        - output format, grounding, structured output, thinking, and temperature chips now appear only when they represent a real adjustable or active state for the current model instead of creating noisy summary rows

    - unified main-surface source ownership:
        - main history thumbnails and the stage top-right chip now share one green `Source` marker driven by the current working source, replacing the earlier split between `Stage Source` and branch-local continuation markers on the main browsing surfaces
        - branch-local continuation ownership is still preserved in detail surfaces such as Versions, so the main workspace stays singular while lineage debugging and branch archaeology remain available where they are actually needed
        - restore and history verification was realigned to the unified `Source` contract so imported workspaces, restored sessions, and live selection-first flows present the same next-source mental model

    - fullscreen viewer readability polish:
        - the fullscreen viewer `New` badge now uses stronger dark-theme contrast so the label stays readable against the darker overlay background

## v3.5.1 - 2026-04-13

- Release title: Nano Banana Ultra 3.5.1 - Editor Continuation Realignment, Visible Text Guidance & Smarter Outpaint Continuity
- Release summary:
    - editor and staged-image continuation alignment:
        - editor generate, editor queue batch, and stage-based follow-up edits now resolve lineage from the active working source, preventing unintended revival of stale continuation context from elsewhere in the workspace
        - upload-only and otherwise unlinked staged images now begin as fresh root-like edits rather than inheriting hidden prior lineage
        - reopening or continuing from older selected turns now preserves branch intent consistently across both live and restored workspace flows

    - editor prompt ownership and visible-text workflow:
        - removed the duplicate centered editor prompt card so hidden editor instructions now remain in the existing shared-controls prompt sheet, while visible wording intended for the final image can be placed directly on the canvas
        - doodle-and-text edits now preserve drawn canvas wording as literal visible-output guidance, while non-doodle editor modes remain prompt-only without additional prompt chrome layered over the canvas
        - the doodle text tool now explains the baked-label workflow through a reusable modal that can be reopened on every explicit activation, replacing the earlier one-time and doodle-entry guidance pattern

    - outpaint intent analysis and framing continuity:
        - outpaint now evaluates live frame, zoom, and blank-side geometry to distinguish detail-only reframe, crop-preserving extension, directional side extension, and balanced extension cases
        - crop-preserving outpaint now retains the current zoomed framing and extends only into genuine blank sides instead of falling back to a generic extend-the-scene instruction

## v3.5.0 - 2026-04-12

- Release title: Nano Banana Ultra 3.5.0 - Selection-First Lineage, Stateful Continue CTA & Versions Flow Simplification
- Release summary:
    - selection-first source and continuation workflow:
        - selecting a successful history turn now immediately defines the next working source, removing the previous dependence on a separate passive open-versus-continue split
        - selecting the latest turn on a branch now behaves as continuation from that branch, while selecting an older turn now initiates a new branch automatically
        - restore and import-review flows now follow the same source-selection rules as the live workspace instead of maintaining a separate route model

    - composer and stage action consolidation:
        - replaced the prior `Generate` plus visible `Follow-up Edit` pairing with a single stateful primary action: when no image is staged, fresh generate remains primary; when a staged image is present, `Continue with this image` becomes the primary action and fresh generate remains as the smaller secondary fallback
        - simplified the stage surface by removing duplicate continue/branch controls and the older divergence signal, so continuation intent is now owned by source selection rather than repeated across multiple controls

    - Versions surface alignment under the selection-first model:
        - updated the Versions view so lineage cards now communicate state directly through badges such as `Viewing` and `Continue with this image` instead of relying on separate owner-route action buttons
        - simplified the active-branch area so branch switching remains selection-first and branch rename stays available without retaining the earlier open/continue action row
        - kept the selected turn, current stage source, and branch state visually aligned across Versions, stage, and restore flows

    - user-facing wording follow-through:
        - updated English and Traditional Chinese labels to match the simplified workflow, including stage-source wording, continue-with-image wording, grounding-result wording, and active/viewing badge wording

## v3.4.5 - 2026-04-12

- Release title: Nano Banana Ultra 3.4.5 - Immediate UI Locale Switching & Startup Translation Preload
- Release summary:
    - UI language timing repair across bootstrap and manual switching:
        - preloaded the preferred locale before the first app render so non-English startup no longer mounts against the temporary English dictionary and waits for a later interaction before repainting translated chrome
        - changed runtime language switching so the app persists the new preference immediately but only commits `currentLang` after the target dictionary finishes loading, preventing the earlier state where the UI claimed to be on another locale while still reading fallback English strings
        - aligned workspace lifecycle restoration with the same await-before-commit contract and guarded stale async completions so rapid language changes cannot let an older lazy-load resolve overwrite the latest request

## v3.4.4 - 2026-04-11

- Release title: Nano Banana Ultra 3.4.4 - Modal Floating Top Layer for Advanced Settings & Detail Surfaces
- Release summary:
    - modal-scoped custom floating top-layer infrastructure:
        - added a modal-scoped floating host inside `WorkspaceModalFrame` instead of loosening modal overflow rules, so shared modal flows can render custom floating UI above scrollable modal content without changing the existing rounded-shell, max-height, or internal scroll contracts
        - introduced a shared `ModalFloatingLayerContext` plus the new `useAnchoredFloatingPlacement(...)` primitive to centralize anchored fixed-position placement, viewport clamping, auto-flip behavior, and future modal-floating reuse instead of leaving each surface on local absolute positioning
        - kept the floating host scoped to the active modal stack rather than promoting it to a body-global overlay layer, preserving the existing modal z-index ownership and backdrop relationship

    - modal floating migration for tooltips and response actions:
        - rebuilt `InfoTooltip` so modal-hosted help cards now portal into the shared modal floating host while non-modal callers keep the earlier inline behavior, preventing Advanced settings and similar modal help cards from expanding the modal scroll height or clipping at scroll-container boundaries
        - replaced the old `StructuredOutputActions` inline `details` menu ownership with controlled open state backed by the same modal floating host, so response-detail structured-output actions can layer above the support-detail scroll region instead of being trapped inside local overflow
        - aligned the new shared floating boundary around both trigger and panel interaction so hover, blur, outside-click dismissal, and fixed-position anchoring remain stable after portalization

    - overlay interaction and modal-surface follow-through:
        - updated `useOverlayEscapeDismiss(...)` to respect already-handled Escape events, allowing inner floating panels to consume Escape before the parent modal closes and preventing the new portaled floating surfaces from fighting the modal dismiss path
        - applied the shared modal-floating behavior to the Advanced settings modal path and to support-family response-detail flows, covering the concrete surfaces that were overflowing or clipping inside scrollable modal bodies during this session's implementation pass

    - composer send-control regroup follow-through:
        - moved the sticky `Independent send` / `Memory send` toggle up into the prompt header, kept the `i` helper button on the same row, removed the visible `Next send` heading, tightened the toggle footprint, and moved `Enter sends` / `Enter newline` down into the lower action row without changing sticky-send persistence or Memory availability rules
        - promoted the sticky send-intent helper card onto a new workspace-scoped floating host so the helper can escape composer clipping with the same anchored fixed-layer behavior used by modal floating surfaces, while preserving outside-click and Escape dismissal boundaries after portalization
        - added a Memory send helper note that warns remembered context increases token usage, keeping the guidance visible in both normal and blocked-memory helper states

## v3.4.3 - 2026-04-11

- Release title: Nano Banana Ultra 3.4.3 - Image to Prompt Quick Tool, Prompt Locale Locking & Scaffolded Surprise Me
- Release summary:
    - composer quick-tool expansion and prompt-action state polish:
        - added `Image to Prompt` as a true composer quick tool with localized labels, hidden file-picker wiring, and active helper spinner state so uploaded reference images can replace the composer prompt directly instead of routing through a separate surface
        - removed the old placeholder quick-tool slot, kept `Surprise Me` and `Auto Rewrite` as peers, and propagated the current language code instead of a display-label alias through prompt-helper requests so rewrite, random, and image-to-prompt all submit the intended backend locale
        - added the matching prompt-tool success and failure locale strings across the maintained translations and kept sibling quick-tool actions blocked while another helper is already running

    - prompt backend modernization and image-to-prompt contract recovery:
        - rebuilt the rewrite and random prompt instructions around richer prompt-only output with optional multiline segmentation, explicit supported-language naming, and route-level temperature tuning so both helpers stay direct-to-model without regressing into labeled commentary
        - hardened prompt-tool locale locking so `Auto Rewrite`, `Surprise Me`, and `Image to Prompt` now stay pinned to the active UI language from the first render onward by seeding App language state from `resolvePreferredLanguage()`, persisting language switches before lazy locale loading completes, and reapplying the preferred language immediately during startup restoration instead of letting helper requests slip through the old temporary English default
        - removed the remaining hidden English prompt-helper fallbacks by tightening the frontend prompt services around explicit `Language` inputs, rejecting empty helper payloads instead of silently substituting generic English filler, and normalizing unsupported backend `lang` values back to the maintained locale set before building prompt instructions
        - redesigned `Surprise Me` away from the old English theme-seed list and into high-variance scaffold families so the model now invents subject, setting, composition, lighting, materials, style blend, narrative clue, and unexpected twist itself while still being forced to answer in the active UI language
        - added `/api/prompt/image-to-prompt` end to end, including inline data-url parsing on the backend plus a new frontend `generatePromptFromImage(...)` service path and the matching hook workflow for image upload, resize, request, and prompt replacement
        - restored the recovered six-section Image to Prompt contract with `Scene Overview`, `Subjects and Composition`, `Visual Details`, `Lighting and Color`, `Mood and Style`, and `Final Prompt`, while preserving the earlier uncertainty wording and illegible-text handling instead of the later precision-heavy variant and extending the contract so the full structured brief also stays in the requested UI language unless visible source text must remain unchanged
        - further tightened the Image to Prompt section guidance without changing the six-part shape: `Scene Overview` now emphasizes environment / scale / genre-or-era / visible creative twist, `Subjects and Composition` now covers main subject hierarchy plus composition and camera angle, `Visual Details` now explicitly calls for secondary elements, depth-of-field behavior, and hidden details only when truly visible, `Lighting and Color` now owns palette logic and atmospheric depth, and `Mood and Style` now distinguishes emotional tone, style fusion, and rendering finish
        - aligned the prompt route error path so missing API keys and malformed image payloads are classified through the same backend response family used by the other prompt tools

    - references surface merge and workspace utility follow-through:
        - merged `Draw Reference Sketch` into the `References` ownership path, replacing the separate sketch card with one combined references surface that keeps the floating reference dialog and summary counts while exposing sketch launch from the same card
        - added a compact right-aligned `Clear` action on the references card that clears object and character references together when present, and kept the control disabled when the workspace has nothing attached or generation is active
        - tightened workspace API-key connection behavior so already-ready environments skip the extra prompt-for-key alert and only open the key prompt when readiness checks actually fail

## v3.4.2 - 2026-04-10

- Release title: Nano Banana Ultra 3.4.2 - Composer Reflow, Instruction / Conversation UX & Smart Overlay Placement
- Release summary:
    - composer shell reflow and action ownership regroup:
        - rebuilt the composer around a clearer `top settings row -> Image Tools + prompt -> Next send + Generate -> queue row` structure instead of the older mixed three-column surface, while keeping the style strip visible and preserving mobile stacking
        - kept the prompt helper area inside the prompt card, preserved the visible placeholder quick-tool slot, and made `Follow-up Edit` a permanent peer action beside `Generate` instead of hiding it whenever no stage image is active
        - kept `Image Tools` embedded in the composer ownership path and promoted `References` into a floating card that works on both desktop and mobile instead of staying a purely inline foldout

    - wording, responsive disclosure rules, and composer polish:
        - settled the prompt surface wording on `Instruction / Conversation`, updated the placeholders to distinguish stateless one-turn generate-or-edit instructions from remembered-context conversation edits, and aligned the maintained locales to the new wording
        - changed the quick-tool labels to `Surprise Me` / `Auto Rewrite`, matched `New Conversation` to the destructive red action family, moved the `Next send` and `Queue Batch Job` help cards above their triggers, and then normalized the shared Button radius contract so the larger `Generate` and `Follow-up Edit` corners render as intended instead of being visually sharpened by the shared base and secondary button styling
        - made `Image Tools` and `Advanced settings` collapsible only below `1280px`; desktop now renders both always open with no disclosure affordance, and the advanced summary strip now shows only actually editable controls supported by the active model instead of passive or unsupported chips such as `Return thoughts`
        - moved the desktop `References` floating card to the left side of its trigger so it no longer spills into the outer shell on wide layouts

    - floating references, advanced-settings cleanup, and header-language refinement:
        - re-anchored the floating `References` card so it grows upward instead of pushing below the viewport on narrow layouts, capped it with an internal scroll region, kept the denser five-up grid, and then switched the uploader onto session-scoped preview thumbnails so the card renders lightweight reference previews instead of decoding the original full-resolution uploads on open; the floating card still lazy-mounts those preview cells without changing the visible contract
        - strengthened the collapsed `References` summary so only populated `Objects` / `Characters` counts turn into the active amber emphasis state, making attached-reference totals easier to scan without changing the existing `Label current/max` text contract or summary selectors
        - removed the misleading `Grounding: Off` advanced-summary chip, restored the advanced settings modal to a two-column layout with separate `Output format`, `Thinking level`, and `Temperature` cards, brought back the original circular temperature info icon beside `Default temp = 1.0`, and simplified the grounding runtime copy down to the one actionable title-free `Image Search` 1K limit note
        - restored the top language toggle sizing, trimmed only the dropdown option rows to remove the lingering right-side dead gutter, deleted the short-lived `composerAdvancedTipsButton` locale key across the maintained translations, and aligned the locale/test contracts to the final modal and menu behavior

    - overlay placement hardening for support and response surfaces:
        - extended the shared `InfoTooltip` primitive with opt-in preferred vertical placement plus viewport-aware auto flipping so selected callers can open upward when needed without changing the default behavior of older tooltip surfaces
        - rebuilt `StructuredOutputActions` menu placement to auto-resolve horizontal and vertical direction on open, preventing the `Response` detail and viewer-side structured-output menus from always overflowing down and right near card boundaries

## v3.4.1 - 2026-04-09

- Release title: Nano Banana Ultra 3.4.1 - Prompt Helper Removal, History Rail Regroup & Stage Shell Alignment
- Release summary:
    - removed composer-side prompt helper persistence and template/history routes end-to-end by deleting `usePromptHistory`, removing the `Templates` / `History` launcher buttons and picker routes, stripping the related backend prompt-history endpoints, and aligning the surviving shared-controls wording across the maintained locales to the smaller `Inspiration, rewrite` contract
    - corrected viewer prompt reuse so `Apply Prompt` now prefers the currently viewed history item's prompt or loaded metadata prompt instead of blindly replaying stale composer/view state when the inspected image changes
    - split `Image Tools` into clearer action ownership with dedicated `Upload Image To Repaint`, `Repaint Current Image`, and `Draw Reference Sketch` entries, wired a direct upload-to-repaint path from the shared side-tool surface, and added an App-level regression that keeps `Repaint Current Image` disabled after clearing the stage while the upload path remains available
    - regrouped unified history and recent-turn presentation by standardizing the surface title to `History`, moving utility actions back into the top-right header row, removing the old footer, enlarging the compact desktop history contract to centered `128px` six-up square thumbnails with tighter spacing, restyling the split left/right pagers into stronger button-plus-chip controls, and fixing the right pager order to `last`, `next`, then total-pages
    - expanded the recent-turn filmstrip into larger responsive mobile/desktop tokens, narrowed the composer three-column desktop widths around the embedded `Image Tools` shell, and preserved prompt text suppression plus preview-slot behavior through the updated history/filmstrip layout tests
    - unlocked the desktop main shell from the earlier viewport-fill chain, let the desktop stage outer shell stretch to the taller `History + Composer` column while keeping the same padded mobile-style shell spacing, restored the desktop inner square to shell-driven expansion, and removed the mobile viewport-height clamp so the mobile stage square also grows with the shell instead of staying artificially small on shorter screens

## v3.4.0 - 2026-04-09

- Release title: Nano Banana Ultra 3.4.0 - Support Surface Closeout & Sticky Send Intent
- Release summary:
    - finalized the shared support surface around `Progress`, `Response`, and `Sources`; earlier internal `Thoughts` / `Output` / `Evidence` phrasing now resolves to those three user-facing surfaces inside one support detail shell with in-surface tab switching
    - `Progress` now uses the intended middle-version contract: a trimmed top summary, a compact workflow summary block, a latest accumulated-thought snapshot card, and a chronological thought stream; the older workflow timeline list and Progress-owned current-stage-source / continuity cards remain removed
    - `Response` now uses one compact preview line even for structured output while preserving the existing response-rail body, `Sources` keeps labeled source/support count chips plus only distinct provenance metadata rows, and the standalone legacy Thoughts detail component remains absent from the live app
    - sticky send intent is now an explicit persisted composer/workspace field; legacy restores default to `independent`, official conversation replay activates only when intent is `memory`, and restored official-conversation fixtures now carry that intent explicitly instead of inferring it from stale conversation metadata
    - post-closeout Composer send-intent UX follow-through replaced the old split-button surface with one true whole-button `Next send` toggle, tightened the control width and padding, strengthened the active amber treatment for clearer contrast, moved the explanatory copy into a manual `i` info card, auto-opened that card on successful or blocked toggle attempts, kept blocked `Independent -> Memory` clicks on `Quantity != 1` as explanation-only no-ops instead of silent failures, and removed the now-redundant top-header intent chip once the Composer surface was clear enough
    - unified history remains the main owner for versions / import / export utility actions and desktop history density is locked to 6 visible slots
    - `Clear Workspace` now explicitly clears the shared workspace backup while legacy shared-snapshot migration stays startup-only, preventing stale backup replays from relighting the `Progress` / `Response` / `Sources` support signals after a reset; inactive support signals now use a muted slate off-state instead of the earlier bright white dot
    - finalized the support-family v2 lock by renaming the remaining live `WorkspaceWorkflow*` support components to `WorkspaceProgress*`, keeping deprecated wording only in archived docs

## v3.3.1 - 2026-04-08

- Release title: Nano Banana Ul44tra 3.3.1 - Sidecar Metadata Fidelity, Viewer Expansion & Temperature UX
- Release summary:
    - Per-image sidecar metadata contract, save-path enrichment, and thumbnail filename alignment:
        - added a shared `ImageSidecarMetadata` / `SavedImageActualOutput` contract plus sidecar builder and normalizer helpers so interactive generation, queued-batch imports, and plugin save/load flows persist the same richer per-image JSON payload instead of loosely shaped metadata objects
        - expanded output sidecars to record prompt, model, style, aspect ratio, requested size, output format, structured-output mode, temperature, thinking level, thought visibility, grounding flags and mode, execution mode, batch metadata, and actual output dimensions
        - added `/api/load-image-metadata` plus client-side sidecar loading utilities so the app can inspect each image's sibling JSON by saved filename instead of depending on session-only in-memory metadata
        - aligned persisted history thumbnails to the main saved image stem with a `-thumbnail` suffix across normal generation, queued-batch imports, and legacy thumbnail self-heal paths instead of writing unrelated thumbnail names

    - Viewer metadata hydration, provenance fidelity, and sparse-sidecar fallback hardening:
        - moved viewer metadata ownership to strict per-image sidecars with App-level hydration, loading and missing sentinel states, and no silent fallback to live composer/session state when the inspected image has no sidecar
        - expanded the viewer right-rail metadata cards to show ratio, size, style, model, temperature, output format, thinking level, grounding, and return-thoughts state instead of the smaller earlier set
        - hardened sparse or legacy sidecar handling by merging loaded sidecar values with already-known history metadata for the same image, preventing fields such as temperature from disappearing when an older sidecar omits newer keys
        - aligned provenance insight rows to the same sidecar-backed rules for output format, temperature, thinking, grounding, requested size, and actual output so the inspected-history contract stays truthful across viewer and provenance surfaces

    - Temperature UX and localized wording follow-through:
        - added temperature to the prompt-side `Advanced settings` summary chip so the main composer summary now exposes that control alongside output format, thinking, and grounding
        - revised the advanced temperature control copy so the title shows a compact `Default temp = 1.0` note while the guide body now focuses only on the `> 1.0` and `< 1.0` behavior requested in the follow-up pass
        - added the new viewer metadata loading/unavailable strings and the advanced temperature wording across the maintained locales

## v3.3.0 - 2026-04-07

- Release title: Nano Banana Ultra 3.3.0 - Unified History Workspace, Restore Hardening & Shell Chrome

- Fixed shell chrome header/footer pass:
    - pinned `WorkspaceTopHeader` to the viewport top and added a matching fixed bottom footer so the main shell now has persistent top-and-bottom chrome instead of a flow-only header with no footer treatment
    - aligned both bars to the existing `1560px` shell width, mirrored the footer geometry against the header with top rounded corners and square bottom corners, and increased App top/bottom content padding so the workspace body no longer scrolls underneath those fixed bars
    - added the footer copy `🍌 NANO BANANA ULTRA • Designed by Neophoeus Art • Powered by Gemini`, wired `Neophoeus Art` to `https://neophoeus.art/`, kept the link visually consistent with the surrounding footer text instead of emphasizing it separately, and updated the shared brand label in both header and footer to uppercase `NANO BANANA ULTRA`

- Interactive batch preview, freshness, and unified-history viewer flow:
    - removed the old stage-local batch thumbnail strip for interactive multi-image runs and moved all in-flight batch progress into the right-side unified history rail, where Generate now creates one preview slot per requested result immediately and fills those slots in place as the backend returns each image
    - introduced transient batch preview sessions with per-slot `pending` / `ready` / `failed` state, kept locked-ready previews blurred and darkened until the full batch completes, and merged those preview tiles into the same compact history grid instead of rendering them on a separate row
    - preserved the intended visual contract that newer batch results live on the left and older items stay on the right, including first-page preview-slot reservation inside `WorkspaceUnifiedHistoryPanel` so transient previews and committed history share one consistent ordering model
    - decoupled viewing from generation so selecting older history during an active batch no longer cancels the running generation, while Generate still clears the current stage source immediately and the viewer now traverses completed successful history items instead of the removed stage-local batch strip
    - added freshness lifecycle support for completed successful results through `openedAt`, a persistent green glow around unopened history items, and a viewer-level `New` badge that remains until the user leaves that item; failed turns stay out of freshness treatment and viewer traversal
    - fixed the post-completion selection mismatch by ordering committed interactive-batch history items by descending `batchResultIndex` before prepending them into formal history and before emitting batch-complete callbacks, so preview order, committed history order, and auto-open all land on the same leftmost new card instead of selecting an item that still rendered on the right
    - persisted the freshness/opened state through workspace snapshot sanitation and restore so reload or restore keeps the same unopened/new semantics instead of clearing them prematurely

- Workspace restore and unified history shell follow-up:
    - replaced the split `RecentHistoryFilmstrip` plus gallery stack with one App-owned `WorkspaceUnifiedHistoryPanel`, so the right desktop rail now keeps selected-item context, history paging, branch summary chips, clear-workspace affordance, and Versions inside a single aligned surface contract instead of mixing separate recent-lane and gallery ownership paths
    - rebuilt `HistoryPanel` so the embedded history surface can run in continuous compact mode, added a lazy-mounted `LazyHistoryImage` media path for history cards, kept mobile at four visible slots, and moved desktop to a true ten-up row with `100px` thumbnails plus auto-distributed horizontal spacing instead of the earlier fixed-gap `96px` contract
    - tightened the desktop shell geometry around a height-driven square stage by switching `GeneratedImage` to an XL height-owned square frame, stretching the left focus block to the combined History plus Versions rail height, shifting the desktop split to `0.6fr / 1.4fr`, and trimming selected-item / unified-history / Versions chrome in a second pass so the square-stage alignment remains intact without giving back thumbnail density

- Workspace clear semantics, thumbnail persistence, and restore hardening:
    - changed the old gallery-clear action into a true workspace reset flow through `useWorkspaceResetActions`, so clearing now resets the workspace snapshot, prompt history, transient modals, settings-session draft state, and sketch/editor transient surfaces instead of only deleting history cards while leaving stale workspace state behind
    - added persisted history-thumbnail ownership through `thumbnailSavedFilename`, `thumbnailInline`, `extractSavedFilename(...)`, and `persistHistoryThumbnail(...)`, so normal generations and queued-batch imports now save dedicated history previews when possible and keep inline thumbnail fallbacks only when persistence is unavailable
    - hardened restore and reopen behavior for legacy file-backed history turns by keeping runtime history cards on placeholders when they only have full-resolution file-backed URLs, reopening the selected stage from the original saved image, and background-repairing missing legacy thumbnails after a reopen when the original file can still be loaded locally
    - aligned workspace persistence to the new thumbnail contract, including repaired `/api/load-image?...history-thumb...` preview URLs and the no-white-screen late shared-restore path against the unified-history counters

## v3.2.7 - 2026-04-06

- Release title: Nano Banana Ultra 3.2.7 - Queued Batch Recovery, Retry & Cleanup
- Release summary:
    - Queued batch import extraction hardening:
        - broadened queued-batch result extraction so the importer now accepts wrapped batch responses, snake_case payload fields such as `inline_data` / `thought_signature`, later-candidate image parts, and wrapped grounding metadata instead of assuming one strict happy-path shape
        - refined queued-batch import diagnostics so backend results now distinguish malformed responses, prompt-level policy block reasons, missing candidates, missing parts, explicit per-entry batch errors, and safety-style finish reasons, while the workspace import flow preserves partial-success imports, logs skipped failed entries, and persists the first concrete import failure summary back onto the queued job instead of only showing a generic no-image notice
        - follow-up reload UX hardening: succeeded jobs that previously landed in `extraction-failure` now remain manually re-importable after workspace restore or reload, and manual `Check status` refreshes always surface a visible status/error notification instead of only updating logs when the remote state has not changed
        - follow-up runtime diagnostics alignment: queued-batch imports now reuse the interactive image path's safety-category interpretation so safety-filtered non-image responses can surface concrete blocked categories such as `sexually explicit` instead of stopping at generic `no image data` / `candidate without content parts` errors when the batch payload includes safety ratings
        - follow-up live-payload diagnostics alignment: text-only batch responses now surface `Model returned text-only content instead of image data.`, and empty `finishReason: NO_IMAGE` candidates now surface `Model finished without producing an image (finish reason: NO_IMAGE).`, matching the real payload shapes returned by the two 2026-04-05 Nano Banana 2 jobs investigated on 2026-04-06

    - Queued batch recovery and recent-list truthfulness:
        - added a formal recent-job recovery path around `/api/batches/list`, `listQueuedBatchJobs(...)`, and `handleRecoverRecentQueuedJobs(...)` so deleted local queue entries can be restored from recent remote Gemini Batch API jobs instead of being lost once the local tracked list is emptied
        - normalized `ai.batches.list()` model names such as `models/gemini-3.1-flash-image-preview` before image-model filtering, fixing the false `No additional recent remote batch jobs were found.` result that was hiding valid remote jobs from the recovery flow
        - upgraded recovery to hydrate each listed job with `get` details before upserting it locally, because Batch API list summaries alone do not expose enough payload detail to determine truthful import readiness for succeeded image jobs
        - kept the queue modal entry reachable even at `0 tracked`, added `Recover recent batch jobs` actions in both the populated and empty queue states, refreshed already tracked recovered jobs on later recover passes, and changed aggregate `ready to import` / `Import ready results` behavior to exclude jobs already confirmed as `extraction-failure` while still preserving per-job manual `Import` retries

    - Queued batch retry and cleanup UX follow-up:
        - reclassified succeeded queued jobs with `importDiagnostic: extraction-failure` as warning-state retry targets rather than normal green import actions, so the queue panel now shows `Retry import` for previously non-importable payloads while still blocking them from bulk `Import ready results`
        - made `no-payload` results explicitly non-importable in the per-job UI through an `Import unavailable` action state, while preserving the existing inline diagnostic that the batch completed without inline payload
        - added queue-level `Clear non-importable` and `Clear imported` actions that remove local queue tracking in bulk without touching remote batch jobs or already imported history cards, and wired focused workflow notifications/logs so cleanup remains visible and reversible only through future recovery

## v3.2.6 - 2026-04-04

- Release title: Nano Banana Ultra 3.2.6 - Composer Shell Refinement & Restore Hardening
- Release summary:
    - Prompt helper rail follow-up:
        - refined the four prompt helper buttons inside the composer prompt card so desktop now uses compact equal-width icon-and-label rows while mobile keeps the icon-above-label stack, with normalized letter spacing, refreshed helper glyphs, and clearer dark-theme icon-chip contrast
        - restored the helper buttons to the white surface family, shortened the prompt-history surface label from `Saved Prompts` / prompt-history equivalents to `History` across the maintained locales, and removed the trailing `✦` from `AI Enhance`
        - tightened the prompt rail and textarea pairing so the helper rail no longer overlaps the editor, kept the textarea on the subtle local scrollbar treatment for longer prompts, and tuned the final dark-mode color balance for the refined helper strip

    - Summary/action strip wrap follow-up:
        - replaced the horizontal-scroll treatment on the composer `Generation Settings` strip, composer `Advanced settings` strip, `History Summary Strip`, and selected-item action strip with wrap-first token rows so these summary/action surfaces no longer render a bottom scrollbar when their pills exceed the available width
        - kept every `History Summary Strip` chip visible across `wide`, `medium`, and `compact` dock buckets instead of hiding tail metadata, and flattened the selected-item action layout into one wrapping row while preserving the existing overflow-menu density rules for narrower action states

    - Composer shell and prompt dock restructure:
        - moved `Image Tools` into the composer as the left child card owned by `ComposerSettingsPanel`, keeping the wide layout at `Image Tools | Prompt | Generation` while narrow screens now stack `Image Tools -> Prompt -> Generation`
        - moved the four prompt helper actions into the prompt card beside the textarea, removed the old quick `Styles` button, and kept advanced settings as the strip below the prompt editor
        - changed the style status into an always-visible composer strip that opens the styles sheet even when the current value is `None`, and added an inline clear affordance that appears only for active styles and resets them back to `None`

    - Composer spacing and references fold refinement:
        - normalized the composer card-level spacing rhythm to the tighter `1.5` cadence across the embedded `Image Tools`, prompt card, and generation card instead of mixing wider internal gaps
        - changed the `References` card inside `Image Tools` to default-collapsed disclosure behavior, with `References` on the first line and the compact `Objects {current}/{max} Characters {current}/{max}` summary on the second line so the chevron no longer crowds the counts

    - Late shared-snapshot restore race hardening:
        - tightened `useLegacyWorkspaceSnapshotMigration.ts` so the async shared-backup restore path rechecks whether the current workspace is still effectively empty after `loadSharedWorkspaceSnapshot()` resolves, preventing a late legacy snapshot from overwriting a live prompt/settings draft that started after launch

    - Startup hydration replay hardening:
        - removed the broad launch-time composer replay from `useWorkspaceAppLifecycle.ts`, where `applyComposerState(initialComposerState)` could rerun during dev refresh and overwrite the live composer with an older startup snapshot while source files were being edited
        - moved restored startup presentation hydration into `useImageGeneration.ts` so `generationMode`, `executionMode`, and `displaySettings` now initialize directly from the restored composer snapshot instead of relying on a rerunnable lifecycle restore path

    - Post-audit hardening:
        - added legacy queued-job snapshot migration in `utils/workspacePersistence.ts` so pre-`hasInlinedResponses` succeeded jobs restore with truthful import-ready state until the next poll refreshes them

## v3.2.5 - 2026-04-04

- Release title: Nano Banana Ultra 3.2.5 - Queued Batch Truthfulness & Submit Feedback Closeout
- Release summary:
    - Queued batch truthfulness hardening:
        - threaded `hasInlinedResponses` into local queued-job state, added explicit local `submissionPending` plus import-diagnostic tracking, and centralized the queue truth predicates in `utils/queuedBatchJobs.ts` so import-ready no longer means `JOB_STATE_SUCCEEDED` alone
        - updated composer queue status, the queued-batch detail panel, workspace insights, and workflow detail surfaces so counts and actions now reflect real importability, while succeeded jobs without inline payload no longer appear ready to import
        - separated queued-batch diagnostics into two user-visible outcomes: jobs that finished with no inline payload and jobs that had inline responses but still produced no importable image after extraction

    - Immediate submit feedback and snapshot safety:
        - added optimistic local queued jobs for both main-composer and editor-origin batch submits so pending feedback appears immediately instead of waiting for the remote batch create response
        - made the editor-origin queue path rely on stable workspace queued-job state so submit feedback survives editor closure without requiring editor-local persistence
        - filtered optimistic `submissionPending` jobs out of workspace snapshot persistence so restore never revives local-only placeholder jobs as if they were real remote batches

## v3.2.4 - 2026-04-04

- Release title: Nano Banana Ultra 3.2.4 - Quantity Persistence Closeout & Session D Handoff
- Release summary:
    - Quantity persistence stale-state fix closeout:
        - confirmed the Session C root cause in `ImageEditor.resetTools(...)`, where editor-local reset replayed stale `initialBatchSize` back into committed composer state via `onBatchSizeChange(initialBatchSize)` and could silently overwrite a later committed Quantity such as `3`
        - kept the runtime fix narrow by removing that stale editor reset batch-size writeback instead of adding broad defensive clamping or widening settings-session ownership changes

    - batchSize ownership contract:
        - documented and preserved the contract that committed `batchSize` must only change through explicit apply / restore flows and must not be mutated by editor-local stale snapshot replay

## v3.2.3 - 2026-04-04

- Release title: Nano Banana Ultra 3.2.3 - Composer / Viewer Surface Clarity & Image Tools Polish
- Release summary:
    - Composer / viewer / style-label cleanup:
        - added a conditional composer style status strip between `Generation Settings` and `Follow-up Source` that only renders when a real style is active, making shared style state visible without surfacing the `None` case as fake status
        - added an explicit viewer `Apply Prompt` CTA that routes through an App-owned prompt-replace helper so applying a viewed prompt only replaces composer prompt text and preserves the Session A continuation/source contract
        - removed the duplicate main-stage Upload/Repaint empty-state CTA so repaint entry stays owned by `Image Tools`, while the stage empty state keeps the cleaner ready-only presentation
        - fixed the English `catDesign` label, simplified `STYLE_CATEGORIES` to translation-driven ids, and aligned style category display plus the new viewer/action wording across the maintained locales instead of relying on hardcoded mixed-language labels

    - Image Tools wording and action-button polish:
        - renamed the three Image Tools entries to `Upload Image To Repaint`, `Repaint Current Image`, and `Draw Reference Sketch` so the side-tool verbs match the actual workflow surface ownership after chain cleanup
        - polished the visible Image Tools action buttons with left-side icons, slightly larger compact typography, and tighter multiline alignment so the longer labels stay readable without reopening the old loose action-card styling

## v3.2.2 - 2026-04-04

- Release title: Nano Banana Ultra 3.2.2 - Chain Cleanup & Restore Contract Alignment
- Release summary:
    - Chain cleanup and explicit continuation-source contract:
        - stopped passive history open/reopen from promoting workspace session source, mutating conversation route, or rewriting composer state, so `Reopen` now stays in stage/view-only territory while `Continue`, `Promote Variant`, and `Branch` remain the only explicit route-changing actions
        - added `workspaceSession.sourceLineageAction` as explicit continuation intent, threaded it through session promotion, lineage selectors, imported-workspace review, provenance continuation, and branch continuation helpers, and stopped pending branch intent from being projected back onto the old branch continuation map
        - changed normal generation and conversation request assembly to read from the explicit continuation source instead of the last viewed stage image, while preserving current-stage ownership for follow-up editor flows
        - hardened snapshot sanitation and restore normalization so passive `selectedHistoryId` no longer rehydrates conversation/session route semantics, and aligned imported-workspace / versions / filmstrip restore expectations so passive history open continues to preserve composer text

    - Broader restore follow-up and editor shared-state restore:
        - treated standalone advanced-settings close as discard-only and fixed an editor-close shared ratio/size regression, so unapplied draft changes no longer persist unexpectedly
        - changed editor close to restore the pre-editor shared composer/object/character snapshot by default, keeping editor-entry auto-measured ratio and size isolated from the main workspace when no local editor changes are being kept

## v3.2.1 - 2026-04-03

- Release title: Nano Banana Ultra 3.2.1 - Shared Controls, Retouch Locking & Advanced Settings Draft Flow
- Release summary:
    - Shared controls, editor-local prompt/reference state, prompt draft/apply, and retouch/editor-entry hardening:
        - rebuilt the floating `Shared` surface controls into an always-visible compact settings card instead of an open/close disclosure, moved it to the left-side workspace edge, collapsed the surface summary into compact chips, limited SketchPad to first-layer `Model` and `Ratio` actions, and added bottom-offset reporting so the editor retouch toolbar can dock beneath the shared controls without overlap
        - moved editor prompt and reference ownership further into editor-local transient state so editor object/character references start empty from snapshot-backed editor sessions, clear correctly on editor exit, and stay isolated from the main composer while shared model and generation settings continue to follow the active workspace surface
        - changed the shared prompt sheet to a draft-and-apply flow: prompt edits now stay local until `Apply`, close and backdrop-dismiss discard unsaved prompt draft changes, the old prompt quick-action footer was removed from that route, and style entry points are hidden for editor-local picker flows that should not expose shared style changes
        - added prompt clear affordances in both the main composer and the shared prompt sheet, aligned the clear icon to the nicer SketchPad trash-can treatment, and polished the shared-controls button label wrapping so multi-line action text reads denser without feeling overly loose
        - changed editor entry so uploaded or reopened images are measured up front, clamped to the same 4K semantics used by the editor, and then auto-apply the closest aspect ratio plus the closest output-size bucket before the editor opens, while snapshot restore keeps the pre-editor shared settings separate from the editor-initial ratio and size used by `Reset` inside the editor
        - made retouch ratio-locking ratio-first at the app level: entering editor now starts in `inpaint`, only retouch/inpaint keeps the auto-selected ratio locked, outpaint stays free to change ratio, unsupported models auto-switch to the first ratio-compatible model with a localized notice, and the shared picker now filters model choices plus disables ratio changes whenever that retouch lock is active
        - hardened the ratio-lock path across capability normalization and editor constraints so locked retouch ratios are no longer bounced back to `1:1`, and added the supporting editor auto-switch locale key across the maintained translations
        - updated maintained locale dictionaries for the new shared-controls `Settings` heading plus the revised editor-local wording

    - Advanced settings simplification and shared settings-session drill-in:
        - simplified `Advanced settings` into a cleaner apply/cancel flow: removed redundant header and section help chrome, kept `Runtime guide` always visible as a static note block, shortened structured-output and grounding guidance, removed the misleading live `Default temp` chip because the fixed baseline remains `1`, and aligned the simplified wording across the maintained locales
        - kept prompt and advanced edits in draft state until explicit `Apply`: shared prompt changes now stay local until applied, clear affordances were added for both composer and shared prompt textareas, advanced close/backdrop/Escape now behave as cancel, and editor-local picker routes no longer expose shared style entry points that should stay out of editor-local flows
        - replaced the older generation/advanced peer-switch behavior with one App-owned `WorkspaceSettingsDraft` session: `Generation Settings` is now the parent flow, `Advanced settings` is a one-way child drill-in, entering advanced from generation keeps the same uncommitted draft without auto-applying, and closing advanced after drill-in returns to generation with that draft intact
        - moved capability-aware settings normalization into `App.tsx` so draft model changes keep ratio, size, output format, structured output, thinking, and grounding choices valid from the draft itself, while `WorkspacePickerSheet` keeps prompt draft local and the advanced modal reads capability from the shared draft model instead of the last committed model

## v3.2.0 - 2026-04-02

- Release title: Nano Banana Ultra 3.2.0 - Shared Settings, Image Tools & Queue Workflow Refinement
- Release summary:
    - Image Tools secondary-card regrouping, reference-hint cleanup, and i18n follow-through:
        - removed the `Actions` eyebrow from the left `Image Tools` surface, regrouped the panel into nested secondary cards so editor and SketchPad actions share the upper card while object and character references share the lower card, and kept the existing side-tool action selectors stable while adding explicit inner-card test ids for the new structure
        - removed the `Rec. < x` recommendation text from the shared `ImageUploader` header so the hint disappears from both the main `Image Tools` panel and the shared-controls references sheet, while preserving the live count display plus the existing `safeLimit` thumbnail highlighting behavior
        - deleted the stale `EDITOR_MAX_REFS` constant so editor and homepage reference limits now stay aligned through the already-shared `MODEL_CAPABILITIES` source of truth instead of leaving an unused divergent editor-only contract in the repo
        - removed the now-unused `safeLimitTip` and `composerActionPanelEyebrow` translation keys from the maintained locale dictionaries, keeping the runtime wording aligned with the cleaned-up Image Tools contract

    - Composer reference-owner removal, upload-to-edit cleanup, and startup hardening:
        - removed the composer-owned `Reference Tray` and stale references launcher flow, moved object and character reference ownership fully into the left `Image Tools` panel, and aligned the shared references sheet to the new uploader-only contract so the main workspace no longer splits reference management across composer and side surfaces
        - removed the persistent editor-base/base-image concept from the active workspace flow, updated the side-tool editor entry to use the current stage image when available or fall back to `Upload Image To Edit`, and cleaned out the dead base-image wording and locale keys across the maintained translations instead of leaving orphaned editor terminology behind
        - fixed the startup white-screen regressions introduced by the refactor by removing stale `openReferencesPicker` and `handleOpenUploadDialog` runtime references, restoring the missing `Button` import in the picker sheet, and realigning the editor-close restore expectation so reopening editing after close now follows the upload-to-edit contract instead of assuming a removed persistent editor base

    - Composer / editor shared-settings refactor:
        - rebuilt the composer dock around a left-rail quick-tool stack (`Inspiration`, `AI Enhance`, `Templates`, `Saved Prompts`, `Styles`) plus a single `Generation Settings` status bar that now owns model, aspect ratio, output size, and quantity, while active follow-up source context can surface beside it instead of living under the prompt
        - compacted the composer settings chrome into 40px summary strips by keeping `Generation Settings` in the top row and moving `Advanced settings` below the prompt as a matching strip with label-plus-value state chips instead of the old inline helper copy or separate short button, highlighted the primary generation chips with stronger accent pill styling plus higher-contrast dark-theme fills, and switched both strips to the shared horizontal-scroll treatment used by the history summary strip so long summaries scroll instead of truncating while the strip itself grows taller to accommodate any visible horizontal scrollbar
        - aligned shared-controls across composer, editor, and SketchPad to the same unified settings-sheet contract, with SketchPad limited to model and ratio while editor keeps the full shared settings set without inheriting the main composer prompt, and with the floating shared-controls surface now collapsing model / ratio / size / quantity into a single `Generation Settings` entry that switches its detail summary by surface
        - removed the duplicate current-image lineage summaries from the left `Image Tools` panel so the composer `Follow-up source` strip is now the single place that surfaces `History · Reopen` style follow-up context, while `Base image` only appears there when an actual editor base is staged
        - continued simplifying the `Generation Settings` modal by removing the secondary topic tabs, removing the local theme toggle and intro explainer, reshaping the content into a model-left / controls-right layout on wide screens with a stacked narrow-screen fallback, upgrading model cards to a three-line title / formal-model-name / capability hierarchy, and adding a `Quantity 3` option beside the existing batch-size choices
        - moved editor prompt ownership into editor-local transient state, split `Inspiration` / `AI Enhance` / shared prompt editing so those tools now target the active surface prompt, preserved mode-specific auto-prompt fallbacks and blank-prompt submit behavior, and removed the editor-local loading HUD so edit submits hand back to the main stage/workflow immediately
        - expanded editor context snapshots and restore plumbing to carry model, style, output, thinking, and grounding settings so returning from editor flows restores the shared generation configuration instead of only ratio / size / quantity
        - added generation-settings and editor-shared-state translations across the maintained locales

    - Editor-side queued batch handoff:
        - moved editor-origin queued submissions into the editor surface itself with side-by-side `Repaint` and `Queue Batch Job` actions, made both actions share the same exported editor-canvas pipeline, and made the queue path return control to the main workspace the same way immediate editor generation already does
        - isolated editor queued payloads to the editor-local prompt plus exported canvas data, so queued submissions no longer leak the main composer prompt or reuse stale file-backed image URLs
        - changed queued waiting-list wording for editor-origin jobs to exact `Editor Edit` while stopping the main composer queue path from inferring editor mode from leftover `editorBaseAsset` state, so main-page queue now stays limited to prompt-only, staged follow-up, and reference-driven flows

## v3.1.8 - 2026-04-01

- Release title: Nano Banana Ultra 3.1.8 - Restore Notice Removal & Startup Preference Persistence
- Release summary:
    - removed the blocking `WorkspaceRestoreNotice` flow from the real product runtime so startup restore, imported-workspace replace, and shared-backup migration now restore directly into the recovered workspace state instead of requiring a second decision modal
    - replaced the old restore-modal contract with lightweight toast feedback, updated snapshot application semantics from `showRestoreNotice` toward `announceRestoreToast`, and kept restore continuity intact for history source routing and official-conversation follow-up requests
    - preserved last-used startup preferences by restoring theme and language immediately on launch, persisting user language changes into local storage, and extracting shared theme persistence helpers so launch-time UI state comes back before restore feedback is announced
    - cleaned up restore-era translation surface area across all supported locales by removing modal-only restore action strings, retaining the shared restore keys still used by toast and import-review flows, and realigning the locale baseline tests with the new contract

## v3.1.7 - 2026-04-01

- Release title: Nano Banana Ultra 3.1.7 - Shell Density, Theme Stability & Composer Cleanup
- Release summary:
    - tightened the main workspace shell into a denser contract by moving the top launcher strip, history canvas support flow, and bottom composer row onto the shared tighter spacing baseline, keeping the launcher cards at a 40px desktop height and bringing the composer row back to the same full-width alignment as the rest of the layout
    - reduced unnecessary UI churn by suppressing whole-document transitions during theme flips, narrowing several broad `transition-all` surfaces across stage, history, and filmstrip flows, and removing the redundant history branch-summary rebuild so shell interactions stay lighter under real workspace load
    - upgraded visual readability across the stage and language surfaces by switching stage top-right chips and overflow actions to higher-contrast solid treatments, improving dark-theme signal contrast, and moving the language selector off the frosted overlay shell onto a clearer solid panel contract
    - simplified composer chrome by removing the prompt-panel `Compose` eyebrow plus the separate right-side `Actions` / `Create` heading block, while keeping the action controls in place so the composer reads as one cleaner workspace-owned surface

## v3.1.6 - 2026-04-01

- Release title: Nano Banana Ultra 3.1.6 - Compact Thumbnail & Stage Context Completion
- Release summary:
    - completed the compact-thumbnail and stage-context slice by turning `Recent Turns` and embedded `Gallery` history cards into scan-and-switch tokens, removing prompt preview from the main workspace surfaces, and keeping prompt detail viewer-owned instead of letting thumbnails or the stage act like mini detail cards
    - added the selected-item dock beside the history area so history-turn metadata and history-turn actions now live in dedicated `Selected Item Summary Strip` and `Selected Item Action Bar` surfaces rather than staying embedded in thumbnail overlays, while restoring branch-rename applicability so `Rename Branch` only appears when a real rename target exists
    - upgraded the main stage top-right into a compact current-stage context and quick-action cluster, preserved source and branch context during active generation, and finished the responsive overflow contract so both the selected-item dock and the stage cluster now follow explicit wide / medium / compact visibility priorities instead of relying on scroll-only or breakpoint-only fallbacks
    - tightened selection and source ownership across restore and browsing flows by aligning filmstrip selection to `selectedHistoryId`, preserving exact staged-source semantics when browsing diverges from the current stage, fixing the failed-history selection crash path, and removing prompt leakage from stage, filmstrip, and gallery image `alt` surfaces

## v3.1.5 - 2026-03-31

- Release title: Nano Banana Ultra 3.1.5 - Shell Polish & Queue Modal Cleanup
- Release summary:
    - tightened the top workspace launcher strip into a denser summary-first row, clarified the `Current Work` / `Response` / `Source Trail` ownership model, split their active-signal logic, renamed the English `Answer` surface to `Response`, and reduced the remaining shell gutters so the workspace reads as one tighter product shell
    - reorganized the right-side workspace support flow by moving `Recent Turns` above `Versions`, restyling and compacting the `Versions` summary actions, promoting `Gallery` out of the composer and then embedding the gallery surface directly into the support rail instead of keeping it behind the old modal launcher
    - simplified workflow detail ownership by compacting the reused context rail inside the detail modal and removing repeated workflow summary and latest-thought blocks, while merging returned thoughts into the main chronological workflow event stream
    - promoted `Queued Batch Jobs` into its own detail modal and hardened the queue workflow end to end: documented the 24-hour target versus 48-hour expiry contract in the local Gemini skill, surfaced active age warnings for long-running jobs, tightened queued image request validation, and cleaned up the modal framing so the shared title/description no longer repeat while the embedded panel keeps extra bottom breathing room
    - hardened restored workspace media handling by filtering empty viewer image URLs out of snapshots and replacing missing history, filmstrip, and queued-result thumbnails with explicit placeholders instead of letting restored browsers hit the empty-`img src` path

## v3.1.4 - 2026-03-31

- Release title: Nano Banana Ultra 3.1.4 - Shell, Restore & Queue Batch Hardening
- Release summary:
    - reorganized the top workspace shell around summary-first ownership: `Current Work` is now a single-line live-status card with a thought-aware indicator, while `Answer`, `Source Trail`, and `Versions` open dedicated detail modals instead of carrying their full content inline
    - moved heavyweight workflow, provenance, and version detail out of the compact summaries, including keeping `Workspace Snapshot` import/export controls inside the `Versions` detail modal and preserving full current-stage source routing, lineage context, and the full thoughts stack inside the workflow detail view
    - tightened overflow and mobile-fit behavior across the restored shell surfaces, generated-image overlays, structured-output menus, tooltip panels, and shared scroll containers so the compact shell stays readable without viewport-breaking UI states
    - split restore-time runtime hydration from save/export compaction so restored workspaces keep the selected turn and official-conversation image chain needed for viewer access and `priorTurns` continuation requests, while persisted snapshots still strip quota-heavy inline generated payloads wherever a file-backed or compact form should be used
    - fixed file-backed queue batch submission from restored stage sources by keeping the browser payload on `/api/load-image?filename=...` and resolving that reference into inline Gemini bytes only at the backend request boundary, avoiding a return to retained frontend base64 state

## v3.1.3 - 2026-03-30

- Release title: Nano Banana Ultra 3.1.3 - Restore & Payload Hardening
- Release summary:
    - reduced long-session slowdown by avoiding retained inline base64 for saved stage and viewer images when a saved file is available, so the main workspace no longer needs to keep full image data URLs in long-lived UI state after auto-save succeeds
    - redacted inline image payloads from viewer, provenance, and structured-output text surfaces so raw `data:image/...;base64,...` blobs no longer spill into the right-side inspection panels or other text-driven UI paths
    - aligned restore notice gating with the same restorable-content detection used by snapshot migration and import flows, so restored prompts, workflow logs, queued jobs, and other non-empty workspace states no longer silently skip the restore notice just because they lack visible viewer images or staged assets
    - hardened thought-signature handling by summarizing opaque signature payloads in viewer and provenance session-hint surfaces, and by stripping oversized raw `thoughtSignature` blobs from stored history and workspace session hints while preserving the lightweight `thoughtSignatureReturned` continuity signal

## v3.1.2 - 2026-03-30

- Release title: Nano Banana Ultra 3.1.2 - Versions & Viewer Refinement
- Release summary:
    - moved `Export Workspace` and `Import Workspace` out of the composer and into the history-owned `Versions` surface, adding a titled `Workspace Snapshot` strip and restoring a clearer multi-layer shell around active-branch and lineage sections
    - simplified the single-image viewer by removing redundant header copy, moving the red close action fully outside the modal shell, and keeping the dialog labeled through accessibility metadata rather than visible chrome
    - made the viewer sidebar independently scrollable, introduced the reusable `nbu-scrollbar-subtle` scrollbar utility, aligned legacy thin-scroll surfaces to the same understated treatment, updated localized snapshot-strip copy, and removed the banana emoji from the document title so browser chrome now reads `Nano Banana Ultra`

## v3.1.1 - 2026-03-30

- Release title: Nano Banana Ultra 3.1.1 - Workspace Layout Refinement
- Release summary:
    - this patch release is primarily a layout and density refinement pass on top of the 3.1 product-facing workspace baseline rather than a new workflow or feature release
    - tightened and aligned the main workspace surfaces so `Recent Turns`, `Versions`, side tools, stage wrappers, answer placeholders, and composer sections now share the same compact visual contract
    - applied the same layout standard to modal, picker-sheet, import, restore, viewer, rename, advanced-settings, confirm, and loading overlays so the whole workspace reads as one consistent shell family

## v3.1.0 - 2026-03-30

- Release title: Nano Banana Ultra 3.1.0 - Product-Facing Workspace Baseline
- Release summary:
    - completed the shift away from engineering-oriented shell framing and locked the product-facing workspace contract: a health-only header, `Current Work` for live process and thoughts, `Answer` for result delivery, evidence-first `Sources & Citations`, and history-owned versions
    - closed the remaining post-Phase-F restore regressions by fixing the `Queue Batch Job` tooltip accessible-name collision and restoring the live provenance surfaces that workspace restore flows still depend on, including attribution overview rows, status strips, uncited-source cards, reuse previews, and compare summaries
    - consolidated maintained user guidance into `README.md` and removed the separate `USER_MANUAL.zh-TW.md` so 3.1 product docs live in one place instead of splitting between the product README and a secondary manual

## v3.0.5 - 2026-03-29

- Release title: Nano Banana Ultra 3.0.5 - Panel Simplification & Restore Regression Update
- Release summary:
    - removed redundant helper copy across panel surfaces and moved high-value guidance into reusable info-tooltips instead of keeping long inline instructions visible by default
    - flattened disclosure shells in workspace insights, provenance, viewer, and import review surfaces where collapsed and expanded states were effectively showing the same information
    - moved `Queue Batch Job` mode guidance beside the action as an info icon, simplified duplicated thoughts presentation into a single readable block, and made tooltip panels easier to read with fully opaque backgrounds

## v3.0.4 - 2026-03-29

- Release title: Nano Banana Ultra 3.0.4 - Square Stage Layout Update
- Release summary:
    - locked the main generated-image stage to a square frame so portrait outputs no longer stretch the workspace and force extra scrolling
    - applied the same square-stage layout contract to the empty, loading, and error states so the focus surface keeps a stable footprint throughout the workflow

## v3.0.3 - 2026-03-29

- moved `Workspace Context` out of the desktop sticky side rail and into the main reading flow directly between `Response` and `Recent Turns`
- aligned desktop and mobile to share the same collapsible `Workspace Context` container instead of maintaining separate always-open desktop and mobile-only disclosure paths
- moved `Image Tools` into the main image workspace support rail so tool actions sit beside the focus surface instead of competing with context placement above the canvas
- replaced the long desktop right-rail presentation with a single summary-first entry point that reduces the feeling of floating context cards across unrelated sections
- hardened the auto-save failure persistence path so unsaved inline generated/history payloads no longer get written into local snapshots, shared backups, or exported workspace documents, while current-session viewing still keeps working and uploaded reference assets remain restorable

## v3.0.2 - 2026-03-26

- Release title: Nano Banana Ultra 3.0.2 - i18n Chunking & Restore Fixture Hardening
- Release summary:
    - removed the Vite chunk-size warning by taking lineage fallback labels out of the translation runtime graph and splitting locale payloads into dedicated i18n chunks
    - switched runtime localization to lazy-load non-English dictionaries on demand while keeping English eager, reducing the default bundle cost without changing translation call sites
    - moved restore and import snapshot fixtures out of `output/` into `e2e/fixtures/restore` so restore and import paths no longer depend on runtime artifact directories
    - restored and normalized the dedicated restore fixtures used by smoke, variant, provenance, official conversation, invalid import, and shared-context paths

## v3.0.1 - 2026-03-26

- Release title: Nano Banana Ultra 3.0.1 - Workspace Shell Clarity Update
- Release summary:
    - completed the post-3.0.0 workspace shell refinement plan across Sessions A-I without reopening the underlying continuity, restore, provenance, or picker-state architecture
    - moved visible ownership of `Model`, `Ratio`, `Size`, and `Qty` into the composer so setup now starts where prompt writing and generation actions already live
    - added a composer-owned `Reference Tray` strip directly under the helper row so reference state stays near the prompt instead of being split across header and side surfaces
    - simplified the top header into a compact global bar that keeps brand, theme, language, and console status without competing as a second settings surface
    - trimmed the side tool panel into image tools only, keeping upload, editor, and SketchPad actions while removing stale reference-surface ownership and related dead prop wiring
    - regrouped the right rail into `Current Work`, `Versions`, `Sources & Citations`, and `Activity` so the workspace reads more like a product flow and less like an engineering dashboard
    - softened first-read shell wording across the regrouped insights rail and side tools, including review/session/history/version phrasing that better matches normal-user mental models
    - closed translation parity for the new shell groupings and wording across all supported locales, including Japanese, Korean, Spanish, French, German, Russian, Traditional Chinese, and Simplified Chinese

## v3.0.0 - 2026-03-26

- Commit: `98c8ece`
- Release title: Nano Banana Ultra 3.0.0 - Continuity Workspace Release
- Tag subject: `v3.0.0: continuity workspace, structured outputs, queued batch, and restore hardening`
- Release notes summary:
    - rebuilt the product around a clearer workspace shell: top `Model Output`, center history canvas, right-side context and tools, and bottom composer
    - added dedicated shell surfaces such as `WorkspaceResponseRail`, `WorkspaceHistoryCanvas`, `WorkspaceInsightsSidebar`, `WorkspaceSideToolPanel`, `WorkspaceViewerOverlay`, `WorkspacePickerSheet`, `WorkspaceImportReview`, `WorkspaceRestoreNotice`, `SessionReplayDialog`, and `BranchRenameDialog`
    - removed older duplicated shell families so secondary surfaces route back to history ownership instead of exposing competing direct actions
    - made official conversation continuity first-class across generation, history, sidebar, replay, restore, and snapshot persistence
    - expanded branch and source-state workflows with clearer `open`, `open latest`, `continue latest`, source-active, branch rename, and lineage routing semantics
    - added a formal session replay path and strengthened import, restore, reopen, and active-source continuity behavior across the app
    - introduced preset-based structured outputs as a shipped product feature instead of an ad hoc response path
    - shipped the initial structured-output presets `scene-brief`, `shot-plan`, `prompt-kit`, `quality-check`, `delivery-brief`, `variation-compare`, and `revision-brief`
    - added structured-output rendering in both the response rail and viewer overlay, with copy JSON, copy text, and export actions plus richer preset-specific presentation ordering
    - turned structured outputs into reusable workflow artifacts by adding prompt-draft assembly, append/replace actions, and clearer guide-card onboarding in advanced settings
    - added an official queued-batch workflow with submit, refresh, cancel, import, import-ready summaries, grouped monitor/results actions, and per-job event timelines
    - persisted queued batch jobs through workspace snapshots and restore flows, including imported queued results entering normal history with lineage-aware labels
    - improved queued-batch support for staged follow-up and editor-based image-conditioned requests while keeping batch behavior aligned with official API constraints
    - substantially upgraded grounding and provenance UX with summary-first detail surfaces, compare flows, linked-source inspection, bundle/source drill-down, and composer reuse guidance
    - strengthened result and stage semantics so grounding status, workflow state, thoughts, session hints, and provenance context read consistently across stage, rail, sidebar, and viewer
    - hardened local workspace persistence by compacting inline snapshot payloads, favoring file-backed image restore when `savedFilename` is available, and failing soft on storage quota pressure
    - carried `savedFilename` and related asset metadata through stage assets, history assets, restore flows, and snapshot migration so restored workspaces can recover images more safely
    - centralized capability truth and model constraints, improving shared handling of model support, request assembly, and backend/frontend consistency
    - modularized the translation system into per-locale files and completed a broad 9-language shell wording convergence pass across restore, replay, provenance, queue, viewer, history, and composer surfaces
    - normalized owner-route and continuity wording across the product so compact secondary surfaces read as guided routes back into history rather than parallel execution surfaces
    - introduced a more deliberate visual system with shared shell surface tokens, overlay tokens, summary-first disclosure patterns, and theme-safe modal behavior including local theme toggles on blocking overlays
    - moved Advanced settings into a dedicated modal workflow and exposed the same entry path from the composer, shared controls, editor, and SketchPad
    - extracted substantial orchestration out of `App.tsx` into focused hooks for queue workflow, stage/viewer behavior, transient UI state, shell utilities, generation context, snapshot actions, and related view-model assembly
    - added or expanded major supporting docs for shell decisions, implementation structure, package ownership, and internal workspace guidance to match the shipped 3.x workspace architecture

## v2.5.1 - 2026-03-11

- Commit: `244a32e`
- Release title: Dev Server Port Optimization
- Tag subject: `v2.5.1: Port optimization and startup script refinement`
- Release notes summary:
    - fixed port collision issues
    - refined startup scripts

## v2.5.0 - 2026-03-10

- Commit: `fcc5837`
- Release title: System Status Monitor & Secure API Integration
- Tag subject: `v2.5.0: System Status Monitor & Secure API Integration`
- Release notes summary:
    - added a real-time system status monitor for Local API and Gemini key state
    - added multi-language support across 9 languages for the status surface
    - moved API key handling to backend health checks so keys are not exposed in the browser bundle
    - updated Gemini model naming to official versions
    - added health-check, preview, and security documentation
    - added structured error logging, locale normalization, z-index cleanup, and refactoring work

## v2.4.1 - 2026-03-05

- Commit: `019c26c`
- Release title: Enhanced UI consistency & Global Settings Sync
- Tag subject: `v2.4.1: Enhanced UI consistency, tooltips, global settings sync, and removed lock features`
- Release notes summary:
    - added consistent tooltips across SketchPad and ImageEditor controls in all supported languages
    - synchronized global theme and language settings across the app, including SketchPad
    - improved UI layering so global controls stay above modals and the log console hides during SketchPad sessions
    - removed the manual parameter lock feature for a simpler workflow
    - fixed duplicate translation-key issues and updated labels such as `Reference Images`

## v2.4.0 - 2026-03-05

- Commit: `979bc38`
- Release title: Editor Layout Refinements & Fine-tuned Model Limits
- Tag subject: `v2.4.0: Editor Layout Fixes & Official Model Input Limits`
- Release notes summary:
    - refined the Interactive Image Editor sidebar layout and compact spacing
    - implemented official reference-image limits for generate mode versus editor mode
    - fixed the fullscreen editor sidebar overlay prominence issue

## v2.3.0 - 2026-03-04

- Commit: `f763213`
- Release title: UI Refinements & Global i18n
- Tag subject: `docs: Reorder README to place English section before Traditional Chinese`
- Release notes summary:
    - added a custom model selector with short and full model names
    - corrected sidebar layout issues for resolution and quantity controls
    - expanded prompt templates and translations across 9 languages
    - replaced native browser select inputs with custom UI components

## v2.2.0 - 2026-03-04

- Commit: `d3d92df`
- Release title: 9999 Prompt History Limit & Smart Rendering
- Tag subject: `Release v2.2.0 - Expanded Local History to 9999 items with optimized UI rendering`
- Release notes summary:
    - expanded local prompt history capacity to 9,999 records
    - limited dropdown rendering to the newest items to avoid UI lag with large histories

## v2.1.0 - 2026-03-02

- Commit: `46e5ff3`
- Release title: Sidebar Fix & Local History
- Tag subject: `Release v2.1.0 - Full Mobile Sidebar Fix & Permanent Local Prompt History`
- Release notes summary:
    - moved prompt history persistence to local disk instead of browser cache
    - fixed mobile and tablet z-index issues around sidebar and modal rendering

## v2.0 - 2026-03-01

- Commit: `1e40672`
- Release title: Release v2.0
- Tag subject: `feat: implement dual reference trays with drag and drop`
- Release notes summary:
    - added support for all Gemini image model paths used by the project at that time
    - introduced dual reference trays with drag-and-drop handling

## v1.3 - 2026-02-25

- Commit: `503ce40`
- Release title: Release v1.3
- Tag subject: `feat: major project refresh update`
- Release notes summary:
    - major project refresh and rebuild wave

## v1.2.3 - 2025-12-25

- Commit: `55373eb`
- Release title: Nano-Banana-Ultra-v1.2.3
- Release channel: pre-release
- Release notes summary:
    - hot fix of v1.2.2

## v1.2.2 - 2025-12-25

- Commit: `754f5b4`
- Release title: Nano-Banana-Ultra-v1.2.2
- Release channel: pre-release
- Release notes summary:
    - improvements and fixes in editor mode

## v1.2.1 - 2025-12-20

- Commit: `057554a`
- Release title: Nano-Banana-Ultra-v1.2.1
- Release channel: pre-release
- Release notes summary:
    - enhanced the ImageEditor prompt column UI

## v1.2.0 - 2025-12-20

- Commit: `75f9b7f`
- Release title: Nano-Banana-Ultra-v1.2.0
- Release channel: pre-release
- Release notes summary:
    - added the doodle editing feature
    - improved translations
    - enhanced overall UI

## v1.1.3 - 2025-12-19

- Commit: `730e6ef`
- Release title: Nano-Banana-Ultra-v1.1.3
- Release channel: pre-release
- Release notes summary:
    - early image-generation capability release captured on GitHub Releases

## Notes

- `v1.2.3`, `v1.2.2`, `v1.2.1`, `v1.2.0`, and `v1.1.3` appear on the published GitHub Releases and Tags pages, but they are not present in the current local `git tag --list` output.
- `v2.3.0` local tag subject comes from the tagged commit message, while the published GitHub Release title provides the product-facing version name.
