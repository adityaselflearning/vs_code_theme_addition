export interface AstAttribute {
  name: string;
  type: string;
  visibility: '+' | '#' | '-';
}

export interface AstMethodParam {
  name: string;
  type: string;
}

export interface AstMethod {
  name: string;
  visibility: '+' | '#' | '-';
  isDunder: boolean;
  isAsync: boolean;
  isAbstract: boolean;
  isProperty: boolean;
  isClassMethod: boolean;
  isStaticMethod: boolean;
  params: AstMethodParam[];
  returnType: string;
  decorators: string[];
  line: number;
}

export interface AstClass {
  id: string;
  name: string;
  module: string;
  package: string;
  file: string;
  absPath: string;
  line: number;
  endLine: number;
  docstring: string;
  bases: string[];
  externalBases: string[];
  baseCount: number;
  isMultipleInheritance: boolean;
  stereotypes: string[];
  decorators: string[];
  attributes: AstAttribute[];
  methods: AstMethod[];
}

export type EdgeKind = 'inheritance' | 'composition' | 'dependency';

export interface AstEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  label: string;
}

export interface AstGraph {
  root: string;
  stats: {
    filesScanned: number;
    filesWithErrors: number;
    classCount: number;
    edgeCount: number;
    multiInheritanceCount: number;
  };
  errors: Array<{ file: string; error: string }>;
  packages: string[];
  classes: AstClass[];
  edges: AstEdge[];
}

export interface UmlFilterOptions {
  packageFilter: string; // 'all' or package name
  searchQuery: string;
  focusClassId: string | null;
  hopDepth: number; // 0 = all, 1 = 1-hop, 2 = 2-hop
  hidePrivate: boolean;
  hideDunder: boolean;
  showDependencies: boolean;
  showExternalBases: boolean;
  groupByPackage: boolean;
}

export interface FilteredGraph {
  classes: AstClass[];
  edges: AstEdge[];
  externalBases: string[];
}

export function sanitizeMermaidId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_]/g, '_');
  return /^[0-9]/.test(cleaned) ? `C_${cleaned}` : cleaned;
}

