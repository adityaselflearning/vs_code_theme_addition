(function () {
  const bootstrapEl = document.getElementById('adigraph-bootstrap');
  const bootstrap = bootstrapEl ? JSON.parse(bootstrapEl.textContent || '{}') : {};
  const APP_MODE = bootstrap.mode || 'static';

  let fullGraph = bootstrap.graph || null;
  let cy = null;
  let selectedNodeId = null;
  let currentFiltered = { nodes: [], edges: [], externalBases: [] };
  let currentMermaidCode = '';
  let currentMermaidSvg = '';
  let mermaidScale = 1;
  let mermaidBaseSize = { width: 0, height: 0 };
  let renderSeq = 0;

  const MIN_ZOOM = 0.15;
  const MAX_ZOOM = 3.5;

  const state = {
    activeTab: 'graph',
    layout: 'cose',
    showCodeDrawer: false,
    options: {
      languageFilter: 'all',
      packageFilter: 'all',
      searchQuery: '',
      focusNodeId: null,
      hopDepth: 0,
      hidePrivate: false,
      hideDunder: true,
      showDependencies: true,
      showExternalBases: false,
      groupByPackage: true,
    },
  };

  // DOM elements
  const tabGraphBtn = document.getElementById('tabGraph');
  const tabMermaidBtn = document.getElementById('tabMermaid');
  const graphPane = document.getElementById('graphPane');
  const mermaidPane = document.getElementById('mermaidPane');

  const btnExportMenu = document.getElementById('btnExportMenu');
  const exportMenu = document.getElementById('exportMenu');
  const btnOpenFolder = document.getElementById('btnOpenFolder');
  const btnRescan = document.getElementById('btnRescan');

  const statsContainer = document.getElementById('hudStats');
  const languageSelect = document.getElementById('languageFilter');
  const packageSelect = document.getElementById('packageFilter');
  const searchInput = document.getElementById('searchInput');
  const layoutSelect = document.getElementById('layoutSelect');
  const hopSelect = document.getElementById('hopDepth');

  const chkHidePrivate = document.getElementById('chkHidePrivate');
  const chkHideDunder = document.getElementById('chkHideDunder');
  const chkShowDeps = document.getElementById('chkShowDeps');
  const chkShowExternal = document.getElementById('chkShowExternal');
  const chkGroupPkg = document.getElementById('chkGroupPkg');

  const btnFit = document.getElementById('btnFit');
  const btnClearFocus = document.getElementById('btnClearFocus');
  const cyContainer = document.getElementById('cy');
  const btnCyZoomOut = document.getElementById('btnCyZoomOut');
  const btnCyZoomReset = document.getElementById('btnCyZoomReset');
  const btnCyZoomIn = document.getElementById('btnCyZoomIn');
  const btnCyFit = document.getElementById('btnCyFit');
  const btnCyCenterSel = document.getElementById('btnCyCenterSel');

  const mermaidRenderWrap = document.getElementById('mermaidRenderWrap');
  const mermaidCodeWrap = document.getElementById('mermaidCodeWrap');
  const mermaidCodeArea = document.getElementById('mermaidCodeArea');
  const btnToggleCode = document.getElementById('btnToggleCode');
  const btnCopyMmd = document.getElementById('btnCopyMmd');
  const btnQuickDrawio = document.getElementById('btnQuickDrawio');
  const btnQuickPng = document.getElementById('btnQuickPng');
  const btnQuickPdf = document.getElementById('btnQuickPdf');
  const btnExportSvg = document.getElementById('btnExportSvg');
  const btnZoomIn = document.getElementById('btnZoomIn');
  const btnZoomOut = document.getElementById('btnZoomOut');
  const btnZoomReset = document.getElementById('btnZoomReset');

  const inspector = document.getElementById('inspector');
  const inspTitle = document.getElementById('inspTitle');
  const inspBody = document.getElementById('inspBody');
  const btnCloseInsp = document.getElementById('btnCloseInsp');
  const toastEl = document.getElementById('toast');

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    setTimeout(() => toastEl.classList.remove('show'), 2400);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 150);
  }

  function downloadDataUrl(dataUrl, filename) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => document.body.removeChild(a), 150);
  }

  function getRepoSlug() {
    if (!fullGraph || !fullGraph.root) {
      return 'architecture';
    }
    const parts = String(fullGraph.root).replace(/[\\/]+$/, '').split(/[\\/]/);
    const tail = parts[parts.length - 1] || 'architecture';
    return tail.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'architecture';
  }

  // -------------------- Universal IR Filtering --------------------
  function getNodesList(graph) {
    return (graph && (graph.nodes || graph.classes)) || [];
  }

  function filterGraph(graph, opts) {
    const allNodes = getNodesList(graph);
    const allEdges = (graph && graph.edges) || [];

    const allowedEdgeKinds = new Set(['inheritance', 'implementation', 'composition']);
    if (opts.showDependencies) {
      allowedEdgeKinds.add('dependency');
    }
    const candidateEdges = allEdges.filter((e) => allowedEdgeKinds.has(e.kind));
    const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
    const visibleIds = new Set();

    if (opts.focusNodeId && nodeMap.has(opts.focusNodeId) && opts.hopDepth > 0) {
      visibleIds.add(opts.focusNodeId);
      let frontier = new Set([opts.focusNodeId]);
      for (let hop = 0; hop < opts.hopDepth; hop++) {
        const nextFrontier = new Set();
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
        if (frontier.size === 0) break;
      }
    } else {
      const q = (opts.searchQuery || '').trim().toLowerCase();
      for (const node of allNodes) {
        if (opts.languageFilter !== 'all' && (node.language || 'python') !== opts.languageFilter) {
          continue;
        }
        if (opts.packageFilter !== 'all' && node.package !== opts.packageFilter) {
          continue;
        }
        if (q) {
          const hay = `${node.name} ${node.module} ${node.file} ${node.language || ''} ${node.kind || ''} ${node.docstring || ''}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        visibleIds.add(node.id);
      }
    }

    const nodes = allNodes.filter((n) => visibleIds.has(n.id));
    const edges = candidateEdges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target));
    const extSet = new Set();
    if (opts.showExternalBases) {
      for (const n of nodes) {
        for (const b of n.externalBases || []) {
          extSet.add(b);
        }
      }
    }

    return {
      nodes,
      edges,
      externalBases: Array.from(extSet).sort(),
    };
  }

  // -------------------- Mermaid Generator --------------------
  function sanitizeMermaidId(rawId) {
    const cleaned = String(rawId).replace(/[^a-zA-Z0-9_]/g, '_');
    return /^[0-9]/.test(cleaned) ? `C_${cleaned}` : cleaned;
  }

  function sanitizeMermaidType(rawType) {
    if (!rawType) return '';
    return String(rawType)
      .replace(/[\[\]<>]/g, '~')
      .replace(/["`\r\n]/g, '')
      .replace(/\|/g, ' or ')
      .trim();
  }

  function sanitizeMermaidLabel(text) {
    return String(text || '').replace(/["`\r\n:]/g, ' ').trim();
  }

  function formatMermaidNode(node, opts, indent) {
    const lines = [];
    const mid = sanitizeMermaidId(node.id);
    lines.push(`${indent}class ${mid}["${node.name}"] {`);

    const stereos = [...(node.stereotypes || [])];
    if (node.kind && node.kind !== 'class' && !stereos.includes(node.kind)) {
      stereos.unshift(node.kind);
    }
    if (node.isMultipleInheritance) {
      stereos.push('multi-inherit');
    }
    if (stereos.length > 0) {
      lines.push(`${indent}  <<${stereos.join(', ')}>>`);
    }

    for (const attr of node.attributes || []) {
      if (opts.hidePrivate && attr.visibility === '-') continue;
      const t = sanitizeMermaidType(attr.type);
      lines.push(`${indent}  ${attr.visibility || '+'}${t ? `${t} ` : ''}${attr.name}`);
    }

    for (const m of node.methods || []) {
      if (opts.hidePrivate && m.visibility === '-') continue;
      if (opts.hideDunder && m.isDunder && m.name !== '__init__') continue;
      const paramsStr = (m.params || [])
        .map((p) => {
          const pt = sanitizeMermaidType(p.type);
          return pt ? `${pt} ${p.name}` : p.name;
        })
        .join(', ');
      const ret = m.returnType ? ` ${sanitizeMermaidType(m.returnType)}` : '';
      const cls = m.isAbstract ? '*' : (m.isStaticMethod || m.isClassMethod) ? '$' : '';
      lines.push(`${indent}  ${m.visibility || '+'}${m.name}(${paramsStr})${ret}${cls}`);
    }
    lines.push(`${indent}}`);
    return lines;
  }

  function generateMermaidFromFiltered(filtered, opts) {
    if (!filtered.nodes.length) {
      return 'classDiagram\n  class EmptyState["No matching architectural nodes found"] {\n    <<info>>\n  }';
    }
    const lines = ['classDiagram'];
    if (opts.groupByPackage) {
      const byPkg = new Map();
      for (const n of filtered.nodes) {
        const pkg = n.package || '(root)';
        if (!byPkg.has(pkg)) byPkg.set(pkg, []);
        byPkg.get(pkg).push(n);
      }
      for (const [pkg, pkgNodes] of byPkg.entries()) {
        lines.push(`  namespace ${sanitizeMermaidId(`pkg_${pkg}`)} {`);
        for (const n of pkgNodes) {
          lines.push(...formatMermaidNode(n, opts, '    '));
        }
        lines.push('  }');
      }
    } else {
      for (const n of filtered.nodes) {
        lines.push(...formatMermaidNode(n, opts, '  '));
      }
    }

    if (opts.showExternalBases && filtered.externalBases.length) {
      for (const ext of filtered.externalBases) {
        const extId = sanitizeMermaidId(`ext_${ext}`);
        lines.push(`  class ${extId}["${sanitizeMermaidLabel(ext)}"] {`);
        lines.push('    <<external>>');
        lines.push('  }');
      }
      for (const n of filtered.nodes) {
        const childId = sanitizeMermaidId(n.id);
        for (const ext of n.externalBases || []) {
          lines.push(`  ${sanitizeMermaidId(`ext_${ext}`)} <|-- ${childId}`);
        }
      }
    }

    for (const edge of filtered.edges) {
      const src = sanitizeMermaidId(edge.source);
      const tgt = sanitizeMermaidId(edge.target);
      const lbl = sanitizeMermaidLabel(edge.label);
      if (edge.kind === 'inheritance') {
        lines.push(`  ${tgt} <|-- ${src} : inherits`);
      } else if (edge.kind === 'implementation') {
        lines.push(`  ${tgt} <|.. ${src} : implements`);
      } else if (edge.kind === 'composition') {
        lines.push(`  ${src} *-- ${tgt} : ${lbl || 'has'}`);
      } else {
        lines.push(`  ${src} --> ${tgt} : ${lbl || 'uses'}`);
      }
    }
    return lines.join('\n');
  }

  // -------------------- Draw.io (.drawio XML) Builder --------------------
  function xmlAttrEscape(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildNodeDrawioInfo(node, opts) {
    const attrs = (node.attributes || []).filter((a) => !(opts.hidePrivate && a.visibility === '-'));
    const methods = (node.methods || []).filter((m) => {
      if (opts.hidePrivate && m.visibility === '-') return false;
      if (opts.hideDunder && m.isDunder && m.name !== '__init__') return false;
      return true;
    });

    const stereos = [...(node.stereotypes || [])];
    if (node.kind && node.kind !== 'class' && !stereos.includes(node.kind)) {
      stereos.unshift(node.kind);
    }
    if (node.isMultipleInheritance) {
      stereos.push(`MRO:${node.baseCount}`);
    }

    const headerLines = [];
    if (stereos.length) {
      headerLines.push(`<i>&lt;&lt;${escapeHtml(stereos.join(', '))}&gt;&gt;</i>`);
    }
    const langTag = node.language ? ` <span style="font-size:10px;opacity:0.7;">[${escapeHtml(node.language)}]</span>` : '';
    headerLines.push(`<b>${escapeHtml(node.name)}</b>${langTag}`);

    const attrLines = attrs.slice(0, 14).map((a) => {
      const t = a.type ? `: ${escapeHtml(a.type)}` : '';
      return `${escapeHtml(a.visibility || '+')} ${escapeHtml(a.name)}${t}`;
    });
    if (attrs.length > 14) {
      attrLines.push(`<i>... +${attrs.length - 14} more</i>`);
    }

    const methodLines = methods.slice(0, 16).map((m) => {
      const pStr = (m.params || []).map((p) => (p.type ? `${p.name}: ${p.type}` : p.name)).join(', ');
      const ret = m.returnType ? ` -&gt; ${escapeHtml(m.returnType)}` : '';
      const prefix = m.isAsync ? 'async ' : '';
      return `${escapeHtml(m.visibility || '+')} ${prefix}${escapeHtml(m.name)}(${escapeHtml(pStr)})${ret}`;
    });
    if (methods.length > 16) {
      methodLines.push(`<i>... +${methods.length - 16} more</i>`);
    }

    const parts = [`<div style="text-align:center;">${headerLines.join('<br/>')}</div>`];
    if (attrLines.length) parts.push(`<hr size="1"/>${attrLines.join('<br/>')}`);
    if (methodLines.length) parts.push(`<hr size="1"/>${methodLines.join('<br/>')}`);

    const plainLengths = [
      node.name.length + 6,
      ...attrLines.map((l) => l.replace(/<[^>]+>/g, '').length),
      ...methodLines.map((l) => l.replace(/<[^>]+>/g, '').length),
    ];
    const maxChars = Math.max(18, ...plainLengths);
    const width = Math.max(210, Math.min(430, maxChars * 7 + 34));
    const totalLines = headerLines.length + attrLines.length + methodLines.length;
    const height = Math.max(68, 28 + totalLines * 16 + (attrLines.length ? 14 : 0) + (methodLines.length ? 14 : 0));

    return { width, height, htmlLabel: parts.join('') };
  }

  function exportDrawioXml(theme) {
    const nodes = currentFiltered.nodes || [];
    const edges = currentFiltered.edges || [];
    const opts = state.options;

    const isDark = theme === 'dark';
    const bg = isDark ? '#05080f' : '#ffffff';
    const pkgFill = isDark ? '#081224' : '#f8fafc';
    const pkgStroke = isDark ? '#00f0ff' : '#94a3b8';
    const pkgFont = isDark ? '#6f8fb3' : '#334155';
    const boxFill = isDark ? '#0b1424' : '#ffffff';
    const boxStroke = isDark ? '#00f0ff' : '#1e293b';
    const boxFont = isDark ? '#d6ecff' : '#0f172a';
    const multiFill = isDark ? '#1a0c18' : '#fff1f2';
    const multiStroke = isDark ? '#ff4d6d' : '#e11d48';

    const inhColor = isDark ? '#ff4d6d' : '#dc2626';
    const impColor = isDark ? '#c792ea' : '#7c3aed';
    const compColor = isDark ? '#00f0ff' : '#0284c7';
    const depColor = isDark ? '#ffb84d' : '#d97706';

    const boxInfo = new Map();
    for (const n of nodes) {
      boxInfo.set(n.id, buildNodeDrawioInfo(n, opts));
    }

    // Use live Cytoscape coordinates scaled up so larger UML class cards don't overlap
    const posMap = new Map();
    if (cy) {
      const cyNodes = cy.nodes('[!isPackage][!isExternal]');
      if (cyNodes.length > 0) {
        const SCALE = 2.2;
        let minX = Infinity;
        let minY = Infinity;
        cyNodes.forEach((cn) => {
          const p = cn.position();
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
        });
        cyNodes.forEach((cn) => {
          const p = cn.position();
          const info = boxInfo.get(cn.id());
          if (info) {
            posMap.set(cn.id(), {
              x: (p.x - minX) * SCALE + 60,
              y: (p.y - minY) * SCALE + 60,
            });
          }
        });
      }
    }

    if (posMap.size < nodes.length) {
      const byPkg = new Map();
      for (const n of nodes) {
        const pkg = n.package || '(root)';
        if (!byPkg.has(pkg)) byPkg.set(pkg, []);
        byPkg.get(pkg).push(n);
      }
      let pkgX = 40;
      for (const pkgNodes of byPkg.values()) {
        const cols = Math.max(1, Math.ceil(Math.sqrt(pkgNodes.length)));
        let curY = 60;
        const colWidths = new Array(cols).fill(0);
        const rows = [];
        for (let i = 0; i < pkgNodes.length; i += cols) {
          rows.push(pkgNodes.slice(i, i + cols));
        }
        for (const row of rows) {
          row.forEach((n, ci) => {
            colWidths[ci] = Math.max(colWidths[ci], boxInfo.get(n.id).width);
          });
        }
        for (const row of rows) {
          const rowH = Math.max(...row.map((n) => boxInfo.get(n.id).height));
          let curX = pkgX;
          row.forEach((n, ci) => {
            if (!posMap.has(n.id)) posMap.set(n.id, { x: curX, y: curY });
            curX += colWidths[ci] + 48;
          });
          curY += rowH + 52;
        }
        pkgX += colWidths.reduce((a, b) => a + b, 0) + cols * 48 + 70;
      }
    }

    const cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>'];
    let nextId = 2;
    const idMap = new Map();

    if (opts.groupByPackage && nodes.length) {
      const byPkg = new Map();
      for (const n of nodes) {
        const pkg = n.package || '(root)';
        if (!byPkg.has(pkg)) byPkg.set(pkg, []);
        byPkg.get(pkg).push(n);
      }

      for (const [pkg, pkgNodes] of byPkg.entries()) {
        const minX = Math.min(...pkgNodes.map((n) => posMap.get(n.id).x)) - 24;
        const minY = Math.min(...pkgNodes.map((n) => posMap.get(n.id).y)) - 42;
        const maxX = Math.max(...pkgNodes.map((n) => posMap.get(n.id).x + boxInfo.get(n.id).width)) + 24;
        const maxY = Math.max(...pkgNodes.map((n) => posMap.get(n.id).y + boxInfo.get(n.id).height)) + 24;

        const pkgCellId = `pkg_${nextId++}`;
        const pkgStyle = `swimlane;whiteSpace=wrap;html=1;startSize=28;rounded=1;fillColor=${pkgFill};strokeColor=${pkgStroke};fontColor=${pkgFont};dashed=1;fontStyle=1;`;
        cells.push(
          `<mxCell id="${pkgCellId}" value="${xmlAttrEscape(pkg)}" style="${pkgStyle}" vertex="1" parent="1">` +
            `<mxGeometry x="${minX.toFixed(1)}" y="${minY.toFixed(1)}" width="${(maxX - minX).toFixed(1)}" height="${(maxY - minY).toFixed(1)}" as="geometry"/>` +
            `</mxCell>`
        );

        for (const n of pkgNodes) {
          const cid = `node_${nextId++}`;
          idMap.set(n.id, cid);
          const info = boxInfo.get(n.id);
          const p = posMap.get(n.id);
          const fill = n.isMultipleInheritance ? multiFill : boxFill;
          const stroke = n.isMultipleInheritance ? multiStroke : boxStroke;
          const style = `rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacingLeft=8;spacingRight=8;spacingTop=6;spacingBottom=6;fillColor=${fill};strokeColor=${stroke};fontColor=${boxFont};strokeWidth=1.5;`;
          cells.push(
            `<mxCell id="${cid}" value="${xmlAttrEscape(info.htmlLabel)}" style="${style}" vertex="1" parent="${pkgCellId}">` +
              `<mxGeometry x="${(p.x - minX).toFixed(1)}" y="${(p.y - minY).toFixed(1)}" width="${info.width}" height="${info.height}" as="geometry"/>` +
              `</mxCell>`
          );
        }
      }
    } else {
      for (const n of nodes) {
        const cid = `node_${nextId++}`;
        idMap.set(n.id, cid);
        const info = boxInfo.get(n.id);
        const p = posMap.get(n.id);
        const fill = n.isMultipleInheritance ? multiFill : boxFill;
        const stroke = n.isMultipleInheritance ? multiStroke : boxStroke;
        const style = `rounded=1;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacingLeft=8;spacingRight=8;spacingTop=6;spacingBottom=6;fillColor=${fill};strokeColor=${stroke};fontColor=${boxFont};strokeWidth=1.5;`;
        cells.push(
          `<mxCell id="${cid}" value="${xmlAttrEscape(info.htmlLabel)}" style="${style}" vertex="1" parent="1">` +
            `<mxGeometry x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" width="${info.width}" height="${info.height}" as="geometry"/>` +
            `</mxCell>`
        );
      }
    }

    for (const edge of edges) {
      const srcCid = idMap.get(edge.source);
      const tgtCid = idMap.get(edge.target);
      if (!srcCid || !tgtCid) continue;
      const eid = `edge_${nextId++}`;
      let style = '';
      if (edge.kind === 'inheritance') {
        style = `endArrow=block;endFill=0;html=1;rounded=1;edgeStyle=orthogonalEdgeStyle;strokeColor=${inhColor};fontColor=${inhColor};strokeWidth=1.6;`;
      } else if (edge.kind === 'implementation') {
        style = `dashed=1;endArrow=block;endFill=0;html=1;rounded=1;edgeStyle=orthogonalEdgeStyle;strokeColor=${impColor};fontColor=${impColor};strokeWidth=1.5;`;
      } else if (edge.kind === 'composition') {
        style = `startArrow=diamondThin;startFill=1;endArrow=open;endFill=0;html=1;rounded=1;edgeStyle=orthogonalEdgeStyle;strokeColor=${compColor};fontColor=${compColor};strokeWidth=1.5;`;
      } else {
        style = `dashed=1;endArrow=open;endFill=0;html=1;rounded=1;edgeStyle=orthogonalEdgeStyle;strokeColor=${depColor};fontColor=${depColor};strokeWidth=1.2;`;
      }
      cells.push(
        `<mxCell id="${eid}" value="${xmlAttrEscape(edge.label || '')}" style="${style}" edge="1" parent="1" source="${srcCid}" target="${tgtCid}">` +
          `<mxGeometry relative="1" as="geometry"/>` +
          `</mxCell>`
      );
    }

    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<mxfile host="AdiGraph" agent="AdiGraph 0.1.0" version="24.0.0">\n` +
      `  <diagram id="adigraph-architecture" name="AdiGraph Architecture">\n` +
      `    <mxGraphModel dx="1422" dy="794" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1600" pageHeight="1200" background="${bg}">\n` +
      `      <root>\n        ${cells.join('\n        ')}\n      </root>\n` +
      `    </mxGraphModel>\n` +
      `  </diagram>\n` +
      `</mxfile>\n`;

    downloadBlob(new Blob([xml], { type: 'application/xml;charset=utf-8' }), `${getRepoSlug()}-${theme}.drawio`);
    showToast(`Exported ${getRepoSlug()}-${theme}.drawio`);
  }

  // -------------------- Raster (PNG / JPEG) & PDF Export --------------------
  async function rasterizeMermaidSvg(format, quality) {
    if (!currentMermaidSvg) {
      await renderMermaid();
    }
    const svgEl = mermaidRenderWrap.querySelector('svg');
    if (!svgEl) {
      throw new Error('Mermaid diagram not rendered yet');
    }

    const clone = svgEl.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const vb = svgEl.viewBox && svgEl.viewBox.baseVal;
    const width = Math.ceil((vb && vb.width) || mermaidBaseSize.width || 1200);
    const height = Math.ceil((vb && vb.height) || mermaidBaseSize.height || 800);
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));

    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('width', '100%');
    bgRect.setAttribute('height', '100%');
    bgRect.setAttribute('fill', '#05080f');
    clone.insertBefore(bgRect, clone.firstChild);

    const serialized = new XMLSerializer().serializeToString(clone);
    const svgDataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serialized);

    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Failed to rasterize SVG'));
      img.src = svgDataUrl;
    });

    const scale = width > 3200 || height > 3200 ? 1 : 2;
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    return {
      dataUrl: canvas.toDataURL(mime, quality),
      width: canvas.width,
      height: canvas.height,
    };
  }

  async function captureActiveDiagramImage(format) {
    const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    if (state.activeTab === 'graph' && cy) {
      const dataUrl =
        format === 'jpeg'
          ? cy.jpg({ full: true, scale: 2, bg: '#05080f', quality: 0.95 })
          : cy.png({ full: true, scale: 2, bg: '#05080f' });

      const img = new Image();
      await new Promise((resolve) => {
        img.onload = resolve;
        img.src = dataUrl;
      });
      return { dataUrl, width: img.naturalWidth || 1600, height: img.naturalHeight || 900, mime };
    }

    const res = await rasterizeMermaidSvg(format, 0.95);
    return { ...res, mime };
  }

  function buildPdfFromJpegDataUrl(jpegDataUrl, pxWidth, pxHeight) {
    const base64 = jpegDataUrl.split(',')[1] || '';
    const binStr = atob(base64);
    const jpegBytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      jpegBytes[i] = binStr.charCodeAt(i);
    }

    // Scale page size in PDF points cleanly
    const maxPt = 1600;
    const minPt = 420;
    let ptW = pxWidth * 0.75;
    let ptH = pxHeight * 0.75;
    const largest = Math.max(ptW, ptH);
    if (largest > maxPt) {
      const r = maxPt / largest;
      ptW *= r;
      ptH *= r;
    } else if (largest < minPt) {
      const r = minPt / largest;
      ptW *= r;
      ptH *= r;
    }
    const wStr = ptW.toFixed(2);
    const hStr = ptH.toFixed(2);

    const enc = new TextEncoder();
    const parts = [];
    const offsets = [0];
    let byteLen = 0;

    function pushStr(s) {
      const bytes = enc.encode(s);
      parts.push(bytes);
      byteLen += bytes.length;
    }
    function pushBytes(b) {
      parts.push(b);
      byteLen += b.length;
    }

    pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

    offsets.push(byteLen);
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    offsets.push(byteLen);
    pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

    offsets.push(byteLen);
    pushStr(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wStr} ${hStr}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
    );

    offsets.push(byteLen);
    pushStr(
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pxWidth} /Height ${pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushStr('\nendstream\nendobj\n');

    const contentStream = `q\n${wStr} 0 0 ${hStr} 0 0 cm\n/Im0 Do\nQ\n`;
    offsets.push(byteLen);
    pushStr(`5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);

    const xrefStart = byteLen;
    pushStr(`xref\n0 6\n0000000000 65535 f \n`);
    for (let i = 1; i <= 5; i++) {
      pushStr(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    }
    pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

    return new Blob(parts, { type: 'application/pdf' });
  }

  async function handleExport(kind) {
    exportMenu.classList.add('hidden');
    const slug = getRepoSlug();

    try {
      if (kind === 'drawio-light') {
        exportDrawioXml('light');
      } else if (kind === 'drawio-dark') {
        exportDrawioXml('dark');
      } else if (kind === 'png' || kind === 'jpeg') {
        const img = await captureActiveDiagramImage(kind);
        downloadDataUrl(img.dataUrl, `${slug}.${kind}`);
        showToast(`Exported ${slug}.${kind}`);
      } else if (kind === 'pdf') {
        const img = await captureActiveDiagramImage('jpeg');
        const pdfBlob = buildPdfFromJpegDataUrl(img.dataUrl, img.width, img.height);
        downloadBlob(pdfBlob, `${slug}.pdf`);
        showToast(`Exported ${slug}.pdf`);
      } else if (kind === 'print-pdf') {
        window.print();
      } else if (kind === 'mmd') {
        downloadBlob(new Blob([currentMermaidCode], { type: 'text/plain;charset=utf-8' }), `${slug}.mmd`);
        showToast(`Exported ${slug}.mmd`);
      } else if (kind === 'md') {
        const md = `# ${slug} Architecture UML\n\n\`\`\`mermaid\n${currentMermaidCode}\n\`\`\`\n`;
        downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${slug}.md`);
        showToast(`Exported ${slug}.md`);
      } else if (kind === 'svg') {
        if (!currentMermaidSvg) {
          await renderMermaid();
        }
        if (!currentMermaidSvg) {
          showToast('Switch to Mermaid UML view first to export SVG');
          return;
        }
        downloadBlob(new Blob([currentMermaidSvg], { type: 'image/svg+xml;charset=utf-8' }), `${slug}.svg`);
        showToast(`Exported ${slug}.svg`);
      } else if (kind === 'json') {
        const jsonStr = JSON.stringify(fullGraph, null, 2);
        downloadBlob(new Blob([jsonStr], { type: 'application/json;charset=utf-8' }), `${slug}-ir.json`);
        showToast(`Exported ${slug}-ir.json`);
      } else if (kind === 'html') {
        if (APP_MODE === 'server') {
          const resp = await fetch('/api/export-html');
          const htmlText = await resp.text();
          downloadBlob(new Blob([htmlText], { type: 'text/html;charset=utf-8' }), `${slug}-blueprint.html`);
        } else {
          const cloneDoc = document.documentElement.cloneNode(true);
          const clearIds = ['cy', 'mermaidRenderWrap', 'hudStats', 'inspBody'];
          for (const id of clearIds) {
            const el = cloneDoc.querySelector(`#${id}`);
            if (el) el.innerHTML = '';
          }
          const insp = cloneDoc.querySelector('#inspector');
          if (insp) insp.classList.add('collapsed');
          const docHtml = '<!DOCTYPE html>\n' + cloneDoc.outerHTML;
          downloadBlob(new Blob([docHtml], { type: 'text/html;charset=utf-8' }), `${slug}-blueprint.html`);
        }
        showToast(`Exported ${slug}-blueprint.html`);
      }
    } catch (err) {
      showToast(`Export failed: ${err && err.message ? err.message : String(err)}`);
    }
  }

  // -------------------- UI & Cytoscape Rendering --------------------
  function setActiveTab(tab) {
    state.activeTab = tab;
    tabGraphBtn.classList.toggle('active', tab === 'graph');
    tabMermaidBtn.classList.toggle('active', tab === 'mermaid');
    graphPane.classList.toggle('active', tab === 'graph');
    mermaidPane.classList.toggle('active', tab === 'mermaid');

    if (tab === 'graph' && cy) {
      setTimeout(() => cy.resize(), 30);
    } else if (tab === 'mermaid') {
      renderMermaid();
    }
  }

  function initMermaid() {
    if (typeof mermaid === 'undefined') return;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'loose',
      theme: 'base',
      themeVariables: {
        darkMode: true,
        background: '#05080f',
        primaryColor: '#0b1424',
        primaryTextColor: '#d6ecff',
        primaryBorderColor: '#00f0ff',
        lineColor: '#00f0ff',
        secondaryColor: '#0d1b2e',
        tertiaryColor: '#070b14',
        classText: '#d6ecff',
        fontFamily: 'Consolas, Segoe UI, monospace',
      },
      class: { useMaxWidth: false },
    });
  }

  async function renderMermaid() {
    if (!currentMermaidCode || typeof mermaid === 'undefined') return;
    mermaidCodeArea.value = currentMermaidCode;
    renderSeq += 1;
    const renderId = `adigraph_uml_${renderSeq}`;
    try {
      const { svg } = await mermaid.render(renderId, currentMermaidCode);
      currentMermaidSvg = svg;
      mermaidRenderWrap.innerHTML = svg;
      const svgEl = mermaidRenderWrap.querySelector('svg');
      if (svgEl) {
        const rect = svgEl.getBoundingClientRect();
        mermaidBaseSize = { width: rect.width || 800, height: rect.height || 600 };
      }
      applyMermaidZoom();
    } catch (err) {
      mermaidRenderWrap.innerHTML = `<pre style="color:#ff4d6d;padding:12px;">Mermaid render error:\n${escapeHtml(
        err && err.message ? err.message : String(err)
      )}</pre>`;
    }
  }

  function applyMermaidZoom() {
    const svgEl = mermaidRenderWrap.querySelector('svg');
    if (svgEl && mermaidBaseSize.width > 0) {
      svgEl.style.width = `${Math.round(mermaidBaseSize.width * mermaidScale)}px`;
      svgEl.style.height = `${Math.round(mermaidBaseSize.height * mermaidScale)}px`;
    }
    btnZoomReset.textContent = `${Math.round(mermaidScale * 100)}%`;
  }

  function updateZoomLabel() {
    if (!cy || !btnCyZoomReset) return;
    btnCyZoomReset.textContent = `${Math.round(cy.zoom() * 100)}%`;
  }

  function zoomCyBy(multiplier) {
    if (!cy) return;
    const targetZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cy.zoom() * multiplier));
    const rect = cyContainer.getBoundingClientRect();
    cy.stop(true);
    cy.animate({
      zoom: { level: targetZoom, renderedPosition: { x: rect.width / 2, y: rect.height / 2 } },
      duration: 150,
      easing: 'ease-out',
    });
  }

  function runLayout(layoutName) {
    if (!cy) return;
    const opts =
      layoutName === 'breadthfirst'
        ? { name: 'breadthfirst', directed: true, spacingFactor: 1.35, padding: 36, animate: true, animationDuration: 300 }
        : layoutName === 'concentric'
          ? { name: 'concentric', minNodeSpacing: 45, padding: 36, animate: true, animationDuration: 300 }
          : {
              name: 'cose',
              animate: true,
              animationDuration: 350,
              nodeRepulsion: () => 8500,
              idealEdgeLength: () => 130,
              edgeElasticity: () => 100,
              padding: 40,
            };
    cy.layout(opts).run();
  }

  function buildCytoscape(filtered) {
    if (typeof cytoscape === 'undefined') return;
    const elements = [];
    const pkgSet = new Set();

    if (state.options.groupByPackage) {
      for (const n of filtered.nodes) pkgSet.add(n.package || '(root)');
      for (const pkg of pkgSet) {
        elements.push({ data: { id: `pkg:${pkg}`, label: pkg, isPackage: true } });
      }
    }

    for (const n of filtered.nodes) {
      const mroTag = n.isMultipleInheritance ? ` [MRO:${n.baseCount}]` : '';
      const kindTag = n.kind && n.kind !== 'class' ? `«${n.kind}» ` : '';
      elements.push({
        data: {
          id: n.id,
          label: `${kindTag}${n.name}${mroTag}`,
          parent: state.options.groupByPackage ? `pkg:${n.package || '(root)'}` : undefined,
          isMulti: n.isMultipleInheritance,
          isFocused: state.options.focusNodeId === n.id,
          nodeData: n,
        },
      });
    }

    if (state.options.showExternalBases) {
      for (const ext of filtered.externalBases) {
        elements.push({ data: { id: `ext:${ext}`, label: ext, isExternal: true } });
      }
      for (const n of filtered.nodes) {
        for (const ext of n.externalBases || []) {
          elements.push({
            data: { id: `${n.id}->ext:${ext}`, source: n.id, target: `ext:${ext}`, kind: 'inheritance', label: 'inherits' },
          });
        }
      }
    }

    for (const edge of filtered.edges) {
      elements.push({
        data: { id: edge.id, source: edge.source, target: edge.target, kind: edge.kind, label: edge.label },
      });
    }

    if (cy) cy.destroy();

    cy = cytoscape({
      container: cyContainer,
      elements,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      userZoomingEnabled: false,
      userPanningEnabled: true,
      boxSelectionEnabled: false,
      style: [
        {
          selector: 'node[?isPackage]',
          style: {
            'background-color': '#081224',
            'background-opacity': 0.55,
            'border-color': '#00f0ff',
            'border-opacity': 0.25,
            'border-width': 1,
            'border-style': 'dashed',
            label: 'data(label)',
            color: '#6f8fb3',
            'font-size': 11,
            'text-valign': 'top',
            'text-halign': 'center',
            'text-margin-y': -6,
            padding: 18,
          },
        },
        {
          selector: 'node[!isPackage]',
          style: {
            shape: 'round-rectangle',
            width: 'label',
            height: 30,
            padding: '10px',
            'background-color': '#0b1424',
            'border-width': 1.5,
            'border-color': '#00f0ff',
            label: 'data(label)',
            color: '#d6ecff',
            'font-size': 12,
            'font-family': 'Consolas, monospace',
            'text-valign': 'center',
            'text-halign': 'center',
          },
        },
        {
          selector: 'node[?isMulti]',
          style: { 'border-color': '#ff4d6d', 'border-width': 2, 'background-color': '#1a0c18' },
        },
        {
          selector: 'node[?isExternal]',
          style: { 'border-style': 'dashed', 'border-color': '#46688a', 'background-color': '#070b14', color: '#6f8fb3' },
        },
        {
          selector: 'node[?isFocused]',
          style: { 'border-color': '#ffb84d', 'border-width': 2.5, 'background-color': '#1b160a' },
        },
        {
          selector: 'edge[kind="inheritance"]',
          style: { width: 2, 'line-color': '#ff4d6d', 'target-arrow-color': '#ff4d6d', 'target-arrow-shape': 'triangle', 'curve-style': 'bezier' },
        },
        {
          selector: 'edge[kind="implementation"]',
          style: { width: 1.8, 'line-style': 'dashed', 'line-color': '#c792ea', 'target-arrow-color': '#c792ea', 'target-arrow-shape': 'triangle', 'curve-style': 'bezier' },
        },
        {
          selector: 'edge[kind="composition"]',
          style: { width: 1.8, 'line-color': '#00f0ff', 'target-arrow-color': '#00f0ff', 'target-arrow-shape': 'diamond', 'curve-style': 'bezier' },
        },
        {
          selector: 'edge[kind="dependency"]',
          style: { width: 1.4, 'line-style': 'dashed', 'line-color': '#ffb84d', 'target-arrow-color': '#ffb84d', 'target-arrow-shape': 'vee', 'curve-style': 'bezier' },
        },
        { selector: '.dimmed', style: { opacity: 0.14 } },
        { selector: '.highlighted', style: { opacity: 1, 'z-index': 999 } },
        { selector: 'node:selected', style: { 'border-color': '#7dffb3', 'border-width': 2.5 } },
      ],
    });

    cy.on('mouseover', 'node[!isPackage]', (evt) => {
      const hood = evt.target.closedNeighborhood();
      cy.elements().not('[?isPackage]').addClass('dimmed');
      hood.removeClass('dimmed').addClass('highlighted');
    });

    cy.on('mouseout', 'node[!isPackage]', () => {
      cy.elements().removeClass('dimmed').removeClass('highlighted');
    });

    cy.on('tap', 'node[!isPackage]', (evt) => {
      const data = evt.target.data();
      if (data.nodeData) selectNode(data.nodeData);
    });

    cy.on('tap', (evt) => {
      if (evt.target === cy) selectedNodeId = null;
    });

    cy.on('dbltap', (evt) => {
      if (evt.target === cy) cy.fit(undefined, 36);
    });

    cy.on('zoom layoutstop', updateZoomLabel);
    runLayout(state.layout);
    updateZoomLabel();
  }

  function selectNode(node) {
    selectedNodeId = node.id;
    inspector.classList.remove('collapsed');
    inspTitle.textContent = node.name;

    const badges = [
      node.language ? `<span class="badge lang">${escapeHtml(node.language)}</span>` : '',
      node.kind ? `<span class="badge">&lt;&lt;${escapeHtml(node.kind)}&gt;&gt;</span>` : '',
      ...(node.stereotypes || [])
        .filter((s) => s !== node.kind)
        .map((s) => `<span class="badge">&lt;&lt;${escapeHtml(s)}&gt;&gt;</span>`),
      node.isMultipleInheritance
        ? `<span class="badge multi">MULTI-INHERIT (${node.baseCount})</span>`
        : '',
    ].join('');

    const bases = node.bases || [];
    const impls = node.implements || [];
    const extBases = node.externalBases || [];

    const basesHtml =
      bases.length === 0 && impls.length === 0 && extBases.length === 0
        ? '<div class="empty-hint">None</div>'
        : `<ul class="member-list">
            ${bases.map((b) => `<li class="member-item clickable" data-jump-node="${escapeHtml(b)}">↑ ${escapeHtml(b)}</li>`).join('')}
            ${impls.map((b) => `<li class="member-item clickable" data-jump-node="${escapeHtml(b)}">◇ ${escapeHtml(b)} (implements)</li>`).join('')}
            ${extBases.map((b) => `<li class="member-item">↑ ${escapeHtml(b)} (external)</li>`).join('')}
          </ul>`;

    const visibleAttrs = (node.attributes || []).filter((a) => !(state.options.hidePrivate && a.visibility === '-'));
    const attrsHtml =
      visibleAttrs.length === 0
        ? '<div class="empty-hint">No attributes detected</div>'
        : `<ul class="member-list">${visibleAttrs
            .map(
              (a) =>
                `<li class="member-item"><span class="vis">${escapeHtml(a.visibility || '+')}</span>${escapeHtml(a.name)}${
                  a.type ? `: <span style="color:#7dffb3">${escapeHtml(a.type)}</span>` : ''
                }</li>`
            )
            .join('')}</ul>`;

    const visibleMethods = (node.methods || []).filter((m) => {
      if (state.options.hidePrivate && m.visibility === '-') return false;
      if (state.options.hideDunder && m.isDunder && m.name !== '__init__') return false;
      return true;
    });
    const methodsHtml =
      visibleMethods.length === 0
        ? '<div class="empty-hint">No methods shown</div>'
        : `<ul class="member-list">${visibleMethods
            .map((m) => {
              const pStr = (m.params || []).map((p) => (p.type ? `${p.name}: ${p.type}` : p.name)).join(', ');
              const ret = m.returnType ? ` -> ${m.returnType}` : '';
              return `<li class="member-item"><span class="vis">${escapeHtml(m.visibility || '+')}</span>${
                m.isAsync ? 'async ' : ''
              }${escapeHtml(m.name)}(${escapeHtml(pStr)})${escapeHtml(ret)}</li>`;
            })
            .join('')}</ul>`;

    const metrics = node.metrics || {};
    inspBody.innerHTML = `
      <div class="insp-section">
        <div class="insp-file">${escapeHtml(node.file)}:${node.line}</div>
        <div class="badge-row">${badges}</div>
        <div class="badge-row" style="margin-top:8px;">
          <button id="btnFocus1" class="amber">1-Hop Focus</button>
          <button id="btnFocus2" class="amber">2-Hop Focus</button>
        </div>
      </div>
      <div class="insp-section">
        <h4>Metrics</h4>
        <div class="metrics-grid">
          <div class="metric-box"><strong>${metrics.loc || '-'}</strong><span>LOC</span></div>
          <div class="metric-box"><strong>${metrics.fanIn ?? 0}</strong><span>Fan-In</span></div>
          <div class="metric-box"><strong>${metrics.fanOut ?? 0}</strong><span>Fan-Out</span></div>
        </div>
      </div>
      ${node.docstring ? `<div class="insp-section"><h4>Summary</h4><p class="insp-doc">${escapeHtml(node.docstring)}</p></div>` : ''}
      <div class="insp-section"><h4>Inheritance &amp; Traits</h4>${basesHtml}</div>
      <div class="insp-section"><h4>Attributes (${visibleAttrs.length})</h4>${attrsHtml}</div>
      <div class="insp-section"><h4>Methods (${visibleMethods.length})</h4>${methodsHtml}</div>
    `;

    document.getElementById('btnFocus1').addEventListener('click', () => {
      state.options.focusNodeId = node.id;
      state.options.hopDepth = 1;
      hopSelect.value = '1';
      applyFiltersAndRender();
    });

    document.getElementById('btnFocus2').addEventListener('click', () => {
      state.options.focusNodeId = node.id;
      state.options.hopDepth = 2;
      hopSelect.value = '2';
      applyFiltersAndRender();
    });

    inspBody.querySelectorAll('[data-jump-node]').forEach((el) => {
      el.addEventListener('click', () => {
        const targetId = el.getAttribute('data-jump-node');
        const target = getNodesList(fullGraph).find((n) => n.id === targetId);
        if (target) {
          selectNode(target);
          if (cy) {
            const cyNode = cy.getElementById(target.id);
            if (cyNode && cyNode.length > 0) {
              cy.animate({ center: { eles: cyNode }, duration: 250 });
              cyNode.select();
            }
          }
        }
      });
    });
  }

  function populateHeaderAndFilters(graph) {
    const stats = graph.stats || {};
    const langs = graph.languages || [];
    statsContainer.innerHTML = `
      <span class="stat-pill">FILES: ${stats.filesScanned || 0}</span>
      <span class="stat-pill">NODES: ${stats.nodeCount ?? stats.classCount ?? 0}</span>
      <span class="stat-pill">EDGES: ${stats.edgeCount || 0}</span>
      ${langs.length ? `<span class="stat-pill">LANGS: ${escapeHtml(langs.join(', '))}</span>` : ''}
      ${stats.multiInheritanceCount > 0 ? `<span class="stat-pill warn">MULTI-INHERIT: ${stats.multiInheritanceCount}</span>` : ''}
    `;

    const curLang = state.options.languageFilter;
    languageSelect.innerHTML = '<option value="all">All Languages</option>';
    for (const lang of langs) {
      const opt = document.createElement('option');
      opt.value = lang;
      opt.textContent = lang.toUpperCase();
      languageSelect.appendChild(opt);
    }
    languageSelect.value = langs.includes(curLang) ? curLang : 'all';
    state.options.languageFilter = languageSelect.value;

    const curPkg = state.options.packageFilter;
    const pkgs = graph.packages || [];
    packageSelect.innerHTML = '<option value="all">All Packages</option>';
    for (const pkg of pkgs) {
      const opt = document.createElement('option');
      opt.value = pkg;
      opt.textContent = pkg;
      packageSelect.appendChild(opt);
    }
    packageSelect.value = pkgs.includes(curPkg) ? curPkg : 'all';
    state.options.packageFilter = packageSelect.value;
  }

  function applyFiltersAndRender() {
    if (!fullGraph) return;
    currentFiltered = filterGraph(fullGraph, state.options);
    currentMermaidCode = generateMermaidFromFiltered(currentFiltered, state.options);
    buildCytoscape(currentFiltered);
    if (state.activeTab === 'mermaid') {
      renderMermaid();
    } else {
      mermaidCodeArea.value = currentMermaidCode;
      currentMermaidSvg = '';
    }
    if (selectedNodeId) {
      const found = getNodesList(fullGraph).find((n) => n.id === selectedNodeId);
      if (found) selectNode(found);
    }
  }

  function loadGraph(graph) {
    fullGraph = graph;
    selectedNodeId = null;
    state.options.focusNodeId = null;
    state.options.hopDepth = 0;
    hopSelect.value = '0';
    inspector.classList.add('collapsed');
    populateHeaderAndFilters(fullGraph);
    applyFiltersAndRender();
  }

  // -------------------- Event Wiring --------------------
  tabGraphBtn.addEventListener('click', () => setActiveTab('graph'));
  tabMermaidBtn.addEventListener('click', () => setActiveTab('mermaid'));

  btnExportMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    exportMenu.classList.toggle('hidden');
  });
  document.addEventListener('click', (e) => {
    if (!exportMenu.classList.contains('hidden') && !exportMenu.contains(e.target) && e.target !== btnExportMenu) {
      exportMenu.classList.add('hidden');
    }
  });
  exportMenu.querySelectorAll('[data-export]').forEach((btn) => {
    btn.addEventListener('click', () => handleExport(btn.getAttribute('data-export')));
  });

  if (APP_MODE === 'server') {
    btnOpenFolder.classList.remove('hidden');
    btnRescan.classList.remove('hidden');

    btnRescan.addEventListener('click', async () => {
      try {
        showToast('Rescanning repository...');
        const res = await fetch('/api/rescan', { method: 'POST' });
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        loadGraph(data);
        showToast(`Rescanned ${data.stats.nodeCount} nodes`);
      } catch (err) {
        showToast(`Rescan failed: ${err.message}`);
      }
    });

    btnOpenFolder.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/pick-folder', { method: 'POST' });
        const data = await res.json();
        if (data.cancelled) return;
        if (data.error) throw new Error(data.error);
        loadGraph(data);
        showToast(`Loaded ${data.stats.nodeCount} nodes`);
      } catch (err) {
        showToast(`Open folder failed: ${err.message}`);
      }
    });
  }

  languageSelect.addEventListener('change', () => {
    state.options.languageFilter = languageSelect.value;
    applyFiltersAndRender();
  });
  packageSelect.addEventListener('change', () => {
    state.options.packageFilter = packageSelect.value;
    applyFiltersAndRender();
  });

  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.options.searchQuery = searchInput.value;
      applyFiltersAndRender();
    }, 150);
  });

  layoutSelect.addEventListener('change', () => {
    state.layout = layoutSelect.value;
    runLayout(state.layout);
  });

  hopSelect.addEventListener('change', () => {
    const hops = Number(hopSelect.value);
    state.options.hopDepth = hops;
    if (hops > 0 && !state.options.focusNodeId && selectedNodeId) {
      state.options.focusNodeId = selectedNodeId;
    }
    if (hops === 0) state.options.focusNodeId = null;
    applyFiltersAndRender();
  });

  chkHidePrivate.addEventListener('change', () => {
    state.options.hidePrivate = chkHidePrivate.checked;
    applyFiltersAndRender();
  });
  chkHideDunder.addEventListener('change', () => {
    state.options.hideDunder = chkHideDunder.checked;
    applyFiltersAndRender();
  });
  chkShowDeps.addEventListener('change', () => {
    state.options.showDependencies = chkShowDeps.checked;
    applyFiltersAndRender();
  });
  chkShowExternal.addEventListener('change', () => {
    state.options.showExternalBases = chkShowExternal.checked;
    applyFiltersAndRender();
  });
  chkGroupPkg.addEventListener('change', () => {
    state.options.groupByPackage = chkGroupPkg.checked;
    applyFiltersAndRender();
  });

  btnFit.addEventListener('click', () => cy && cy.fit(undefined, 36));
  btnClearFocus.addEventListener('click', () => {
    state.options.focusNodeId = null;
    state.options.hopDepth = 0;
    state.options.searchQuery = '';
    state.options.languageFilter = 'all';
    state.options.packageFilter = 'all';
    searchInput.value = '';
    hopSelect.value = '0';
    languageSelect.value = 'all';
    packageSelect.value = 'all';
    applyFiltersAndRender();
  });

  cyContainer.addEventListener(
    'wheel',
    (e) => {
      if (!cy) return;
      e.preventDefault();
      e.stopPropagation();
      let delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 32;
      else if (e.deltaMode === 2) delta *= 400;
      const clamped = Math.max(-120, Math.min(120, delta));
      const factor = Math.exp(-clamped * 0.0022);
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cy.zoom() * factor));
      const rect = cyContainer.getBoundingClientRect();
      cy.zoom({ level: nextZoom, renderedPosition: { x: e.clientX - rect.left, y: e.clientY - rect.top } });
    },
    { passive: false }
  );

  btnCyZoomIn.addEventListener('click', () => zoomCyBy(1.25));
  btnCyZoomOut.addEventListener('click', () => zoomCyBy(0.8));
  btnCyZoomReset.addEventListener('click', () => {
    if (!cy) return;
    const rect = cyContainer.getBoundingClientRect();
    cy.animate({ zoom: { level: 1, renderedPosition: { x: rect.width / 2, y: rect.height / 2 } }, duration: 180, easing: 'ease-out' });
  });
  btnCyFit.addEventListener('click', () => cy && cy.animate({ fit: { padding: 36 }, duration: 200, easing: 'ease-out' }));
  btnCyCenterSel.addEventListener('click', () => {
    if (!cy || !selectedNodeId) {
      showToast('Click a node first to center on it');
      return;
    }
    const node = cy.getElementById(selectedNodeId);
    if (node && node.length > 0) {
      cy.animate({ center: { eles: node }, zoom: Math.max(cy.zoom(), 1.1), duration: 220, easing: 'ease-out' });
    }
  });

  let isMermaidPanning = false;
  let mermaidPanStart = { x: 0, y: 0, scrollLeft: 0, scrollTop: 0 };
  mermaidRenderWrap.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    isMermaidPanning = true;
    mermaidRenderWrap.classList.add('dragging');
    mermaidPanStart = { x: e.clientX, y: e.clientY, scrollLeft: mermaidRenderWrap.scrollLeft, scrollTop: mermaidRenderWrap.scrollTop };
  });
  window.addEventListener('mousemove', (e) => {
    if (!isMermaidPanning) return;
    mermaidRenderWrap.scrollLeft = mermaidPanStart.scrollLeft - (e.clientX - mermaidPanStart.x);
    mermaidRenderWrap.scrollTop = mermaidPanStart.scrollTop - (e.clientY - mermaidPanStart.y);
  });
  window.addEventListener('mouseup', () => {
    if (isMermaidPanning) {
      isMermaidPanning = false;
      mermaidRenderWrap.classList.remove('dragging');
    }
  });
  mermaidRenderWrap.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.12 : -0.12;
      mermaidScale = Math.min(2.5, Math.max(0.35, +(mermaidScale + step).toFixed(2)));
      applyMermaidZoom();
    },
    { passive: false }
  );

  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (state.activeTab !== 'graph' || !cy) return;
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomCyBy(1.25);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoomCyBy(0.8);
    } else if (e.key === '0') {
      e.preventDefault();
      cy.animate({ fit: { padding: 36 }, duration: 200 });
    } else if (e.key === '1') {
      e.preventDefault();
      btnCyZoomReset.click();
    }
  });

  btnToggleCode.addEventListener('click', () => {
    state.showCodeDrawer = !state.showCodeDrawer;
    mermaidCodeWrap.classList.toggle('hidden', !state.showCodeDrawer);
  });
  btnCopyMmd.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentMermaidCode);
      showToast('Mermaid syntax copied to clipboard');
    } catch {
      showToast('Copy failed — use Toggle .mmd Syntax');
    }
  });
  btnQuickDrawio.addEventListener('click', () => handleExport('drawio-light'));
  btnQuickPng.addEventListener('click', () => handleExport('png'));
  btnQuickPdf.addEventListener('click', () => handleExport('pdf'));
  btnExportSvg.addEventListener('click', () => handleExport('svg'));

  btnZoomIn.addEventListener('click', () => {
    mermaidScale = Math.min(2.5, +(mermaidScale + 0.15).toFixed(2));
    applyMermaidZoom();
  });
  btnZoomOut.addEventListener('click', () => {
    mermaidScale = Math.max(0.35, +(mermaidScale - 0.15).toFixed(2));
    applyMermaidZoom();
  });
  btnZoomReset.addEventListener('click', () => {
    mermaidScale = 1;
    applyMermaidZoom();
  });

  btnCloseInsp.addEventListener('click', () => inspector.classList.add('collapsed'));

  initMermaid();
  if (fullGraph) {
    loadGraph(fullGraph);
  }
})();
