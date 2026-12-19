// Single store for every render/quality setting that used to be scattered
// localStorage reads across the engine, the Scene, and the tool apps.
// Exports window.MtlxRenderSettings. Load before mtlx-engine.js.
(function () {
    'use strict';

    const SURFACES = ['viewer', 'compare', 'docs', 'graph', 'embed', 'scene'];
    const PROFILE_OF = { viewer: 'preview', compare: 'preview', docs: 'preview', graph: 'preview', embed: 'preview', scene: 'stage' };
    const LEVELS = ['performance', 'default', 'quality'];

    // Mirrors the Scene's Render settings tabs (js/usd-scene-app.jsx
    // RENDER_TABS): every surface lists rows in this group order, and
    // each row carries its own `order` within the group.
    const GROUPS = {
        display: { label: 'Display', order: 0 },
        lighting: { label: 'Lighting', order: 1 },
        effects: { label: 'Effects', order: 2 },
        geometry: { label: 'Geometry and Textures', order: 3 },
    };

    const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

    // Loose boolean spellings accepted by the URL query params that predate
    // this store (1/0, true/false, on/off, yes/no, any case); null when
    // unrecognized, mirroring parseBoolFlag in js/mtlx-engine.js.
    const parseBoolFlag = (raw) => {
        const s = String(raw).trim().toLowerCase();
        if (s === '1' || s === 'true' || s === 'on' || s === 'yes') return true;
        if (s === '0' || s === 'false' || s === 'off' || s === 'no') return false;
        return null;
    };

    // ---- Codecs: reproduce the exact spellings today's readers use. ----
    const CODECS = {
        bool01: {
            decode: (raw) => (raw === '1') ? true : (raw === '0') ? false : undefined,
            encode: (v) => (v ? '1' : '0'),
        },
        boolOn: {
            decode: (raw) => (raw === null || raw === undefined) ? undefined : raw !== '0',
            encode: (v) => (v ? '1' : '0'),
        },
        boolOnlyOne: {
            decode: (raw) => (raw === null || raw === undefined) ? undefined : raw === '1',
            encode: (v) => (v ? '1' : '0'),
        },
        boolTrueFalse: {
            decode: (raw) => (raw === null || raw === undefined || raw.trim() === '') ? undefined : raw !== 'false',
            encode: (v) => String(v !== false),
        },
        number: {
            decode: (raw, P) => {
                if (raw === null || raw === undefined || raw === '') return undefined;
                const n = Number(raw);
                return Number.isFinite(n) ? clamp(n, P.min, P.max) : undefined;
            },
            encode: (v, P) => String(clamp(Number(v) || 0, P.min, P.max)),
        },
        int: {
            decode: (raw, P) => {
                if (raw === null || raw === undefined || raw === '') return undefined;
                const n = Number(raw);
                return Number.isInteger(n) ? clamp(n, P.min, P.max) : undefined;
            },
            encode: (v, P) => String(clamp(Math.round(Number(v) || 0), P.min, P.max)),
        },
        // Options may be numbers (stored as their string); the option itself is returned.
        enum: {
            decode: (raw, P) => (raw === null || raw === undefined || !P.options) ? undefined : P.options.find((o) => String(o) === String(raw)),
            encode: (v, P) => { const hit = P.options && P.options.find((o) => String(o) === String(v)); return hit !== undefined ? hit : P.levels.default; },
        },
        // 'original' <-> Infinity; other values validated against P.options.
        sizeOrOriginal: {
            decode: (raw, P) => {
                if (raw === 'original') return Infinity;
                if (raw === null || raw === undefined || raw === '') return undefined;
                const n = Number(raw);
                return (P.options && P.options.indexOf(n) !== -1) ? n : undefined;
            },
            encode: (v) => (v === Infinity ? 'original' : String(Math.round(Number(v)))),
        },
        // Numeric GiB string, validated against P.options.
        gib: {
            decode: (raw, P) => {
                if (raw === null || raw === undefined || raw === '') return undefined;
                const n = Number(raw);
                return (P.options && P.options.indexOf(n) !== -1) ? n : undefined;
            },
            encode: (v) => String(Number(v)),
        },
        // One field of a JSON object stored under P.storage; the rest of
        // the object (other fields, e.g. debugView) is preserved on write.
        jsonField: {
            decode: (raw, P) => {
                if (raw === null || raw === undefined || raw === '') return undefined;
                try {
                    const obj = JSON.parse(raw);
                    if (!obj || typeof obj !== 'object') return undefined;
                    const v = obj[P.field];
                    return v === undefined ? undefined : v;
                } catch (e) { return undefined; }
            },
            encode: (v) => v,
        },
    };

    const validate = (P, value) => {
        switch (P.codec) {
            case 'bool01': case 'boolOn': case 'boolOnlyOne': case 'boolTrueFalse':
                return !!value;
            case 'number':
                return clamp(Number(value) || 0, P.min, P.max);
            case 'int':
                return clamp(Math.round(Number(value) || 0), P.min, P.max);
            case 'enum': {
                const hit = P.options && P.options.find((o) => String(o) === String(value));
                return hit !== undefined ? hit : P.levels.default;
            }
            case 'sizeOrOriginal':
                if (value === Infinity || String(value).toLowerCase() === 'original') return Infinity;
                { const n = Number(value); return (P.options && P.options.indexOf(n) !== -1) ? n : P.levels.default; }
            case 'gib':
                { const n = Number(value); return (P.options && P.options.indexOf(n) !== -1) ? n : P.levels.default; }
            case 'jsonField':
                return value;
            default:
                return value;
        }
    };

    // Manifest. P = { storage, field?, codec, legacy?, query?, options?,
    // min?, max?, levels }. Row = { key, label, group, type, apply, ui,
    // profiles: { preview?, stage? }, surfaces, embed?, legacyEvent?, ... }
    const NA = (reason) => ({ na: reason });
    const PLANNED = (phase) => ({ planned: phase });

    const ROWS = [
        {
            key: 'transparency', label: 'Force Transparency', group: 'effects', order: 9, type: 'bool', apply: 'renderMode', ui: true, experimental: true,
            hint: 'Render opacity/transmission with real alpha blending in previews. When off, previews match the standard MaterialX viewer (opaque). Applies immediately to open previews.',
            profiles: {
                preview: { storage: 'mtlxForceTransparency', codec: 'bool01', setter: 'setForceTransparency', levels: { performance: false, default: false, quality: false } },
                stage: { storage: 'mtlxUsdSceneTransparency', codec: 'bool01', legacy: ['mtlxForceTransparency'], migrateLegacy: true, ui: { label: 'Transparency', experimental: true, hint: 'Render opacity/transmission authored by scene materials. When off, transparent materials render opaque. Staged: takes effect on Apply.' }, levels: { performance: false, default: true, quality: true } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
            embed: { attr: 'forcetransparency', live: true },
        },
        {
            key: 'transmission', label: 'Transmission', group: 'effects', order: 9.5, type: 'enum', options: ['scalar', 'rgbt'], apply: 'regenerate', ui: false, experimental: true,
            optionLabels: { scalar: 'Scalar alpha', rgbt: 'RGB transmission' },
            hint: 'How transparent surfaces composite under transparency: one alpha value (the MaterialX viewer) or a per-channel RGB transmission tint (the Scene). Takes effect on the next material build.',
            // No storage: the value is the level's or an in-memory set(), so a
            // stored choice can never carry a Quality effect into Default or an embed.
            profiles: {
                preview: { codec: 'enum', options: ['scalar', 'rgbt'], levels: { performance: 'scalar', default: 'scalar', quality: 'rgbt' } },
                // The Scene always composites RGB-T; a single option keeps it fixed.
                stage: { codec: 'enum', options: ['rgbt'], levels: { performance: 'rgbt', default: 'rgbt', quality: 'rgbt' } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'displacement', label: 'Displacement', group: 'geometry', order: 3, type: 'bool', apply: 'geometry', ui: true,
            hint: "Moves the mesh by the material's displacement; the material itself is unchanged.",
            profiles: {
                preview: { storage: 'mtlxDisplacement', codec: 'boolOn', query: 'displacement', queryDecode: parseBoolFlag, setter: 'setDisplacementEnabled', levels: { performance: true, default: true, quality: true } },
                stage: { storage: 'mtlx_scene_displacement', codec: 'boolOn', legacy: ['mtlxDisplacement'], migrateLegacy: 'once', ui: { hint: 'Moves geometry bound to a displaced MaterialX material. Staged: takes effect on Apply.' }, levels: { performance: false, default: true, quality: true } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: NA("docs previews render a single node's output, so no displacement shader is ever bound"), graph: 'yes', embed: 'yes', scene: 'yes' },
            embed: { attr: 'displacement', live: true },
        },
        {
            key: 'displacementNormals', label: 'Displacement Normals', group: 'geometry', order: 10, type: 'enum', options: ['mesh', 'analytic'], apply: 'geometry', ui: false,
            profiles: {
                preview: { storage: 'mtlxDisplacementNormals', codec: 'enum', options: ['mesh', 'analytic'], query: 'displacementnormals', setter: 'setDisplacementNormalsMode', levels: { performance: 'mesh', default: 'mesh', quality: 'mesh' } },
                // Shared with the preview (P6 S5): the Scene follows the engine's live mode, as it always did.
                stage: { storage: 'mtlxDisplacementNormals', codec: 'enum', options: ['mesh', 'analytic'], levels: { performance: 'mesh', default: 'mesh', quality: 'mesh' } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: NA("docs previews render a single node's output, so no displacement shader is ever bound"), graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'previewSubdivision', label: 'Subdivision', group: 'geometry', order: 11, type: 'number', min: 0, max: 3, step: 1, apply: 'geometry', ui: true,
            control: 'select', options: [0, 1, 2, 3],
            optionLabels: { 0: 'Off', 1: '1', 2: '2', 3: '3' },
            hint: 'Applied to preview geometry when the material has displacement; each level is 4x triangles, capped at 1.5M.',
            profiles: {
                preview: { storage: 'mtlxPreviewSubdivision', codec: 'int', min: 0, max: 3, query: 'previewsubdivision', setter: 'setPreviewSubdivisionLevel', levels: { performance: 2, default: 2, quality: 2 } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: NA("docs previews render a single node's output, so no displacement shader is ever bound"), graph: 'yes', embed: 'yes', scene: NA('the Scene uses displacementSubdivision') },
            embed: { attr: 'previewsubdivision', live: true },
        },
        {
            key: 'textureAnisotropy', label: 'Texture Anisotropy', group: 'geometry', order: 13, type: 'number', min: 1, max: 16, apply: 'texture', ui: true,
            control: 'select', options: [1, 2, 4, 8, 16],
            hint: 'Anisotropic filtering samples for grazing-angle textures. Higher looks sharper at oblique angles and costs more bandwidth.',
            profiles: {
                preview: { storage: 'mtlx_texture_anisotropy', codec: 'int', min: 1, max: 16, setter: 'setTextureAnisotropy', levels: { performance: 8, default: 8, quality: 8 } },
                stage: { storage: 'mtlx_scene_texture_anisotropy', codec: 'int', min: 1, max: 16, levels: { performance: 8, default: 8, quality: 8 } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'heightToNormalTexel', label: 'Height-to-Normal Texel Space', group: 'effects', order: 20, type: 'bool', apply: 'regenerate', ui: false, experimental: true,
            profiles: {
                preview: { storage: 'mtlxHeightToNormalTexel', codec: 'bool01', query: 'heightToNormalTexel', queryDecode: (raw) => raw === '1', setter: 'setHeightToNormalTexel', levels: { performance: false, default: false, quality: false } },
                stage: { storage: 'mtlxHeightToNormalTexel', codec: 'bool01', levels: { performance: false, default: false, quality: false } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'diffuseEnv', label: 'Diffuse Environment Method', group: 'effects', order: 10, type: 'enum', options: ['convolve', 'sh'], apply: 'environment', ui: true,
            optionLabels: { convolve: 'Convolve', sh: 'Spherical Harmonics' },
            hint: 'Cosine-convolves the environment instead of a 9 term spherical harmonic fit. More accurate diffuse under small bright lights.',
            profiles: {
                preview: { storage: 'mtlx_diffuse_env', codec: 'enum', options: ['convolve', 'sh'], query: 'diffuseEnv', queryDecode: (raw) => (raw === 'sh' ? 'sh' : 'convolve'), setter: 'setDiffuseEnvMethod', levels: { performance: 'convolve', default: 'convolve', quality: 'convolve' } },
                stage: { storage: 'mtlx_scene_diffuse_env', codec: 'enum', options: ['convolve', 'sh'], legacy: ['mtlx_diffuse_env'], migrateLegacy: 'once', ui: { label: 'Convolved diffuse environment', asBool: { on: 'convolve', off: 'sh' } }, levels: { performance: 'convolve', default: 'convolve', quality: 'convolve' } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'displayTransform', label: 'View Transform', group: 'display', order: 0, type: 'enum', options: ['srgb', 'aces', 'neutral', 'lin_rec709'], apply: 'uniform', ui: true,
            optionLabels: { srgb: 'sRGB', aces: 'ACES', neutral: 'Neutral', lin_rec709: 'lin_rec709' },
            hint: 'How the linear render is encoded for display. sRGB matches the official MaterialX viewer (no tone mapping).',
            profiles: {
                preview: { storage: 'mtlx_display_transform', codec: 'enum', options: ['srgb', 'aces', 'neutral', 'lin_rec709'], setter: 'setDisplayTransform', levels: { performance: 'srgb', default: 'srgb', quality: 'srgb' } },
                stage: { storage: 'mtlx_scene_display_transform', codec: 'enum', options: ['srgb', 'aces', 'neutral', 'lin_rec709'], ui: { label: 'Display transform', experimental: true, options: ['neutral', 'aces', 'srgb', 'lin_rec709'], hint: 'How the linear render is encoded for display. Neutral rolls highlights off while keeping hue; sRGB clips at 1.0 and matches the official MaterialX viewer.' }, levels: { performance: 'neutral', default: 'neutral', quality: 'neutral' } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'displayExposure', label: 'Camera Exposure', group: 'display', order: 3, type: 'number', min: -8, max: 8, step: 0.25, unit: 'EV', apply: 'uniform', ui: true,
            hint: 'Scales the whole image before the display transform, the way a camera would.',
            profiles: {
                preview: { storage: 'mtlx_display_exposure', codec: 'number', min: -8, max: 8, setter: 'setDisplayExposure', levels: { performance: 0, default: 0, quality: 0 } },
                stage: { storage: 'mtlx_scene_display_exposure', codec: 'number', min: -8, max: 8, legacy: ['mtlx_display_exposure'], migrateLegacy: 'once', ui: { label: 'Camera exposure', decimals: 2, hint: 'Scales the whole image before the display transform, the way a camera would. The exposure in Environment settings only scales the image based lighting.' }, levels: { performance: 0, default: 0, quality: 0 } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'keyLight', label: 'Extract key light', group: 'lighting', order: 10, type: 'bool', apply: 'environment', ui: true,
            hint: 'Automatically extract a strong sun into a directional light so sharp highlights stay crisp (rebuilds the environment).',
            profiles: {
                preview: { storage: 'mtlx_env_keylight', codec: 'boolOn', setter: 'setKeyLightEnabled', levels: { performance: true, default: true, quality: true } },
                stage: { storage: 'mtlx_scene_key_light', codec: 'boolOn', legacy: ['mtlx_env_keylight'], migrateLegacy: 'once', levels: { performance: true, default: true, quality: true } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'geometry', label: 'Preview Geometry', group: 'geometry', order: 12, type: 'enum',
            options: ['shaderball-scene', 'shaderball', 'shaderball-mtlx', 'sphere', 'cube', 'cloth', 'buffer2d', 'custom'],
            apply: 'geometry', ui: true,
            profiles: {
                preview: {
                    storage: 'mtlx_geom_global', codec: 'enum',
                    options: ['shaderball-scene', 'shaderball', 'shaderball-mtlx', 'sphere', 'cube', 'cloth', 'buffer2d', 'custom'],
                    legacy: ['mtlx_preview_geom_choice', 'mtlx_graph_preview_geom'],
                    // 'custom' is registry-local and session-only; a stored or
                    // legacy value that decodes into it counts as undefined,
                    // same as the old initGlobalGeom/legacy-seed skip.
                    rejectStored: ['custom'],
                    setter: 'setGlobalGeom',
                    levels: { performance: 'shaderball-scene', default: 'shaderball-scene', quality: 'shaderball-scene' },
                },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: NA('stage geometry is authored') },
        },
        {
            key: 'graphCompoundCompile', label: 'Compound compile', group: 'effects', order: 21, type: 'bool', apply: 'regenerate', ui: true, experimental: true,
            hint: "Wraps the document's root-level shading network in a temporary node definition so the GPU driver compiles it as one function. Measured 6x faster compiles on large closure networks; parameter edits stay live. Connections and node edits still recompile as before.",
            profiles: {
                preview: { storage: 'mtlx_graph_preview_compound', codec: 'boolOnlyOne', levels: { performance: false, default: false, quality: false } },
            },
            surfaces: {
                viewer: NA('only the Graph Editor compiles compound taps'), compare: NA('only the Graph Editor compiles compound taps'),
                docs: NA('only the Graph Editor compiles compound taps'), graph: 'yes',
                embed: NA('only the Graph Editor compiles compound taps'), scene: NA('only the Graph Editor compiles compound taps'),
            },
        },

        // ---- View-scoped rows (persist: 'view'): per render-view state,
        // never localStorage, applied by the caller's own env import/reset
        // logic rather than a single engine setter. ----
        {
            key: 'backdrop', label: 'Backdrop', group: 'display', order: 13, type: 'enum',
            options: ['studio', 'studio-dark', 'environment', 'none'], apply: 'renderMode', ui: true, persist: 'view',
            optionLabels: { studio: 'Studio', 'studio-dark': 'Studio (Dark)', environment: 'Environment', none: 'None' },
            hint: 'Studio: a white room. Environment: the HDRI as background. None: a dark void.',
            profiles: {
                preview: { codec: 'enum', options: ['studio', 'studio-dark', 'environment', 'none'], levels: { performance: 'studio', default: 'studio', quality: 'studio' } },
                stage: { codec: 'enum', options: ['studio', 'studio-dark', 'environment', 'none'], levels: { performance: 'studio', default: 'studio', quality: 'studio' } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
            embed: { attr: 'backdrop' },
        },
        {
            key: 'envRotation', label: 'Environment rotation', group: 'lighting', order: 11, type: 'number',
            min: 0, max: 360, step: 1, unit: 'deg', apply: 'environment', ui: true, persist: 'view',
            profiles: {
                preview: { codec: 'number', min: 0, max: 360, levels: { performance: 0, default: 0, quality: 0 } },
                stage: { codec: 'number', min: 0, max: 360, ui: { decimals: 0 }, levels: { performance: 0, default: 0, quality: 0 } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'envExposure', label: 'Environment exposure', group: 'lighting', order: 12, type: 'number',
            min: -3, max: 3, step: 0.1, unit: 'EV', apply: 'environment', ui: true, persist: 'view',
            profiles: {
                preview: { codec: 'number', min: -3, max: 3, levels: { performance: 0, default: 0, quality: 0 } },
                stage: { codec: 'number', min: -3, max: 3, ui: { label: 'Exposure', decimals: 1 }, levels: { performance: 0, default: 0, quality: 0 } },
            },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
            embed: { attr: 'exposure' },
        },

        // ---- Stage-profile rows (js/usd-scene-renderer.js / js/usd-scene-app.jsx) ----
        {
            key: 'textureMaxSize', label: 'Texture resolution', optionLabels: { 512: '512 px', 1024: '1024 px', 2048: '2048 px', 4096: '4096 px', Infinity: 'Original' }, hint: 'The maximum size each texture loads at. Higher values show finer detail in color, normal and roughness maps, but loading takes longer and uses more memory. If all textures together would go over Texture memory, they load smaller than this. Staged: takes effect on Apply.', group: 'geometry', order: 0, type: 'enum', options: [512, 1024, 2048, 4096, Infinity], apply: 'reload', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_texture_size', codec: 'sizeOrOriginal', options: [512, 1024, 2048, 4096, Infinity], levels: { performance: 512, default: 2048, quality: 4096 } } },
            surfaces: { viewer: NA('the Material Viewer has no scene texture budget'), compare: NA('the Material Viewer has no scene texture budget'), docs: NA('the Material Viewer has no scene texture budget'), graph: NA('the Material Viewer has no scene texture budget'), embed: NA('the Material Viewer has no scene texture budget'), scene: 'yes' },
        },
        {
            key: 'textureBudgetGib', label: 'Texture memory', optionLabels: { 1: '1 GB', 2: '2 GB', 4: '4 GB' }, hint: 'How much memory all scene textures may use. Over the limit, all textures load at a lower resolution (1024, then 512 px) until they fit; if they still do not fit, the rest are left out (default values, grey UDIM tiles). Too high a value can exceed GPU memory and blank the view. Staged: takes effect on Apply.', group: 'geometry', order: 1, type: 'enum', options: [1, 2, 4], apply: 'reload', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_texture_budget', codec: 'gib', options: [1, 2, 4], levels: { performance: 1, default: 1, quality: 4 } } },
            surfaces: { viewer: NA('the Material Viewer has no scene texture budget'), compare: NA('the Material Viewer has no scene texture budget'), docs: NA('the Material Viewer has no scene texture budget'), graph: NA('the Material Viewer has no scene texture budget'), embed: NA('the Material Viewer has no scene texture budget'), scene: 'yes' },
        },
        {
            key: 'subdivision', label: 'Subdivision', hint: 'Loop-subdivides catmullClark meshes for preview; the runtime cannot expose the cage, so this approximates the limit surface. Staged: reloads the stage on Apply.', group: 'geometry', order: 2, type: 'number', min: 0, max: 2, apply: 'reload', ui: true,
            control: 'select', options: [0, 1, 2], optionLabels: { 0: 'Off', 1: '1', 2: '2' },
            profiles: { stage: { storage: 'mtlx_scene_subdivision', codec: 'int', min: 0, max: 2, levels: { performance: 0, default: 0, quality: 2 } } },
            surfaces: { viewer: NA('the Material Viewer has no stage subdivision'), compare: NA('the Material Viewer has no stage subdivision'), docs: NA('the Material Viewer has no stage subdivision'), graph: NA('the Material Viewer has no stage subdivision'), embed: NA('the Material Viewer has no stage subdivision'), scene: 'yes' },
        },
        {
            key: 'shadows', label: 'Shadows', experimental: true, hint: 'Up to 32 shadow faces, packed into one shadow atlas, chosen by the light they deliver to sampled receivers. The atlas is rebuilt when the camera or lighting changes. Staged: takes effect on Apply.', group: 'lighting', order: 2, type: 'bool', apply: 'renderMode', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_shadows', codec: 'boolOnlyOne', levels: { performance: false, default: false, quality: true } } },
            surfaces: { viewer: PLANNED('follow-up: preview shadow atlas'), compare: PLANNED('follow-up: preview shadow atlas'), docs: PLANNED('follow-up: preview shadow atlas'), graph: PLANNED('follow-up: preview shadow atlas'), embed: PLANNED('follow-up: preview shadow atlas'), scene: 'yes' },
        },
        {
            key: 'ao', label: 'Ambient occlusion', experimental: true, hint: 'Environment light reaches every surface equally, including ones facing a wall, which makes interiors read flat. This estimates how much sky each pixel can actually see. Staged: takes effect on Apply.', group: 'effects', order: 0, type: 'bool', apply: 'renderMode', ui: true, samplers: 1, dropKey: 'skipSsao',
            profiles: { preview: { codec: 'bool01', hidden: true, levels: { performance: false, default: false, quality: true } }, stage: { storage: 'mtlx_scene_ao', codec: 'boolOnlyOne', levels: { performance: false, default: false, quality: true } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'skyVis', label: 'Sky visibility', experimental: true, hint: 'Environment light has no visibility term, so a wall does not block the sky and interiors read flat and overlit. This bakes how much sky each part of the stage can see into a coarse volume. Staged: takes effect on Apply.', group: 'lighting', order: 3, type: 'bool', apply: 'renderMode', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_skyvis', codec: 'boolOnlyOne', levels: { performance: false, default: false, quality: true } } },
            surfaces: { viewer: NA('the Material Viewer has no room-scale visibility bake'), compare: NA('the Material Viewer has no room-scale visibility bake'), docs: NA('the Material Viewer has no room-scale visibility bake'), graph: NA('the Material Viewer has no room-scale visibility bake'), embed: NA('the Material Viewer has no room-scale visibility bake'), scene: 'yes' },
        },
        {
            key: 'displacementSubdivision', label: 'Displacement subdivision', optionLabels: { follow: 'Follow stage', 0: 'Off', 1: '1', 2: '2', 3: '3' }, hint: 'Subdivision applied to meshes bound to displaced MaterialX materials. Staged: takes effect on Apply.', group: 'geometry', order: 4, type: 'enum', options: ['follow', 0, 1, 2, 3], apply: 'reload', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_displacement_subdivision', codec: 'enum', options: ['follow', 0, 1, 2, 3], levels: { performance: 'follow', default: 'follow', quality: 3 } } },
            surfaces: { viewer: NA('the Material Viewer uses previewSubdivision'), compare: NA('the Material Viewer uses previewSubdivision'), docs: NA('the Material Viewer uses previewSubdivision'), graph: NA('the Material Viewer uses previewSubdivision'), embed: NA('the Material Viewer uses previewSubdivision'), scene: 'yes' },
        },
        {
            key: 'triangleLimits', label: 'Triangle limits', hint: 'Skips or lowers subdivision and displacement detail that would exceed 700,000 triangles per mesh or 6,000,000 per scene. Turning this off can run out of memory or freeze the tab on heavy scenes. Staged: reloads the stage on Apply.', group: 'geometry', order: 5, type: 'bool', apply: 'reload', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_triangle_limits', codec: 'boolTrueFalse', levels: { performance: true, default: true, quality: false } } },
            surfaces: { viewer: NA('the Material Viewer has no stage triangle budget'), compare: NA('the Material Viewer has no stage triangle budget'), docs: NA('the Material Viewer has no stage triangle budget'), graph: NA('the Material Viewer has no stage triangle budget'), embed: NA('the Material Viewer has no stage triangle budget'), scene: 'yes' },
        },
        {
            key: 'bounce', label: 'Diffuse bounce', experimental: true, hint: 'Environment light is not reflected back off the room, so shadowed sides and corners lose the light the walls and floor bounce onto them. This bakes a coarse estimate of that bounce and adds it back where the sky is blocked. Staged: takes effect on Apply.', group: 'effects', order: 2, type: 'bool', apply: 'renderMode', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_bounce', codec: 'boolOn', framedValue: false, levels: { performance: false, default: true, quality: true } } },
            surfaces: { viewer: NA('the Material Viewer has no room-scale bounce bake'), compare: NA('the Material Viewer has no room-scale bounce bake'), docs: NA('the Material Viewer has no room-scale bounce bake'), graph: NA('the Material Viewer has no room-scale bounce bake'), embed: NA('the Material Viewer has no room-scale bounce bake'), scene: 'yes' },
        },
        {
            key: 'localReflections', label: 'Local reflections', experimental: true, hint: 'Reflections only show the environment, so the floor and the wall of a studio set never appear in a metal or a glossy surface. This captures the scene once from the subject and reflects that instead wherever it covers the sky. Staged: takes effect on Apply.', group: 'effects', order: 4, type: 'bool', apply: 'renderMode', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_local_reflections', codec: 'boolOnlyOne', levels: { performance: false, default: false, quality: true } } },
            surfaces: { viewer: NA('the Material Viewer has no per-stage local environment capture'), compare: NA('the Material Viewer has no per-stage local environment capture'), docs: NA('the Material Viewer has no per-stage local environment capture'), graph: NA('the Material Viewer has no per-stage local environment capture'), embed: NA('the Material Viewer has no per-stage local environment capture'), scene: 'yes' },
        },
        {
            key: 'specularAA', label: 'Specular anti-aliasing', experimental: true, hint: 'Widens anisotropic specular roughness by the screen-space variance of the shading normal and of the roughness input, so a fine procedural roughness noise network does not sparkle under a single-sample rasterizer the way a multi-sample path tracer would not. Smooth, constant-roughness materials are essentially unaffected. Staged: takes effect on Apply.', group: 'display', order: 2, type: 'bool', apply: 'regenerate', ui: true,
            profiles: { preview: { codec: 'bool01', hidden: true, levels: { performance: false, default: false, quality: true } }, stage: { storage: 'mtlx_scene_specular_aa', codec: 'boolOn', framedValue: false, levels: { performance: false, default: true, quality: true } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },

        // ---- Stage-profile "live" rows (same value at every level) ----
        {
            key: 'materialWorkspace', label: 'Material working space', experimental: true, optionLabels: { rec709: 'Rec.709', acescg: 'ACEScg' }, hint: 'How untagged colour numbers in the material (constants, interface values, USD overrides, displayColor) are read. Rec.709 takes them literally; ACEScg treats them as Houdini/Karma\'s scene-linear space and converts them, which matches Karma\'s albedo more closely. Tagged textures and colorspace-tagged inputs are unaffected.', group: 'display', order: 1, type: 'enum', options: ['rec709', 'acescg'], apply: 'regenerate', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_material_workspace', codec: 'enum', options: ['rec709', 'acescg'], levels: { performance: 'rec709', default: 'rec709', quality: 'rec709' } } },
            surfaces: { viewer: NA('untagged-colour convention is Scene-only'), compare: NA('untagged-colour convention is Scene-only'), docs: NA('untagged-colour convention is Scene-only'), graph: NA('untagged-colour convention is Scene-only'), embed: NA('untagged-colour convention is Scene-only'), scene: 'yes' },
        },
        {
            key: 'stageLightsOn', label: 'Stage lights', experimental: true, hint: 'Light the stage with the lights authored on it. Area lights are split into several point samples across their surface, sharing the emitter\'s power.', group: 'lighting', order: 0, type: 'bool', apply: 'environment', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_stage_lights', codec: 'boolOn', levels: { performance: true, default: true, quality: true } } },
            surfaces: { viewer: NA('the Material Viewer has no analytic stage lights'), compare: NA('the Material Viewer has no analytic stage lights'), docs: NA('the Material Viewer has no analytic stage lights'), graph: NA('the Material Viewer has no analytic stage lights'), embed: NA('the Material Viewer has no analytic stage lights'), scene: 'yes' },
        },
        {
            key: 'stageLightsEv', label: 'Stage light intensity', step: 0.25, unit: 'EV', decimals: 2, hint: 'Scales the imported stage lights\' overall brightness.', group: 'lighting', order: 1, type: 'number', min: -8, max: 8, apply: 'environment', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_stage_lights_ev', codec: 'number', min: -8, max: 8, levels: { performance: 0, default: 0, quality: 0 } } },
            surfaces: { viewer: NA('the Material Viewer has no analytic stage lights'), compare: NA('the Material Viewer has no analytic stage lights'), docs: NA('the Material Viewer has no analytic stage lights'), graph: NA('the Material Viewer has no analytic stage lights'), embed: NA('the Material Viewer has no analytic stage lights'), scene: 'yes' },
        },
        {
            key: 'aoStrength', label: 'Ambient occlusion strength', step: 0.05, decimals: 2, hint: 'How strongly the estimated occlusion darkens creases and corners.', group: 'effects', order: 1, type: 'number', min: 0, max: 1, apply: 'uniform', ui: true,
            profiles: { preview: { codec: 'number', min: 0, max: 1, hidden: true, levels: { performance: 0.85, default: 0.85, quality: 0.85 } }, stage: { storage: 'mtlx_scene_ao_strength', codec: 'number', min: 0, max: 1, levels: { performance: 0.85, default: 0.85, quality: 0.85 } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'bounceStrength', label: 'Diffuse bounce strength', step: 0.05, decimals: 2, hint: 'How strongly the baked bounce term fills back in.', group: 'effects', order: 3, type: 'number', min: 0, max: 1, apply: 'uniform', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_bounce_strength', codec: 'number', min: 0, max: 1, levels: { performance: 1, default: 1, quality: 1 } } },
            surfaces: { viewer: NA('the Material Viewer has no room-scale bounce bake'), compare: NA('the Material Viewer has no room-scale bounce bake'), docs: NA('the Material Viewer has no room-scale bounce bake'), graph: NA('the Material Viewer has no room-scale bounce bake'), embed: NA('the Material Viewer has no room-scale bounce bake'), scene: 'yes' },
        },
        {
            key: 'skyVisStrength', label: 'Sky visibility strength', step: 0.05, decimals: 2, hint: 'How strongly the baked sky visibility darkens occluded areas.', group: 'lighting', order: 4, type: 'number', min: 0, max: 1, apply: 'uniform', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_skyvis_strength', codec: 'number', min: 0, max: 1, levels: { performance: 1, default: 1, quality: 1 } } },
            surfaces: { viewer: NA('the Material Viewer has no room-scale visibility bake'), compare: NA('the Material Viewer has no room-scale visibility bake'), docs: NA('the Material Viewer has no room-scale visibility bake'), graph: NA('the Material Viewer has no room-scale visibility bake'), embed: NA('the Material Viewer has no room-scale visibility bake'), scene: 'yes' },
        },
        {
            key: 'localEnvStrength', label: 'Local reflection strength', step: 0.05, decimals: 2, hint: 'How strongly the captured local reflection blends in.', group: 'effects', order: 5, type: 'number', min: 0, max: 1, apply: 'uniform', ui: true,
            profiles: { stage: { storage: 'mtlx_scene_local_reflections_strength', codec: 'number', min: 0, max: 1, levels: { performance: 1, default: 1, quality: 1 } } },
            surfaces: { viewer: NA('the Material Viewer has no per-stage local environment capture'), compare: NA('the Material Viewer has no per-stage local environment capture'), docs: NA('the Material Viewer has no per-stage local environment capture'), graph: NA('the Material Viewer has no per-stage local environment capture'), embed: NA('the Material Viewer has no per-stage local environment capture'), scene: 'yes' },
        },
        {
            key: 'ssrOn', label: 'Screen-space reflections', hint: 'Traces a screen-space ray through last frame\'s colour buffer for a reflection, falling back to the environment when it misses.', group: 'effects', order: 6, type: 'bool', apply: 'renderMode', ui: true, experimental: true,
            profiles: { stage: { storage: 'mtlx_scene_ssr', codec: 'boolOn', levels: { performance: false, default: false, quality: false } } },
            surfaces: { viewer: NA('SSR is Scene-only and parked'), compare: NA('SSR is Scene-only and parked'), docs: NA('SSR is Scene-only and parked'), graph: NA('SSR is Scene-only and parked'), embed: NA('SSR is Scene-only and parked'), scene: 'yes' },
        },
        {
            key: 'ssrStrength', label: 'Reflection strength', step: 0.05, decimals: 2, hint: 'How much of the traced reflection blends into specular.', group: 'effects', order: 7, type: 'number', min: 0, max: 1, apply: 'uniform', ui: true, experimental: true,
            profiles: { stage: { storage: 'mtlx_scene_ssr_strength', codec: 'number', min: 0, max: 1, levels: { performance: 1, default: 1, quality: 1 } } },
            surfaces: { viewer: NA('SSR is Scene-only and parked'), compare: NA('SSR is Scene-only and parked'), docs: NA('SSR is Scene-only and parked'), graph: NA('SSR is Scene-only and parked'), embed: NA('SSR is Scene-only and parked'), scene: 'yes' },
        },
        {
            key: 'ssrMaxRoughness', label: 'Reflection max roughness', step: 0.05, decimals: 2, hint: 'Roughest surface that still receives a screen-space reflection.', group: 'effects', order: 8, type: 'number', min: 0.05, max: 1, apply: 'uniform', ui: true, experimental: true,
            profiles: { stage: { storage: 'mtlx_scene_ssr_max_roughness', codec: 'number', min: 0.05, max: 1, levels: { performance: 0.5, default: 0.5, quality: 0.5 } } },
            surfaces: { viewer: NA('SSR is Scene-only and parked'), compare: NA('SSR is Scene-only and parked'), docs: NA('SSR is Scene-only and parked'), graph: NA('SSR is Scene-only and parked'), embed: NA('SSR is Scene-only and parked'), scene: 'yes' },
        },

        // ---- Presentation jsonField rows (mtlx_scene_presentation) ----
        {
            key: 'hdrPresentation', label: 'HDR presentation', hint: 'Capture scene-linear HDR before a single display transform. Off uses the previous rendering path.', group: 'display', order: 4, type: 'bool', apply: 'post', ui: true,
            profiles: { preview: { codec: 'bool01', hidden: true, levels: { performance: false, default: false, quality: true } }, stage: { storage: 'mtlx_scene_presentation', field: 'enabled', codec: 'jsonField', levels: { performance: true, default: true, quality: true } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'bloom', label: 'Highlight glow', hint: 'Optical glow from actual HDR highlights. This does not add lighting to nearby geometry.', group: 'display', order: 5, type: 'bool', apply: 'post', ui: true,
            profiles: { preview: { codec: 'bool01', hidden: true, levels: { performance: false, default: false, quality: false } }, stage: { storage: 'mtlx_scene_presentation', field: 'bloom', codec: 'jsonField', levels: { performance: false, default: false, quality: false } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'bloomStrength', label: 'Glow strength', step: 0.025, decimals: 3, hint: 'Controls how much of the glow highlight bleeds into the image.', group: 'display', order: 6, type: 'number', min: 0, max: 1, apply: 'post', ui: true,
            profiles: { preview: { codec: 'number', min: 0, max: 1, hidden: true, levels: { performance: 0.25, default: 0.25, quality: 0.25 } }, stage: { storage: 'mtlx_scene_presentation', field: 'strength', codec: 'jsonField', min: 0, max: 1, levels: { performance: 0.25, default: 0.25, quality: 0.25 } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'hdrView', label: 'HDR view', group: 'display', order: 6.5, type: 'enum', options: ['final', 'linear', 'no-bloom', 'highlights', 'bloom', 'composite'], apply: 'post', ui: true, persist: 'view',
            optionLabels: { final: 'Final', linear: 'Scene linear', 'no-bloom': 'No glow', highlights: 'Highlights', bloom: 'Glow', composite: 'Composite' },
            hint: 'Temporary inspection view for the HDR presentation pipeline.',
            profiles: { stage: { codec: 'enum', options: ['final', 'linear', 'no-bloom', 'highlights', 'bloom', 'composite'], levels: { performance: 'final', default: 'final', quality: 'final' } } },
            surfaces: { viewer: NA('an inspection view of the Scene presentation pipeline'), compare: NA('an inspection view of the Scene presentation pipeline'), docs: NA('an inspection view of the Scene presentation pipeline'), graph: NA('an inspection view of the Scene presentation pipeline'), embed: NA('an inspection view of the Scene presentation pipeline'), scene: 'yes' },
        },
        {
            key: 'bloomThreshold', label: 'Glow threshold', step: 0.01, decimals: 2, hint: 'Luminance level above which highlights start to glow.', group: 'display', order: 7, type: 'number', min: 0.01, max: 1000, apply: 'post', ui: true,
            profiles: { preview: { codec: 'number', min: 0.01, max: 1000, hidden: true, levels: { performance: 1, default: 1, quality: 1 } }, stage: { storage: 'mtlx_scene_presentation', field: 'threshold', codec: 'jsonField', min: 0.01, max: 1000, levels: { performance: 1, default: 1, quality: 1 } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'bloomKnee', label: 'Glow knee', step: 0.01, decimals: 2, hint: 'How softly the glow threshold transitions.', group: 'display', order: 8, type: 'number', min: 0, max: 1, apply: 'post', ui: true,
            profiles: { preview: { codec: 'number', min: 0, max: 1, hidden: true, levels: { performance: 0.5, default: 0.5, quality: 0.5 } }, stage: { storage: 'mtlx_scene_presentation', field: 'knee', codec: 'jsonField', min: 0, max: 1, levels: { performance: 0.5, default: 0.5, quality: 0.5 } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'bloomRadius', label: 'Glow radius', step: 0.01, decimals: 2, hint: 'How far the glow spreads from each highlight.', group: 'display', order: 9, type: 'number', min: 0, max: 1, apply: 'post', ui: true,
            profiles: { preview: { codec: 'number', min: 0, max: 1, hidden: true, levels: { performance: 0.65, default: 0.65, quality: 0.65 } }, stage: { storage: 'mtlx_scene_presentation', field: 'radius', codec: 'jsonField', min: 0, max: 1, levels: { performance: 0.65, default: 0.65, quality: 0.65 } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'postAntialias', label: 'Post Antialias', group: 'display', order: 20, type: 'bool', apply: 'post', ui: false,
            profiles: { preview: { codec: 'bool01', hidden: true, levels: { performance: true, default: true, quality: true } }, stage: { storage: 'mtlx_scene_presentation', field: 'antialias', codec: 'jsonField', levels: { performance: true, default: true, quality: true } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
        {
            key: 'msaaSamples', label: 'MSAA Samples', group: 'display', order: 21, type: 'number', min: 0, max: 4, apply: 'post', ui: false,
            profiles: { preview: { codec: 'int', min: 0, max: 4, hidden: true, levels: { performance: 4, default: 4, quality: 4 } }, stage: { storage: 'mtlx_scene_presentation', field: 'samples', codec: 'jsonField', min: 0, max: 4, levels: { performance: 4, default: 4, quality: 4 } } },
            surfaces: { viewer: 'yes', compare: 'yes', docs: 'yes', graph: 'yes', embed: 'yes', scene: 'yes' },
        },
    ];

    const ROW_BY_KEY = {};
    ROWS.forEach((row) => { ROW_BY_KEY[row.key] = row; });

    // ---- canPersist: embed iframes never persist to shared localStorage. ----
    const canPersist = () => {
        try {
            if (window.__MTLX_EMBED) return false;
            if (window.__MTLX_EMBED_PAGE__) return false;
            if (window.__MTLX_VSCODE__) return true;
            return window.self === window.top;
        } catch (e) { return false; }
    };

    // The Scene never reads or writes stored values inside a frame (an embed
    // or the VS Code webview): it runs on the defaults, and a row may pin a
    // different value there with `framedValue` (effects that are never on).
    const isFramed = () => {
        try { return window.self !== window.top; } catch (e) { return true; }
    };

    const readStorage = (key) => {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    };
    const writeStorage = (key, value) => {
        try { localStorage.setItem(key, value); } catch (e) { /* privacy mode / quota */ }
    };

    // ---- URL seeds: read once at load, per profile+key. ----
    const URL_SEEDS = new Map();
    (function seedFromUrl() {
        let qs;
        try { qs = new URLSearchParams(window.location.search); } catch (e) { return; }
        ROWS.forEach((row) => {
            Object.keys(row.profiles).forEach((profile) => {
                const P = row.profiles[profile];
                if (!P.query || !qs.has(P.query)) return;
                const raw = qs.get(P.query);
                const decoded = P.queryDecode ? P.queryDecode(raw) : CODECS[P.codec].decode(raw, P);
                if (decoded !== undefined && decoded !== null) URL_SEEDS.set(profile + '|' + row.key, decoded);
            });
        });
    })();

    // ---- In-memory overrides (every set() call, persisted or not). ----
    const OVERRIDES = new Map();

    // ---- Levels ----
    const LEVEL_KEYS = { viewer: 'mtlx_quality_viewer', compare: 'mtlx_quality_compare', docs: 'mtlx_quality_docs', graph: 'mtlx_quality_graph', scene: 'mtlx_scene_quality' };
    const LEVEL_DEFAULTS = { viewer: 'default', compare: 'default', docs: 'performance', graph: 'performance', embed: 'performance', scene: 'default' };
    const LEVEL_OVERRIDES = {}; // embed levels are in-memory only, never persisted

    // The level a surface starts at before anything is picked (Settings > Rendering's reset).
    const getDefaultLevel = (surface) => LEVEL_DEFAULTS[surface] || 'default';

    const getLevel = (surface) => {
        if (LEVEL_OVERRIDES[surface] !== undefined) return LEVEL_OVERRIDES[surface];
        const storageKey = LEVEL_KEYS[surface];
        if (storageKey) {
            const raw = readStorage(storageKey);
            if (LEVELS.indexOf(raw) !== -1) return raw;
        }
        return LEVEL_DEFAULTS[surface] || 'default';
    };

    // The level id the user picked, or null when none was stored (the Scene
    // then infers it from the values); never falls back to the default.
    const getStoredLevel = (surface) => {
        if (LEVEL_OVERRIDES[surface] !== undefined) return LEVEL_OVERRIDES[surface];
        const storageKey = LEVEL_KEYS[surface];
        const raw = storageKey ? readStorage(storageKey) : null;
        return LEVELS.indexOf(raw) !== -1 ? raw : null;
    };

    // A row is "governed" for a profile when its three level values differ.
    const isGoverned = (P) => {
        if (!P || !P.levels) return false;
        const values = LEVELS.map((l) => (P.levels[l] !== undefined ? P.levels[l] : P.levels.default));
        return values.some((v) => JSON.stringify(v) !== JSON.stringify(values[0]));
    };

    // ---- Subscribers ----
    const SUBSCRIBERS = new Set();
    const subscribe = (fn) => { SUBSCRIBERS.add(fn); return () => SUBSCRIBERS.delete(fn); };
    const notify = (detail) => {
        SUBSCRIBERS.forEach((fn) => { try { fn(detail); } catch (e) { /* subscriber error, keep going */ } });
        try { window.dispatchEvent(new CustomEvent('mtlx-render-setting', { detail })); } catch (e) { /* best-effort */ }
    };

    // A governed preview row (levels differ) keeps one value per surface, so
    // a Viewer level never moves Docs or Graph; such rows declare no storage.
    const surfaceKey = (key, profile, P, opts) => (profile === 'preview' && opts && opts.surface && isGoverned(P)
        ? opts.surface + '|' + key : null);

    const resolveProfile = (opts) => {
        if (!opts) return undefined;
        if (opts.profile) return opts.profile;
        if (opts.surface) return PROFILE_OF[opts.surface];
        return undefined;
    };

    const persistValue = (P, value) => {
        if (P.codec === 'jsonField') {
            let obj = {};
            const raw = readStorage(P.storage);
            if (raw) { try { const parsed = JSON.parse(raw); if (parsed && typeof parsed === 'object') obj = parsed; } catch (e) { /* start fresh */ } }
            obj[P.field] = value;
            writeStorage(P.storage, JSON.stringify(obj));
            return;
        }
        const codec = CODECS[P.codec];
        writeStorage(P.storage, codec.encode(value, P));
    };

    const get = (key, opts) => {
        const row = ROW_BY_KEY[key];
        if (!row) return undefined;
        const profile = resolveProfile(opts);
        if (!profile) return undefined;
        const P = row.profiles[profile];
        if (!P) return undefined;
        const seedKey = profile + '|' + key;
        const ownKey = surfaceKey(key, profile, P, opts);
        if (ownKey && OVERRIDES.has(ownKey)) return OVERRIDES.get(ownKey);
        // An in-memory value from set() this session outranks the URL seed:
        // once the visitor changes a setting, the page-load query param must
        // not keep overriding what they just picked.
        if (OVERRIDES.has(seedKey)) return OVERRIDES.get(seedKey);
        if (URL_SEEDS.has(seedKey)) return URL_SEEDS.get(seedKey);
        if (profile === 'stage' && isFramed()) return P.framedValue !== undefined ? P.framedValue : P.levels.default;
        if (P.storage) {
            const codec = CODECS[P.codec];
            const rejects = (value) => P.rejectStored && P.rejectStored.indexOf(value) !== -1;
            let decoded = codec.decode(readStorage(P.storage), P);
            if (decoded !== undefined && rejects(decoded)) decoded = undefined;
            // migrateLegacy profiles copied their legacy value once at load.
            if (decoded === undefined && P.legacy && !P.migrateLegacy) {
                for (let i = 0; i < P.legacy.length; i++) {
                    let legacyDecoded = codec.decode(readStorage(P.legacy[i]), P);
                    if (legacyDecoded !== undefined && rejects(legacyDecoded)) legacyDecoded = undefined;
                    if (legacyDecoded !== undefined) { decoded = legacyDecoded; break; }
                }
            }
            if (decoded !== undefined) return decoded;
        }
        if (P.levels) {
            const level = opts && opts.surface ? getLevel(opts.surface) : 'default';
            return P.levels[level] !== undefined ? P.levels[level] : P.levels.default;
        }
        return undefined;
    };

    const set = (key, value, opts) => {
        const row = ROW_BY_KEY[key];
        if (!row) return undefined;
        const options = opts || {};
        const profile = resolveProfile(options);
        if (!profile) return undefined;
        const P = row.profiles[profile];
        if (!P) return undefined;
        const validated = validate(P, value);
        OVERRIDES.set(surfaceKey(key, profile, P, options) || (profile + '|' + key), validated);
        const persist = options.persist !== false;
        if (persist && P.storage && canPersist() && !(profile === 'stage' && isFramed())) persistValue(P, validated);
        notify({ key, profile, surface: options.surface, value: validated });
        if (row.legacyEvent) {
            try { window.dispatchEvent(new CustomEvent(row.legacyEvent, { detail: { value: validated } })); } catch (e) { /* best-effort */ }
        }
        return validated;
    };

    const setLevel = (surface, level, opts) => {
        if (LEVELS.indexOf(level) === -1) return;
        const options = opts || {};
        LEVEL_OVERRIDES[surface] = level;
        const persist = options.persist !== false && surface !== 'embed';
        const storageKey = LEVEL_KEYS[surface];
        if (persist && storageKey && canPersist()) writeStorage(storageKey, level);
        const profile = PROFILE_OF[surface];
        ROWS.forEach((row) => {
            const P = row.profiles[profile];
            if (!isGoverned(P)) return;
            set(row.key, P.levels[level] !== undefined ? P.levels[level] : P.levels.default, { surface, persist });
        });
        try { window.dispatchEvent(new CustomEvent('mtlx-render-level', { detail: { surface, level } })); } catch (e) { /* best-effort */ }
    };

    // Records the picked level id without touching any row: a surface that
    // stages its values (the Scene's draft and Apply) writes rows itself.
    const markLevel = (surface, level, opts) => {
        if (LEVELS.indexOf(level) === -1) return;
        LEVEL_OVERRIDES[surface] = level;
        const storageKey = LEVEL_KEYS[surface];
        if (!(opts && opts.persist === false) && surface !== 'embed' && storageKey && canPersist()) writeStorage(storageKey, level);
        try { window.dispatchEvent(new CustomEvent('mtlx-render-level', { detail: { surface, level } })); } catch (e) { /* best-effort */ }
    };

    // Row metadata as one surface shows it: the profile's `ui` block
    // (label, hint, experimental, options, optionLabels, asBool, step,
    // decimals) overrides the row's own, so a surface keeps its wording.
    const rowUi = (row, surface) => {
        const P = row.profiles[PROFILE_OF[surface]];
        return Object.assign({}, row, (P && P.ui) || {});
    };

    // The write path a settings UI should use: calls the row's setter if
    // declared, else falls back to plain set() which skips storage for rows
    // with no P.storage or persist: 'view' rows.
    const apply = (key, value, opts) => {
        const row = ROW_BY_KEY[key];
        if (!row) return undefined;
        const options = opts || {};
        const profile = resolveProfile(options);
        const P = profile && row.profiles[profile];
        const setterName = P && P.setter;
        const setterFn = setterName && typeof window[setterName] === 'function' ? window[setterName] : null;
        if (setterFn) {
            const validated = validate(P, value);
            try {
                if (options.persist === false) setterFn(validated, { persist: false });
                else setterFn(validated);
            } catch (e) { /* best-effort */ }
            return validated;
        }
        return set(key, value, options);
    };

    // Group-then-row order, matching the Scene's Render settings tabs.
    const rowSortKey = (row) => {
        const groupOrder = (GROUPS[row.group] && GROUPS[row.group].order) || 0;
        const order = row.order || 0;
        return groupOrder * 1000 + order;
    };

    const rowsFor = (surface, opts) => {
        const uiOnly = opts && opts.ui;
        return ROWS.filter((row) => {
            const s = row.surfaces[surface];
            if (s !== 'yes') return false;
            if (uiOnly && row.ui !== true) return false;
            // A hidden profile (preview Quality effects, P8) is reachable through levels only.
            const P = row.profiles[PROFILE_OF[surface]];
            if (uiOnly && P && P.hidden) return false;
            return true;
        }).sort((a, b) => rowSortKey(a) - rowSortKey(b));
    };

    const storageKeys = () => {
        const keys = new Set();
        ROWS.forEach((row) => {
            Object.keys(row.profiles).forEach((profile) => {
                const P = row.profiles[profile];
                if (P.storage) keys.add(P.storage);
                if (P.legacy) P.legacy.forEach((k) => keys.add(k));
            });
        });
        Object.keys(LEVEL_KEYS).forEach((s) => keys.add(LEVEL_KEYS[s]));
        keys.add(SPLIT_MARKER);
        return Array.from(keys);
    };

    // Split keys (stage profile): a value stored under the shared key is
    // copied into the profile's own key when that is unset. 'once' (the
    // exposure, diffuse and displacement splits) runs only the first time, the
    // marker records it, so later changes in the other tools never reach the
    // stage; true (transparency) keeps its older per-load migration.
    const SPLIT_MARKER = 'mtlx_settings_split';
    (function migrateSplitKeys() {
        if (!canPersist()) return;
        const markerSet = !!readStorage(SPLIT_MARKER);
        if (!markerSet) writeStorage(SPLIT_MARKER, '1');
        ROWS.forEach((row) => {
            const P = row.profiles.stage;
            if (!P || !P.migrateLegacy || !P.legacy) return;
            if (P.migrateLegacy === 'once' && markerSet) return;
            const codec = CODECS[P.codec];
            if (codec.decode(readStorage(P.storage), P) !== undefined) return;
            for (let i = 0; i < P.legacy.length; i++) {
                const value = codec.decode(readStorage(P.legacy[i]), P);
                if (value !== undefined) { persistValue(P, value); return; }
            }
        });
    })();

    window.MtlxRenderSettings = {
        SURFACES, PROFILE_OF, LEVELS, ROWS, GROUPS,
        get, set, apply, getLevel, getDefaultLevel, getStoredLevel, setLevel, markLevel, rowUi, canPersist,
        rowsFor, subscribe, storageKeys,
    };
})();