function sanitizeMermaidType(rawType: string): string {
  if (!rawType) {
    return '';
  }
  return rawType
    .replace(/\[/g, '~')
    .replace(/\]/g, '~')
    .replace(/</g, '~')
    .replace(/>/g, '~')
    .replace(/["`\r\n]/g, '')
    .replace(/\|/g, ' or ')
    .trim();
}

function sanitizeMermaidLabel(text: string): string {
  return text.replace(/["`\r\n:]/g, ' ').trim();
}

export function filterGraph(graph: AstGraph, options: UmlFilterOptions): FilteredGraph {
  const allowedEdgeKinds = new Set<EdgeKind>(['inheritance', 'composition']);
  if (options.showDependencies) {
    allowedEdgeKinds.add('dependency');
  }

  const candidateEdges = graph.edges.filter((e) => allowedEdgeKinds.has(e.kind));
  const classMap = new Map<string, AstClass>(graph.classes.map((c) => [c.id, c]));

  let visibleIds = new Set<string>();

  if (options.focusClassId && classMap.has(options.focusClassId) && options.hopDepth > 0) {
    // Obsidian-style N-hop neighborhood BFS from focused class
    visibleIds.add(options.focusClassId);
    let frontier = new Set<string>([options.focusClassId]);

    for (let hop = 0; hop < options.hopDepth; hop++) {
      const nextFrontier = new Set<string>();
      for (const edge of candidateEdges) {
        if (frontier.has(edge.source) && !visibleIds.has(edge.target)) {
          visibleIds.add(edge.target);
          nextFrontier.add(edge.target);
        }
        if (frontier.has(edge.target) && !visibleIds.has(edge.source)) {
          visibleIds.add(edge.source);
          nextFrontier.add(edge.source);
        }
      }
      frontier = nextFrontier;
      if (frontier.size === 0) {
        break;
      }
    }
  } else {
    const query = options.searchQuery.trim().toLowerCase();
    for (const cls of graph.classes) {
      if (options.packageFilter !== 'all' && cls.package !== options.packageFilter) {
        continue;
      }
      if (query) {
        const hay = `${cls.name} ${cls.module} ${cls.file} ${cls.docstring}`.toLowerCase();
        if (!hay.includes(query)) {
          continue;
        }
      }
      visibleIds.add(cls.id);
    }
  }

  const classes = graph.classes.filter((c) => visibleIds.has(c.id));
  const edges = candidateEdges.filter(
    (e) => visibleIds.has(e.source) && visibleIds.has(e.target)
  );

  const externalBaseSet = new Set<string>();
  if (options.showExternalBases) {
    for (const cls of classes) {
      for (const ext of cls.externalBases) {
        externalBaseSet.add(ext);
      }
    }
  }

  return {
    classes,
    edges,
    externalBases: Array.from(externalBaseSet).sort(),
  };
}

function formatClassBlock(cls: AstClass, options: UmlFilterOptions, indent: string): string[] {
  const lines: string[] = [];
  const mermaidId = sanitizeMermaidId(cls.id);
  const displayName = cls.name;

  lines.push(`${indent}class ${mermaidId}["${displayName}"] {`);

  const stereotypes = [...cls.stereotypes];
  if (cls.isMultipleInheritance) {
    stereotypes.push('multi-inherit');
  }
  if (stereotypes.length > 0) {
    lines.push(`${indent}  <<${stereotypes.join(', ')}>>`);
  }

  for (const attr of cls.attributes) {
    if (options.hidePrivate && attr.visibility === '-') {
      continue;
    }
    const typePart = attr.type ? `${sanitizeMermaidType(attr.type)} ` : '';
    lines.push(`${indent}  ${attr.visibility}${typePart}${attr.name}`);
  }

  for (const method of cls.methods) {
    if (options.hidePrivate && method.visibility === '-') {
      continue;
    }
    if (options.hideDunder && method.isDunder && method.name !== '__init__') {
      continue;
    }

    const paramsStr = method.params
      .map((p) => {
        const pType = p.type ? `${sanitizeMermaidType(p.type)} ` : '';
        return `${pType}${p.name}`;
      })
      .join(', ');

    const retStr = method.returnType ? ` ${sanitizeMermaidType(method.returnType)}` : '';
    const classifier = method.isAbstract ? '*' : method.isStaticMethod || method.isClassMethod ? '$' : '';
    lines.push(
      `${indent}  ${method.visibility}${method.name}(${paramsStr})${retStr}${classifier}`
    );
  }

  lines.push(`${indent}}`);
  return lines;
}

export function generateMermaidClassDiagram(
  graph: AstGraph,
  options: UmlFilterOptions
): string {
  const filtered = filterGraph(graph, options);

  if (filtered.classes.length === 0) {
    return [
      'classDiagram',
      '  class EmptyState["No matching Python classes found"] {',
      '    <<info>>',
      '  }',
    ].join('\n');
  }

  const lines: string[] = ['classDiagram'];

  if (options.groupByPackage) {
    const byPkg = new Map<string, AstClass[]>();
    for (const cls of filtered.classes) {
      const list = byPkg.get(cls.package) ?? [];
      list.push(cls);
      byPkg.set(cls.package, list);
    }

    for (const [pkg, pkgClasses] of byPkg.entries()) {
      const nsId = sanitizeMermaidId(`pkg_${pkg}`);
      lines.push(`  namespace ${nsId} {`);
      for (const cls of pkgClasses) {
        lines.push(...formatClassBlock(cls, options, '    '));
      }
      lines.push('  }');
    }
  } else {
    for (const cls of filtered.classes) {
      lines.push(...formatClassBlock(cls, options, '  '));
    }
  }

  if (options.showExternalBases && filtered.externalBases.length > 0) {
    for (const ext of filtered.externalBases) {
      const extId = sanitizeMermaidId(`ext_${ext}`);
      lines.push(`  class ${extId}["${sanitizeMermaidLabel(ext)}"] {`);
      lines.push('    <<external>>');
      lines.push('  }');
    }
    for (const cls of filtered.classes) {
      const childId = sanitizeMermaidId(cls.id);
      for (const ext of cls.externalBases) {
        const extId = sanitizeMermaidId(`ext_${ext}`);
        lines.push(`  ${extId} <|-- ${childId}`);
      }
    }
  }

  for (const edge of filtered.edges) {
    const srcId = sanitizeMermaidId(edge.source);
    const tgtId = sanitizeMermaidId(edge.target);
    if (edge.kind === 'inheritance') {
      // Mermaid: Parent <|-- Child
      lines.push(`  ${tgtId} <|-- ${srcId} : inherits`);
    } else if (edge.kind === 'composition') {
      const label = sanitizeMermaidLabel(edge.label || 'has');
      lines.push(`  ${srcId} *-- ${tgtId} : ${label}`);
    } else {
      const label = sanitizeMermaidLabel(edge.label || 'uses');
      lines.push(`  ${srcId} --> ${tgtId} : ${label}`);
    }
  }

  return lines.join('\n');
}
