/**
 * /view1 — Minimalist Pie Chart View + Pie Controller (No logs)
 */
(function (global) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const { DEFAULT_PALETTE, RemoteModel, renderTopBar, getContrastInk, formatNumber, escapeHtml } = global.MVCCloud;

  const model = new RemoteModel();
  const updateBadge = renderTopBar(document.getElementById('top-bar'), 'view1', model.sheet);

  const stage = document.getElementById('view1-stage');
  const svg = document.getElementById('pie-svg');
  const legendEl = document.getElementById('pie-legend');
  const labelInput = document.getElementById('pie-slice-label');
  const valueInput = document.getElementById('pie-slice-value');
  const sliderInput = document.getElementById('pie-slice-slider');
  const sliderValEl = document.getElementById('pie-slider-val');
  const readoutEl = document.getElementById('pie-share-readout');
  const swatchesEl = document.getElementById('pie-swatches');
  const feedbackEl = document.getElementById('pie-feedback');

  let selectedId = null;
  let labelMode = 'percent';
  let chartShape = 'pie';
  let currentState = null;
  let slidingActive = false;
  let sliderMaxLock = 100;
  let sliderTimer = null;

  swatchesEl.innerHTML = DEFAULT_PALETTE
    .map((c) => `<button type="button" class="swatch-btn" data-color="${c}" style="background:${c}" title="${c}" aria-label="Color ${c}"></button>`)
    .join('');

  function createSvg(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
    return el;
  }

  function renderPie(state) {
    currentState = state;
    if (!state.items.some((i) => i.id === selectedId)) {
      selectedId = state.items[0] ? state.items[0].id : null;
    }

    svg.innerHTML = '';
    const cx = 170;
    const cy = 140;
    const outerR = 114;
    const innerR = chartShape === 'donut' ? 58 : 0;

    if (state.total <= 0) {
      svg.appendChild(createSvg('circle', {
        cx, cy, r: outerR, fill: 'var(--bg-canvas)', stroke: 'var(--border-hairline)', 'stroke-width': '2', 'stroke-dasharray': '5 4'
      }));
      const txt = createSvg('text', { x: cx, y: cy + 5, 'text-anchor': 'middle', fill: 'var(--ink-muted)', 'font-weight': '600', 'font-size': '13' });
      txt.textContent = 'Total is 0';
      svg.appendChild(txt);
    } else {
      const nonZero = state.items.filter((i) => i.value > 0);
      let startAngle = -Math.PI / 2;

      state.items.forEach((item) => {
        if (item.value <= 0) return;
        const fraction = item.value / state.total;
        const angle = fraction * Math.PI * 2;
        const midAngle = startAngle + angle / 2;
        const isSel = item.id === selectedId;
        const offset = isSel ? 7 : 0;
        const dx = Math.cos(midAngle) * offset;
        const dy = Math.sin(midAngle) * offset;

        const g = createSvg('g', {
          transform: `translate(${dx.toFixed(2)}, ${dy.toFixed(2)})`,
          'data-slice-id': item.id,
          class: `pie-slice ${isSel ? 'is-selected' : ''}`,
          tabindex: '0',
          role: 'button',
          'aria-pressed': isSel ? 'true' : 'false',
          'aria-label': `${item.label}: ${formatNumber(item.value)} (${item.percentage.toFixed(1)}%)`
        });

        if (nonZero.length === 1) {
          if (innerR > 0) {
            const ringR = (outerR + innerR) / 2;
            g.appendChild(createSvg('circle', {
              cx, cy, r: ringR, fill: 'none', stroke: item.color, 'stroke-width': outerR - innerR
            }));
          } else {
            g.appendChild(createSvg('circle', {
              cx, cy, r: outerR, fill: item.color, stroke: 'var(--bg-surface)', 'stroke-width': isSel ? '3' : '2'
            }));
          }
        } else {
          const endAngle = startAngle + angle;
          const largeArc = angle > Math.PI ? 1 : 0;
          const ox1 = cx + outerR * Math.cos(startAngle);
          const oy1 = cy + outerR * Math.sin(startAngle);
          const ox2 = cx + outerR * Math.cos(endAngle);
          const oy2 = cy + outerR * Math.sin(endAngle);

          let d;
          if (innerR > 0) {
            const ix2 = cx + innerR * Math.cos(endAngle);
            const iy2 = cy + innerR * Math.sin(endAngle);
            const ix1 = cx + innerR * Math.cos(startAngle);
            const iy1 = cy + innerR * Math.sin(startAngle);
            d = [
              `M ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
              `A ${outerR} ${outerR} 0 ${largeArc} 1 ${ox2.toFixed(2)} ${oy2.toFixed(2)}`,
              `L ${ix2.toFixed(2)} ${iy2.toFixed(2)}`,
              `A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
              'Z'
            ].join(' ');
          } else {
            d = `M ${cx} ${cy} L ${ox1.toFixed(2)} ${oy1.toFixed(2)} A ${outerR} ${outerR} 0 ${largeArc} 1 ${ox2.toFixed(2)} ${oy2.toFixed(2)} Z`;
          }

          g.appendChild(createSvg('path', {
            d, fill: item.color, stroke: 'var(--bg-surface)', 'stroke-width': isSel ? '3' : '2'
          }));
        }

        if (fraction >= 0.075) {
          const labelR = innerR > 0
            ? (outerR + innerR) / 2
            : (nonZero.length === 1 ? 0 : outerR * 0.62);
          const lx = cx + labelR * Math.cos(midAngle);
          const ly = cy + labelR * Math.sin(midAngle);
          const ink = getContrastInk(item.color);
          const shortName = item.label.length > 9 ? item.label.slice(0, 8) + '…' : item.label;

          const nameTxt = createSvg('text', {
            x: lx.toFixed(2), y: (ly - 4).toFixed(2), 'text-anchor': 'middle',
            class: 'pie-slice-name', fill: ink
          });
          nameTxt.textContent = shortName;

          const metricTxt = createSvg('text', {
            x: lx.toFixed(2), y: (ly + 12).toFixed(2), 'text-anchor': 'middle',
            class: 'pie-slice-metric', fill: ink
          });
          if (labelMode === 'value') {
            metricTxt.textContent = formatNumber(item.value);
          } else if (labelMode === 'both') {
            metricTxt.textContent = `${formatNumber(item.value)} · ${item.percentage.toFixed(0)}%`;
          } else {
            metricTxt.textContent = `${item.percentage.toFixed(1)}%`;
          }

          g.append(nameTxt, metricTxt);
        }

        svg.appendChild(g);
        startAngle += angle;
      });

      if (chartShape === 'donut') {
        const totalLabel = createSvg('text', {
          x: cx, y: cy - 5, 'text-anchor': 'middle', fill: 'var(--ink-muted)', 'font-size': '10', 'font-weight': '600', 'letter-spacing': '0.08em'
        });
        totalLabel.textContent = 'TOTAL';
        const totalVal = createSvg('text', {
          x: cx, y: cy + 16, 'text-anchor': 'middle', fill: 'var(--ink-primary)', 'font-size': '20', 'font-weight': '700'
        });
        totalVal.textContent = formatNumber(state.total);
        svg.append(totalLabel, totalVal);
      }
    }

    legendEl.innerHTML = state.items
      .map((item) => `
        <button type="button" class="legend-chip ${item.id === selectedId ? 'is-selected' : ''}" data-slice-id="${escapeHtml(item.id)}">
          <span class="color-dot" style="background:${escapeHtml(item.color)}"></span>
          <span>${escapeHtml(item.label)}</span>
          <span class="legend-pct mono-num">${item.percentage.toFixed(1)}%</span>
        </button>
      `)
      .join('');

    const sel = state.items.find((i) => i.id === selectedId);
    if (sel) {
      if (document.activeElement !== labelInput) labelInput.value = sel.label;
      if (document.activeElement !== valueInput) valueInput.value = sel.value;
      if (!slidingActive) {
        sliderMaxLock = Math.max(100, Math.ceil(sel.value * 1.5));
        sliderInput.max = String(sliderMaxLock);
        sliderInput.value = String(sel.value);
      }
      sliderValEl.textContent = formatNumber(sel.value);
      readoutEl.textContent = `${sel.label} · ${sel.percentage.toFixed(1)}%`;
      swatchesEl.querySelectorAll('[data-color]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.color.toLowerCase() === sel.color.toLowerCase());
      });
    }
  }

  function selectSlice(id) {
    selectedId = id;
    feedbackEl.textContent = '';
    if (currentState) renderPie(currentState);
  }

  stage.addEventListener('click', async (e) => {
    const sliceBtn = e.target.closest('[data-slice-id]');
    if (sliceBtn) {
      selectSlice(sliceBtn.dataset.sliceId);
      return;
    }

    const shapeBtn = e.target.closest('[data-chart-shape]');
    if (shapeBtn) {
      chartShape = shapeBtn.dataset.chartShape;
      stage.querySelectorAll('[data-chart-shape]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.chartShape === chartShape);
      });
      if (currentState) renderPie(currentState);
      return;
    }

    const modeBtn = e.target.closest('[data-label-mode]');
    if (modeBtn) {
      labelMode = modeBtn.dataset.labelMode;
      stage.querySelectorAll('[data-label-mode]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.labelMode === labelMode);
      });
      if (currentState) renderPie(currentState);
      return;
    }

    const stepBtn = e.target.closest('[data-step]');
    if (stepBtn && selectedId) {
      const res = await model.mutate('stepValue', { id: selectedId, delta: Number(stepBtn.dataset.step) }, 'PieController(/view1)');
      feedbackEl.textContent = res.ok ? '' : res.error;
      return;
    }

    const colorBtn = e.target.closest('[data-color]');
    if (colorBtn && selectedId) {
      const res = await model.mutate('updateColor', { id: selectedId, color: colorBtn.dataset.color }, 'PieController(/view1)');
      feedbackEl.textContent = res.ok ? '' : res.error;
    }
  });

  svg.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const sliceEl = e.target.closest('[data-slice-id]');
    if (!sliceEl) return;
    e.preventDefault();
    selectSlice(sliceEl.dataset.sliceId);
  });

  labelInput.addEventListener('change', async () => {
    if (!selectedId) return;
    const res = await model.mutate('renameItem', { id: selectedId, label: labelInput.value }, 'PieController(/view1)');
    if (!res.ok) {
      feedbackEl.textContent = res.error;
      if (currentState) {
        const cur = currentState.items.find((i) => i.id === selectedId);
        if (cur) labelInput.value = cur.label;
      }
    } else {
      feedbackEl.textContent = '';
    }
  });

  valueInput.addEventListener('change', async () => {
    if (!selectedId) return;
    const res = await model.mutate('updateValue', { id: selectedId, value: valueInput.value }, 'PieController(/view1)');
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

  sliderInput.addEventListener('pointerdown', () => {
    slidingActive = true;
  });

  const endSlide = async () => {
    if (!slidingActive) return;
    slidingActive = false;
    clearTimeout(sliderTimer);
    if (selectedId) {
      await model.mutate('updateValue', { id: selectedId, value: sliderInput.value }, 'PieController(/view1)');
    }
  };
  sliderInput.addEventListener('pointerup', endSlide);
  sliderInput.addEventListener('pointercancel', endSlide);
  sliderInput.addEventListener('change', endSlide);

  sliderInput.addEventListener('input', () => {
    if (!selectedId || !currentState) return;
    const val = Number(sliderInput.value);
    const id = selectedId;
    sliderValEl.textContent = formatNumber(val);
    valueInput.value = val;

    const total = currentState.items.reduce((s, i) => s + (i.id === id ? val : i.value), 0);
    const previewState = {
      ...currentState,
      total,
      items: currentState.items.map((i) => {
        const v = i.id === id ? val : i.value;
        return { ...i, value: v, percentage: total > 0 ? (v / total) * 100 : 0 };
      })
    };
    renderPie(previewState);

    clearTimeout(sliderTimer);
    sliderTimer = setTimeout(() => {
      model.mutate('updateValue', { id, value: val }, 'PieController(/view1)');
    }, 90);
  });

  model.onStatus(updateBadge);
  model.subscribe((state) => {
    if (slidingActive) return;
    renderPie(state);
  });
  model.start();
})(window);
