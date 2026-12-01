/**
 * /view2 — Minimalist Bar Chart View + Bar Controller (No logs)
 */
(function (global) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const { RemoteModel, renderTopBar, formatNumber, escapeHtml } = global.MVCCloud;

  const model = new RemoteModel();
  const updateBadge = renderTopBar(document.getElementById('top-bar'), 'view2', model.sheet);

  const stage = document.getElementById('view2-stage');
  const svg = document.getElementById('bar-svg');
  const selectEl = document.getElementById('bar-select');
  const valueInput = document.getElementById('bar-value-input');
  const sortEl = document.getElementById('bar-sort');
  const gridBtn = document.getElementById('toggle-grid-btn');
  const pctBtn = document.getElementById('toggle-pct-btn');
  const feedbackEl = document.getElementById('bar-feedback');
  const dragReadoutEl = document.getElementById('bar-drag-readout');
  const selectedPillEl = document.getElementById('bar-selected-pill');

  let selectedId = null;
  let sortMode = 'default';
  let showGrid = true;
  let showPct = false;
  let currentState = null;
  let dragState = null;
  let dragSyncTimer = null;

  function createSvg(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
    return el;
  }

  function computeNiceMax(val) {
    if (val <= 20) return 20;
    if (val <= 40) return 40;
    if (val <= 50) return 50;
    const mag = Math.pow(10, Math.floor(Math.log10(val)));
    return Math.ceil(val / mag) * mag;
  }

  function getOrderedItems(items) {
    const copy = [...items];
    if (sortMode === 'asc') copy.sort((a, b) => a.value - b.value);
    if (sortMode === 'desc') copy.sort((a, b) => b.value - a.value);
    return copy;
  }

  function renderBars(state) {
    currentState = state;
    if (!state.items.some((i) => i.id === selectedId)) {
      selectedId = state.items[0] ? state.items[0].id : null;
    }

    if (document.activeElement !== selectEl) {
      selectEl.innerHTML = state.items
        .map((i) => `<option value="${escapeHtml(i.id)}" ${i.id === selectedId ? 'selected' : ''}>${escapeHtml(i.label)} (${formatNumber(i.value)})</option>`)
        .join('');
    }

    const sel = state.items.find((i) => i.id === selectedId);
    if (sel) {
      if (document.activeElement !== valueInput) valueInput.value = sel.value;
      selectedPillEl.textContent = `${sel.label} = ${formatNumber(sel.value)}`;
      if (!dragState) {
        dragReadoutEl.textContent = `${sel.label} · ${sel.percentage.toFixed(1)}%`;
      }
    }

    svg.innerHTML = '';
    const items = getOrderedItems(state.items);
    const padLeft = 50;
    const padRight = 22;
    const padTop = 30;
    const padBottom = 48;
    const plotWidth = 440 - padLeft - padRight;
    const plotHeight = 290 - padTop - padBottom;
    const plotBottom = padTop + plotHeight;

    const maxVal = Math.max(20, ...items.map((i) => i.value));
    const scaleMax = dragState ? Math.max(dragState.scaleMax, computeNiceMax(maxVal)) : computeNiceMax(maxVal);

    svg.dataset.scaleMax = String(scaleMax);
    svg.dataset.plotTop = String(padTop);
    svg.dataset.plotHeight = String(plotHeight);

    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const val = (scaleMax / ticks) * i;
      const y = plotBottom - (val / scaleMax) * plotHeight;
      if (showGrid && i > 0) {
        svg.appendChild(createSvg('line', {
          x1: padLeft, y1: y.toFixed(1), x2: padLeft + plotWidth, y2: y.toFixed(1), class: 'bar-gridline'
        }));
      }
      const tickLabel = createSvg('text', {
        x: padLeft - 10, y: (y + 4).toFixed(1), 'text-anchor': 'end', class: 'axis-text'
      });
      tickLabel.textContent = formatNumber(Math.round(val * 10) / 10);
      svg.appendChild(tickLabel);
    }

    svg.appendChild(createSvg('line', { x1: padLeft, y1: padTop, x2: padLeft, y2: plotBottom, class: 'axis-line' }));
    svg.appendChild(createSvg('line', { x1: padLeft, y1: plotBottom, x2: padLeft + plotWidth, y2: plotBottom, class: 'axis-line' }));

    const slotWidth = plotWidth / Math.max(1, items.length);
    const barWidth = Math.min(60, slotWidth * 0.56);

    items.forEach((item, idx) => {
      const barHeight = Math.min(plotHeight, (item.value / scaleMax) * plotHeight);
      const x = padLeft + idx * slotWidth + (slotWidth - barWidth) / 2;
      const y = plotBottom - barHeight;
      const isSel = item.id === selectedId;

      const g = createSvg('g', {
        'data-bar-id': item.id,
        class: `bar-group ${isSel ? 'is-selected' : ''}`,
        tabindex: '0',
        role: 'button',
        'aria-pressed': isSel ? 'true' : 'false',
        'aria-label': `${item.label}: ${formatNumber(item.value)}`
      });

      g.appendChild(createSvg('rect', {
        x: x.toFixed(1), y: y.toFixed(1), width: barWidth.toFixed(1), height: Math.max(2, barHeight).toFixed(1),
        rx: '4', fill: item.color
      }));

      if (isSel) {
        g.appendChild(createSvg('rect', {
          x: (x - 4).toFixed(1), y: (y - 4).toFixed(1),
          width: (barWidth + 8).toFixed(1), height: (Math.max(2, barHeight) + 8).toFixed(1),
          rx: '6', fill: 'none', stroke: 'var(--ink-primary)', 'stroke-width': '1.4', 'stroke-dasharray': '4 3'
        }));
      }

      const topText = createSvg('text', {
        x: (x + barWidth / 2).toFixed(1), y: Math.max(16, y - 10).toFixed(1), 'text-anchor': 'middle', class: 'bar-value-text'
      });
      topText.textContent = showPct
        ? `${formatNumber(item.value)} (${item.percentage.toFixed(0)}%)`
        : formatNumber(item.value);

      const catText = createSvg('text', {
        x: (x + barWidth / 2).toFixed(1), y: (plotBottom + 22).toFixed(1), 'text-anchor': 'middle', class: 'axis-cat-text'
      });
      catText.textContent = item.label.length > 9 ? item.label.slice(0, 8) + '…' : item.label;

      const handle = createSvg('rect', {
        x: (x + barWidth * 0.18).toFixed(1), y: (y - 5).toFixed(1),
        width: (barWidth * 0.64).toFixed(1), height: '10', rx: '4',
        class: 'bar-drag-handle', 'data-drag-bar-id': item.id
      });

      g.append(topText, catText, handle);
      svg.appendChild(g);
    });
  }

  function pointerYToValue(clientY, ds) {
    const rect = svg.getBoundingClientRect();
    const svgY = ((clientY - rect.top) / rect.height) * 290;
    const plotBottom = ds.plotTop + ds.plotHeight;
    const ratio = Math.max(0, Math.min(1.12, (plotBottom - svgY) / ds.plotHeight));
    return Math.max(0, Math.round(ratio * ds.scaleMax));
  }

  svg.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('[data-drag-bar-id]');
    if (!handle) return;
    e.preventDefault();
    selectedId = handle.dataset.dragBarId;
    feedbackEl.textContent = '';
    dragState = {
      barId: selectedId,
      pointerId: e.pointerId,
      scaleMax: Number(svg.dataset.scaleMax) || 20,
      plotTop: Number(svg.dataset.plotTop) || 30,
      plotHeight: Number(svg.dataset.plotHeight) || 212,
      latestValue: null
    };
    svg.setPointerCapture(e.pointerId);
  });

  svg.addEventListener('pointermove', (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId || !currentState) return;
    const activeId = dragState.barId;
    const newVal = pointerYToValue(e.clientY, dragState);
    if (newVal > dragState.scaleMax) {
      dragState.scaleMax = computeNiceMax(newVal);
    }
    dragState.latestValue = newVal;

    const total = currentState.items.reduce((s, i) => s + (i.id === activeId ? newVal : i.value), 0);
    const draggedItem = currentState.items.find((i) => i.id === activeId);
    if (draggedItem) {
      dragReadoutEl.textContent = `${draggedItem.label}: ${newVal}`;
    }

    const previewState = {
      ...currentState,
      total,
      items: currentState.items.map((i) => {
        const val = i.id === activeId ? newVal : i.value;
        return { ...i, value: val, percentage: total > 0 ? (val / total) * 100 : 0 };
      })
    };
    renderBars(previewState);

    clearTimeout(dragSyncTimer);
    dragSyncTimer = setTimeout(() => {
      model.mutate('updateValue', { id: activeId, value: newVal }, 'BarController(/view2)');
    }, 90);
  });

  function endDrag(e) {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const finalId = dragState.barId;
    const finalVal = dragState.latestValue;
    if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    dragState = null;
    clearTimeout(dragSyncTimer);
    if (finalVal !== null) {
      model.mutate('updateValue', { id: finalId, value: finalVal }, 'BarController(/view2)');
    }
  }

  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  svg.addEventListener('click', (e) => {
    const bar = e.target.closest('[data-bar-id]');
    if (bar && currentState) {
      selectedId = bar.dataset.barId;
      feedbackEl.textContent = '';
      renderBars(currentState);
    }
  });

  svg.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const bar = e.target.closest('[data-bar-id]');
    if (bar && currentState) {
      e.preventDefault();
      selectedId = bar.dataset.barId;
      feedbackEl.textContent = '';
      renderBars(currentState);
    }
  });

  selectEl.addEventListener('change', () => {
    selectedId = selectEl.value;
    feedbackEl.textContent = '';
    if (currentState) renderBars(currentState);
  });

  valueInput.addEventListener('change', async () => {
    if (!selectedId) return;
    const res = await model.mutate('updateValue', { id: selectedId, value: valueInput.value }, 'BarController(/view2)');
    if (!res.ok) {
      feedbackEl.textContent = res.error;
      if (currentState) {
        const cur = currentState.items.find((i) => i.id === selectedId);
        if (cur) valueInput.value = cur.value;
      }
    } else {
      feedbackEl.textContent = '';
    }
  });

  stage.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-bar-step]');
    if (btn && selectedId) {
      const res = await model.mutate('stepValue', { id: selectedId, delta: Number(btn.dataset.barStep) }, 'BarController(/view2)');
      feedbackEl.textContent = res.ok ? '' : res.error;
    }
  });

  sortEl.addEventListener('change', () => {
    sortMode = sortEl.value;
    if (currentState) renderBars(currentState);
  });

  gridBtn.addEventListener('click', () => {
    showGrid = !showGrid;
    gridBtn.textContent = `Grid: ${showGrid ? 'On' : 'Off'}`;
    gridBtn.classList.toggle('is-active', showGrid);
    gridBtn.setAttribute('aria-pressed', String(showGrid));
    if (currentState) renderBars(currentState);
  });

  pctBtn.addEventListener('click', () => {
    showPct = !showPct;
    pctBtn.textContent = `Share %: ${showPct ? 'On' : 'Off'}`;
    pctBtn.classList.toggle('is-active', showPct);
    pctBtn.setAttribute('aria-pressed', String(showPct));
    if (currentState) renderBars(currentState);
  });

  model.onStatus(updateBadge);
  model.subscribe((state) => {
    if (dragState) return;
    renderBars(state);
  });
  model.start();
})(window);
