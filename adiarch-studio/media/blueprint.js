(function () {
  const vscode = acquireVsCodeApi();

  let fullGraph = null;
  let cy = null;
  let selectedClassId = null;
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
      packageFilter: 'all',
      searchQuery: '',
      focusClassId: null,
      hopDepth: 0,
      hidePrivate: false,
      hideDunder: true,
      showDependencies: true,
      showExternalBases: false,
      groupByPackage: true,
    },
  };

  // DOM references
  const tabGraphBtn = document.getElementById('tabGraph');
  const tabMermaidBtn = document.getElementById('tabMermaid');
  const graphPane = document.getElementById('graphPane');
  const mermaidPane = document.getElementById('mermaidPane');

  const statsContainer = document.getElementById('hudStats');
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
  const btnRescan = document.getElementById('btnRescan');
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
  const btnSaveMmd = document.getElementById('btnSaveMmd');
  const btnSaveMd = document.getElementById('btnSaveMd');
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
    setTimeout(() => toastEl.classList.remove('show'), 2200);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function requestFilterUpdate() {
    vscode.postMessage({ type: 'applyFilters', options: state.options });
  }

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
    if (typeof mermaid === 'undefined') {
      return;
    }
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
      class: {
        useMaxWidth: false,
      },
    });
  }

  async function renderMermaid() {
    if (!currentMermaidCode || typeof mermaid === 'undefined') {
      return;
    }
    mermaidCodeArea.value = currentMermaidCode;
    renderSeq += 1;
    const renderId = `hud_uml_${renderSeq}`;
    try {
      const { svg } = await mermaid.render(renderId, currentMermaidCode);
      currentMermaidSvg = svg;
      mermaidRenderWrap.innerHTML = svg;
      const svgEl = mermaidRenderWrap.querySelector('svg');
      if (svgEl) {
        const rect = svgEl.getBoundingClientRect();
        mermaidBaseSize = {
          width: rect.width || 800,
          height: rect.height || 600,
        };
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
    if (!cy || !btnCyZoomReset) {
      return;
    }
    btnCyZoomReset.textContent = `${Math.round(cy.zoom() * 100)}%`;
  }

  function zoomCyBy(multiplier) {
    if (!cy) {
      return;
    }
    const targetZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cy.zoom() * multiplier));
    const rect = cyContainer.getBoundingClientRect();
    cy.stop(true);
    cy.animate({
      zoom: {
        level: targetZoom,
        renderedPosition: { x: rect.width / 2, y: rect.height / 2 },
      },
      duration: 150,
      easing: 'ease-out',
    });
  }

  function runLayout(layoutName) {
    if (!cy) {
      return;
    }
    const opts =
      layoutName === 'breadthfirst'
        ? {
            name: 'breadthfirst',
            directed: true,
            spacingFactor: 1.35,
            padding: 36,
            animate: true,
            animationDuration: 300,
          }
        : layoutName === 'concentric'
          ? {
              name: 'concentric',
              minNodeSpacing: 45,
              padding: 36,
              animate: true,
              animationDuration: 300,
            }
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
    if (typeof cytoscape === 'undefined') {
      return;
    }

    const elements = [];
    const pkgSet = new Set();

    if (state.options.groupByPackage) {
      for (const cls of filtered.classes) {
        pkgSet.add(cls.package);
      }
      for (const pkg of pkgSet) {
        elements.push({
          data: {
            id: `pkg:${pkg}`,
            label: pkg,
            isPackage: true,
          },
        });
      }
    }

    for (const cls of filtered.classes) {
      const tag = cls.isMultipleInheritance ? ` [MRO:${cls.baseCount}]` : '';
      elements.push({
        data: {
          id: cls.id,
          label: `${cls.name}${tag}`,
          parent: state.options.groupByPackage ? `pkg:${cls.package}` : undefined,
          isMulti: cls.isMultipleInheritance,
          isFocused: state.options.focusClassId === cls.id,
          clsData: cls,
        },
      });
    }

    if (state.options.showExternalBases) {
      for (const ext of filtered.externalBases) {
        elements.push({
          data: {
            id: `ext:${ext}`,
            label: ext,
            isExternal: true,
          },
        });
      }
      for (const cls of filtered.classes) {
        for (const ext of cls.externalBases) {
          elements.push({
            data: {
              id: `${cls.id}->ext:${ext}`,
              source: cls.id,
              target: `ext:${ext}`,
              kind: 'inheritance',
              label: 'inherits',
            },
          });
        }
      }
    }

    for (const edge of filtered.edges) {
      elements.push({
        data: {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          kind: edge.kind,
          label: edge.label,
        },
      });
    }

    if (cy) {
      cy.destroy();
    }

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
          style: {
            'border-color': '#ff4d6d',
            'border-width': 2,
            'background-color': '#1a0c18',
          },
        },
        {
          selector: 'node[?isExternal]',
          style: {
            'border-style': 'dashed',
            'border-color': '#46688a',
            'background-color': '#070b14',
            color: '#6f8fb3',
          },
        },
        {
          selector: 'node[?isFocused]',
          style: {
            'border-color': '#ffb84d',
            'border-width': 2.5,
            'background-color': '#1b160a',
          },
        },
        {
          selector: 'edge[kind="inheritance"]',
          style: {
            width: 2,
            'line-color': '#ff4d6d',
            'target-arrow-color': '#ff4d6d',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
          },
        },
        {
          selector: 'edge[kind="composition"]',
          style: {
            width: 1.8,
            'line-color': '#00f0ff',
            'target-arrow-color': '#00f0ff',
            'target-arrow-shape': 'diamond',
            'curve-style': 'bezier',
          },
        },
        {
          selector: 'edge[kind="dependency"]',
          style: {
            width: 1.4,
            'line-style': 'dashed',
            'line-color': '#ffb84d',
            'target-arrow-color': '#ffb84d',
            'target-arrow-shape': 'vee',
            'curve-style': 'bezier',
          },
        },
        {
          selector: '.dimmed',
          style: {
            opacity: 0.14,
          },
        },
        {
          selector: '.highlighted',
          style: {
            opacity: 1,
            'z-index': 999,
          },
        },
        {
          selector: 'node:selected',
          style: {
            'border-color': '#7dffb3',
            'border-width': 2.5,
          },
        },
      ],
    });

    // Obsidian-style hover spotlight
    cy.on('mouseover', 'node[!isPackage]', (evt) => {
      const node = evt.target;
      const hood = node.closedNeighborhood();
      cy.elements().not('[?isPackage]').addClass('dimmed');
      hood.removeClass('dimmed').addClass('highlighted');
    });

    cy.on('mouseout', 'node[!isPackage]', () => {
      cy.elements().removeClass('dimmed').removeClass('highlighted');
    });

    cy.on('tap', 'node[!isPackage]', (evt) => {
      const data = evt.target.data();
      if (data.clsData) {
        selectClass(data.clsData);
      }
    });

    cy.on('dbltap', 'node[!isPackage]', (evt) => {
      const data = evt.target.data();
      if (data.clsData) {
        vscode.postMessage({
          type: 'openLocation',
          file: data.clsData.absPath,
          line: data.clsData.line,
        });
      }
    });

    cy.on('tap', (evt) => {
      if (evt.target === cy) {
        selectedClassId = null;
      }
    });

    cy.on('dbltap', (evt) => {
      if (evt.target === cy) {
        cy.fit(undefined, 36);
      }
    });

    cy.on('zoom layoutstop', updateZoomLabel);

    runLayout(state.layout);
    updateZoomLabel();
  }

  function selectClass(cls) {
    selectedClassId = cls.id;
    inspector.classList.remove('collapsed');
    inspTitle.textContent = cls.name;

    const badges = [
      ...cls.stereotypes.map((s) => `<span class="badge">&lt;&lt;${escapeHtml(s)}&gt;&gt;</span>`),
      cls.isMultipleInheritance
        ? `<span class="badge multi">MULTIPLE INHERITANCE (${cls.baseCount} bases)</span>`
        : '',
    ].join('');

    const basesHtml =
      cls.bases.length === 0 && cls.externalBases.length === 0
        ? '<div class="empty-hint">None</div>'
        : `<ul class="member-list">
            ${cls.bases
              .map(
                (b) =>
                  `<li class="member-item clickable" data-jump-class="${escapeHtml(b)}">↑ ${escapeHtml(b)}</li>`
              )
              .join('')}
            ${cls.externalBases
              .map((b) => `<li class="member-item">↑ ${escapeHtml(b)} (external)</li>`)
              .join('')}
          </ul>`;

    const visibleAttrs = cls.attributes.filter(
      (a) => !(state.options.hidePrivate && a.visibility === '-')
    );
    const attrsHtml =
      visibleAttrs.length === 0
        ? '<div class="empty-hint">No attributes detected</div>'
        : `<ul class="member-list">${visibleAttrs
            .map(
              (a) =>
                `<li class="member-item"><span class="vis">${escapeHtml(
                  a.visibility
                )}</span>${escapeHtml(a.name)}${
                  a.type ? `: <span style="color:#7dffb3">${escapeHtml(a.type)}</span>` : ''
                }</li>`
            )
            .join('')}</ul>`;

    const visibleMethods = cls.methods.filter((m) => {
      if (state.options.hidePrivate && m.visibility === '-') {
        return false;
      }
      if (state.options.hideDunder && m.isDunder && m.name !== '__init__') {
        return false;
      }
      return true;
    });

    const methodsHtml =
      visibleMethods.length === 0
        ? '<div class="empty-hint">No methods shown</div>'
        : `<ul class="member-list">${visibleMethods
            .map((m) => {
              const pStr = m.params
                .map((p) => (p.type ? `${p.name}: ${p.type}` : p.name))
                .join(', ');
              const ret = m.returnType ? ` -> ${m.returnType}` : '';
              return `<li class="member-item clickable" data-open-line="${m.line}"><span class="vis">${escapeHtml(
                m.visibility
              )}</span>${m.isAsync ? 'async ' : ''}${escapeHtml(m.name)}(${escapeHtml(
                pStr
              )})${escapeHtml(ret)}</li>`;
            })
            .join('')}</ul>`;

    inspBody.innerHTML = `
      <div class="insp-section">
        <div class="insp-file">${escapeHtml(cls.file)}:${cls.line}</div>
        <div class="badge-row">${badges}</div>
        <div class="badge-row" style="margin-top:8px;">
          <button id="btnOpenSrc">Open in Editor</button>
          <button id="btnFocus1" class="amber">1-Hop Focus</button>
          <button id="btnFocus2" class="amber">2-Hop Focus</button>
        </div>
      </div>
      ${
        cls.docstring
          ? `<div class="insp-section"><h4>Summary</h4><p class="insp-doc">${escapeHtml(
              cls.docstring
            )}</p></div>`
          : ''
      }
      <div class="insp-section"><h4>Inherits From</h4>${basesHtml}</div>
      <div class="insp-section"><h4>Attributes (${visibleAttrs.length})</h4>${attrsHtml}</div>
      <div class="insp-section"><h4>Methods (${visibleMethods.length})</h4>${methodsHtml}</div>
    `;

    document.getElementById('btnOpenSrc').addEventListener('click', () => {
      vscode.postMessage({ type: 'openLocation', file: cls.absPath, line: cls.line });
    });

    document.getElementById('btnFocus1').addEventListener('click', () => {
      state.options.focusClassId = cls.id;
      state.options.hopDepth = 1;
      hopSelect.value = '1';
      requestFilterUpdate();
    });

    document.getElementById('btnFocus2').addEventListener('click', () => {
      state.options.focusClassId = cls.id;
      state.options.hopDepth = 2;
      hopSelect.value = '2';
      requestFilterUpdate();
    });

    inspBody.querySelectorAll('[data-open-line]').forEach((el) => {
      el.addEventListener('click', () => {
        const line = Number(el.getAttribute('data-open-line'));
        vscode.postMessage({ type: 'openLocation', file: cls.absPath, line });
      });
    });

    inspBody.querySelectorAll('[data-jump-class]').forEach((el) => {
      el.addEventListener('click', () => {
        const targetId = el.getAttribute('data-jump-class');
        if (!fullGraph) {
          return;
        }
        const target = fullGraph.classes.find((c) => c.id === targetId);
        if (target) {
          selectClass(target);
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
    statsContainer.innerHTML = `
      <span class="stat-pill">FILES: ${graph.stats.filesScanned}</span>
      <span class="stat-pill">CLASSES: ${graph.stats.classCount}</span>
      <span class="stat-pill">EDGES: ${graph.stats.edgeCount}</span>
      ${
        graph.stats.multiInheritanceCount > 0
          ? `<span class="stat-pill warn">MULTI-INHERIT: ${graph.stats.multiInheritanceCount}</span>`
          : ''
      }
    `;

    const currentPkg = state.options.packageFilter;
    packageSelect.innerHTML = '<option value="all">All Packages</option>';
    for (const pkg of graph.packages) {
      const opt = document.createElement('option');
      opt.value = pkg;
      opt.textContent = pkg;
      packageSelect.appendChild(opt);
    }
    packageSelect.value = graph.packages.includes(currentPkg) ? currentPkg : 'all';
    state.options.packageFilter = packageSelect.value;
  }

  // Event wiring
  tabGraphBtn.addEventListener('click', () => setActiveTab('graph'));
  tabMermaidBtn.addEventListener('click', () => setActiveTab('mermaid'));

  packageSelect.addEventListener('change', () => {
    state.options.packageFilter = packageSelect.value;
    requestFilterUpdate();
  });

  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.options.searchQuery = searchInput.value;
      requestFilterUpdate();
    }, 150);
  });

  layoutSelect.addEventListener('change', () => {
    state.layout = layoutSelect.value;
    runLayout(state.layout);
  });

  hopSelect.addEventListener('change', () => {
    const hops = Number(hopSelect.value);
    state.options.hopDepth = hops;
    if (hops > 0 && !state.options.focusClassId && selectedClassId) {
      state.options.focusClassId = selectedClassId;
    }
    if (hops === 0) {
      state.options.focusClassId = null;
    }
    requestFilterUpdate();
  });

  chkHidePrivate.addEventListener('change', () => {
    state.options.hidePrivate = chkHidePrivate.checked;
    requestFilterUpdate();
  });
  chkHideDunder.addEventListener('change', () => {
    state.options.hideDunder = chkHideDunder.checked;
    requestFilterUpdate();
  });
  chkShowDeps.addEventListener('change', () => {
    state.options.showDependencies = chkShowDeps.checked;
    requestFilterUpdate();
  });
  chkShowExternal.addEventListener('change', () => {
    state.options.showExternalBases = chkShowExternal.checked;
    requestFilterUpdate();
  });
  chkGroupPkg.addEventListener('change', () => {
    state.options.groupByPackage = chkGroupPkg.checked;
    requestFilterUpdate();
  });

  btnFit.addEventListener('click', () => {
    if (cy) {
      cy.fit(undefined, 36);
    }
  });

  // Normalized smooth cursor-centered wheel zoom for mouse wheels & trackpads
  cyContainer.addEventListener(
    'wheel',
    (e) => {
      if (!cy) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();

      let delta = e.deltaY;
      if (e.deltaMode === 1) {
        delta *= 32;
      } else if (e.deltaMode === 2) {
        delta *= 400;
      }
      const clamped = Math.max(-120, Math.min(120, delta));
      const factor = Math.exp(-clamped * 0.0022);
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cy.zoom() * factor));
      const rect = cyContainer.getBoundingClientRect();

      cy.zoom({
        level: nextZoom,
        renderedPosition: {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        },
      });
    },
    { passive: false }
  );

  btnCyZoomIn.addEventListener('click', () => zoomCyBy(1.25));
  btnCyZoomOut.addEventListener('click', () => zoomCyBy(0.8));
  btnCyZoomReset.addEventListener('click', () => {
    if (!cy) {
      return;
    }
    const rect = cyContainer.getBoundingClientRect();
    cy.animate({
      zoom: {
        level: 1,
        renderedPosition: { x: rect.width / 2, y: rect.height / 2 },
      },
      duration: 180,
      easing: 'ease-out',
    });
  });
  btnCyFit.addEventListener('click', () => {
    if (cy) {
      cy.animate({ fit: { padding: 36 }, duration: 200, easing: 'ease-out' });
    }
  });
  btnCyCenterSel.addEventListener('click', () => {
    if (!cy || !selectedClassId) {
      showToast('Click a class node first to center on it');
      return;
    }
    const node = cy.getElementById(selectedClassId);
    if (node && node.length > 0) {
      cy.animate({
        center: { eles: node },
        zoom: Math.max(cy.zoom(), 1.1),
        duration: 220,
        easing: 'ease-out',
      });
    }
  });

  // Drag-to-pan and wheel zoom inside Mermaid UML view
  let isMermaidPanning = false;
  let mermaidPanStart = { x: 0, y: 0, scrollLeft: 0, scrollTop: 0 };

  mermaidRenderWrap.addEventListener('mousedown', (e) => {
    if (e.button !== 0) {
      return;
    }
    isMermaidPanning = true;
    mermaidRenderWrap.classList.add('dragging');
    mermaidPanStart = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: mermaidRenderWrap.scrollLeft,
      scrollTop: mermaidRenderWrap.scrollTop,
    };
  });

  window.addEventListener('mousemove', (e) => {
    if (!isMermaidPanning) {
      return;
    }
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
      if (!e.ctrlKey && !e.metaKey) {
        return;
      }
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.12 : -0.12;
      mermaidScale = Math.min(2.5, Math.max(0.35, +(mermaidScale + step).toFixed(2)));
      applyMermaidZoom();
    },
    { passive: false }
  );

  // Keyboard shortcuts for graph zoom/fit
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return;
    }
    if (state.activeTab !== 'graph' || !cy) {
      return;
    }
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

  btnClearFocus.addEventListener('click', () => {
    state.options.focusClassId = null;
    state.options.hopDepth = 0;
    state.options.searchQuery = '';
    searchInput.value = '';
    hopSelect.value = '0';
    requestFilterUpdate();
  });

  btnRescan.addEventListener('click', () => {
    vscode.postMessage({ type: 'rescan' });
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
      vscode.postMessage({ type: 'copyText', text: currentMermaidCode });
    }
  });

  btnSaveMmd.addEventListener('click', () => {
    vscode.postMessage({ type: 'exportFile', ext: 'mmd', content: currentMermaidCode });
  });

  btnSaveMd.addEventListener('click', () => {
    const md = `# Python UML Class Diagram\n\n\`\`\`mermaid\n${currentMermaidCode}\n\`\`\`\n`;
    vscode.postMessage({ type: 'exportFile', ext: 'md', content: md });
  });

  btnExportSvg.addEventListener('click', () => {
    if (!currentMermaidSvg) {
      showToast('Switch to Mermaid UML view first to render SVG');
      return;
    }
    vscode.postMessage({ type: 'exportFile', ext: 'svg', content: currentMermaidSvg });
  });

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

  btnCloseInsp.addEventListener('click', () => {
    inspector.classList.add('collapsed');
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg.type === 'init') {
      fullGraph = msg.graph;
      populateHeaderAndFilters(fullGraph);
      if (msg.initialFocusClassId) {
        selectedClassId = msg.initialFocusClassId;
        state.options.focusClassId = msg.initialFocusClassId;
        state.options.hopDepth = 1;
        hopSelect.value = '1';
      } else {
        selectedClassId = null;
        state.options.focusClassId = null;
        state.options.hopDepth = 0;
        hopSelect.value = '0';
      }
      requestFilterUpdate();
    } else if (msg.type === 'stateUpdate') {
      currentMermaidCode = msg.mermaidCode;
      buildCytoscape(msg.filtered);
      if (state.activeTab === 'mermaid') {
        renderMermaid();
      } else {
        mermaidCodeArea.value = currentMermaidCode;
      }
      if (selectedClassId && fullGraph) {
        const cls = fullGraph.classes.find((c) => c.id === selectedClassId);
        if (cls) {
          selectClass(cls);
        }
      }
    } else if (msg.type === 'toast') {
      showToast(msg.message);
    }
  });

  initMermaid();
  vscode.postMessage({ type: 'ready' });
})();
