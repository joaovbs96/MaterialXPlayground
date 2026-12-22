// js/docs/glossary.js: short definitions for MaterialX terms in the node
// docs (dotted underline + tooltip, js/docs/rich-text.jsx). Each one was
// checked against vendor/materialx/documents/Specification at v1.39.6.
(function (root) {
    'use strict';

    // id, label (tooltip title), match (regex source, case-insensitive),
    // def, cite (spec document and section shown under the definition).
    const TERMS = [
        // PBRSpec.md, "Surfaces" and "Data Types".
        { id: 'bsdf', label: 'BSDF', match: '\\bBSDFs?\\b',
            def: 'Bidirectional Scattering Distribution Function: how light reaching a surface is reflected and transmitted. A data type of the physically based shading library.',
            cite: 'PBR Spec, Surfaces; Data Types' },
        // PBRSpec.md, "Surfaces", "Volumes" and "Data Types".
        { id: 'edf', label: 'EDF', match: '\\bEDFs?\\b',
            def: 'Emission Distribution Function: the light emitted from a surface, or in a volume, emitted per distance traveled through the medium.',
            cite: 'PBR Spec, Surfaces; Volumes; Data Types' },
        // PBRSpec.md, "Volumes" and "Data Types".
        { id: 'vdf', label: 'VDF', match: '\\bVDFs?\\b',
            def: 'Volume Distribution Function: how light scatters inside a participating medium (a phase function). It is normalized; absorption and scattering coefficients set how much happens.',
            cite: 'PBR Spec, Volumes; Data Types' },
        // Specification.md, "Shader Nodes"; PBRSpec.md, "Quantities and Units".
        { id: 'closure', label: 'Closure', match: '\\bclosures?\\b',
            def: 'In deferred-lighting languages such as OSL, a shader-semantic value is a radiance closure that the renderer evaluates during light transport. In in-line languages such as GLSL it is the shader’s final output value instead.',
            cite: 'Specification, Shader Nodes' },
        // Specification.md, "Shader Nodes"; PBRSpec.md, "Data Types".
        { id: 'surfaceshader', label: 'surfaceshader', match: '\\bsurfaceshaders?\\b',
            def: 'The data type of a surface shader, such as the output of standard_surface or surface. A type with the "shader" semantic, connected to a material node.',
            cite: 'PBR Spec, Data Types; Specification, Shader Nodes' },
        // Specification.md, "NodeDef Input Elements" and "NodeDef Parameter Interface".
        { id: 'uifolder', label: 'uifolder', match: '\\buifolders?\\b|\\bUI folders?\\b',
            def: 'Nodedef input attribute: the folder an input appears in within a UI, with "/" separating nested folders.',
            cite: 'Specification, NodeDef Input Elements' },
        // Specification.md, "NodeDef Input Elements" (uimin, uimax).
        { id: 'uirange', label: 'uimin / uimax', match: '\\bUI range\\b|\\bUI (?:min|max)\\b|\\buim(?:in|ax)\\b',
            def: 'The minimum and maximum value a UI allows for an input. MaterialX itself does not enforce them as actual limits.',
            cite: 'Specification, NodeDef Input Elements' },
        // Specification.md, "NodeDef Input Elements" (uisoftmin, uisoftmax).
        // "soft " may end a text run: the range chip after it renders separately.
        { id: 'uisoft', label: 'uisoftmin / uisoftmax', match: '\\bsoft(?= \\[| min\\b| max\\b| $)|\\buisoft(?:min|max)\\b',
            def: 'A suggested slider range for an input, within uimin/uimax. MaterialX does not enforce it.',
            cite: 'Specification, NodeDef Input Elements' },
        // Specification.md, "Color Spaces and Color Management Systems" and "MaterialX Data Types".
        { id: 'colorspace', label: 'Color space', match: '\\bworking colou?r ?space\\b|\\bcolou?r ?spaces?\\b',
            def: 'Color values and images are presumed to be in the document’s working color space unless an element states another with a colorspace attribute; implementations translate them to the working space before computing.',
            cite: 'Specification, Color Spaces and Color Management Systems' },
        // Specification.md, "Custom Node Declaration NodeDef Elements" (version, isdefaultversion).
        { id: 'version', label: 'Nodedef version', match: '\\bnodedef versions?\\b',
            def: 'Nodedefs with the same types may carry different version strings. The one marked isdefaultversion is used unless a node asks for another with a version attribute.',
            cite: 'Specification, Custom Node Declaration NodeDef Elements' },
        // Specification.md, "Custom Node Declaration NodeDef Elements".
        { id: 'nodedef', label: 'Nodedef', match: '\\bnodedefs?\\b',
            def: 'A <nodedef> declares a node’s interface: the names, types and default values of its inputs and outputs. One node name may have several nodedefs, one per signature or version.',
            cite: 'Specification, Custom Node Declaration NodeDef Elements' },
        // Specification.md, "Definitions" and "Functional Nodegraphs".
        { id: 'nodegraph', label: 'Node graph', match: '\\bnode ?graphs?\\b',
            def: 'A directed acyclic graph of nodes. A functional nodegraph, tied to a nodedef, implements a node by composing simpler nodes.',
            cite: 'Specification, Definitions; Functional Nodegraphs' },
        // Specification.md, "Custom Node Declaration NodeDef Elements" (overloading) and "Nodes".
        { id: 'signature', label: 'Signature', match: '\\bsignatures?\\b',
            def: 'One combination of input and output types for a node. A node name is overloaded by nodedefs that differ in their types; the types of a node instance pick one.',
            cite: 'Specification, Custom Node Declaration NodeDef Elements; Nodes' },
        // Specification.md, "Compound Nodegraphs" and "Example Custom Node Defined by a Nodegraph".
        { id: 'interfacename', label: 'interfacename', match: '\\binterfacename\\b|\\binterface names?\\b',
            def: 'Attribute on an input of a node inside a nodegraph that connects it to one of the graph’s interface inputs, declared by its nodedef or by the compound nodegraph itself.',
            cite: 'Specification, Compound Nodegraphs' },
        // Specification.md, "Inputs" and "NodeDef Input Elements" (uniform).
        { id: 'uniform', label: 'Uniform', match: '\\buniform(?=,| values?\\b| inputs?\\b| outputs?\\b| geometric\\b| non-varying\\b)',
            def: 'A uniform input takes a value, or a connection to a <constant> node or to a node whose output is declared uniform, never an arbitrary node output. String, filename and array inputs are always uniform.',
            cite: 'Specification, Inputs; NodeDef Input Elements' },
        // Specification.md, "NodeDef Input Elements" (enum, enumvalues).
        { id: 'enum', label: 'enum', match: '\\benums?\\b|\\benumvalues\\b',
            def: 'A list of commonly used values or UI labels for an input. For string inputs with an enum, the value must be one of them; for other types, enumvalues gives the value behind each label.',
            cite: 'Specification, NodeDef Input Elements' },
        // Specification.md, "NodeDef Input Elements" and "Geometric Properties".
        { id: 'defaultgeomprop', label: 'defaultgeomprop', match: '\\bdefaultgeomprop\\b|\\bdefault geomprop\\b',
            def: 'Names the geometric property (such as texcoord or position) that supplies an input’s default when it is left unconnected, instead of a value. Not allowed on uniform inputs.',
            cite: 'Specification, NodeDef Input Elements' },
        // Specification.md, "Geometric Properties".
        { id: 'geomprop', label: 'Geometric property', match: '\\bgeomprops?\\b|\\bgeometric propert(?:y|ies)\\b',
            def: 'An intrinsic or user-defined surface property of a geometry, such as position, normal, tangent or texcoord, in a given space or index. The equivalent of a USD primvar.',
            cite: 'Specification, Geometric Properties' },
        // Specification.md, "MaterialX Data Types".
        { id: 'vectorn', label: 'vectorN / colorN', match: '\\bvectorN\\b|\\bcolorN\\b',
            def: 'vectorN is vector2, vector3 or vector4; colorN is color3 or color4. Unlike vectors, colors belong to a color space and are affected by color transformations.',
            cite: 'Specification, MaterialX Data Types' },
        // Specification.md, "Custom Node Definition Using Implementation Elements".
        { id: 'implementation', label: 'Implementation', match: '\\bimplementations?\\b',
            def: 'An <implementation> ties a nodedef to source code for a target: a file, a function in it, or inline sourcecode. A nodegraph can implement a nodedef instead.',
            cite: 'Specification, Custom Node Definition Using Implementation Elements' },
        // Specification.md, "Definitions" and "Target Definition".
        { id: 'target', label: 'Target', match: '\\btargets?\\b',
            def: 'A software environment that interprets MaterialX content, such as a shader generator for one shading language (genglsl, genosl, genmdl).',
            cite: 'Specification, Definitions; Target Definition' },
    ];

    // Prose matching (earlier terms win, so "nodedef version" precedes
    // "nodedef"); "implementation" and "target" are too common as plain
    // English, so they only tag UI labels.
    const LABEL_ONLY = { implementation: true, target: true };
    const byId = {};
    // Exact-text test for a match: the pattern minus its lookaheads.
    TERMS.forEach((t) => { t.re = new RegExp('^(?:' + t.match.replace(/\(\?=[^)]*\)/g, '') + ')$', 'i'); byId[t.id] = t; });
    const proseTerms = TERMS.filter((t) => !LABEL_ONLY[t.id]);
    const PROSE_RE = new RegExp('(' + proseTerms.map((t) => t.match).join('|') + ')', 'i');

    // The prose term a matched text is, or null.
    const termFor = (text) => proseTerms.find((t) => t.re.test(text)) || null;

    root.MtlxDocsGlossary = { TERMS, byId, PROSE_RE, termFor };
})(typeof window !== 'undefined' ? window : globalThis);
