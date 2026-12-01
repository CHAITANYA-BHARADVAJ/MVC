/**
 * /model — Minimalist Excel-Style Model Sheet (No logs, zero clutter)
 */
(function (global) {
  'use strict';

  const { RemoteModel, renderTopBar, formatNumber, escapeHtml } = global.MVCCloud;
  const model = new RemoteModel();
  const updateBadge = renderTopBar(document.getElementById('top-bar'), 'model', model.sheet);

  const root = document.getElementById('model-sheet-root');
  let lastState = null;
  let activeSelection = { id: null, col: 'B' };

  root.innerHTML = `
    <div class="window-chrome">
      <div class="chrome-dots" aria-hidden="true">
        <span></span><span></span><span></span>
      </div>
      <span class="chrome-title">model.sheet</span>
      <span id="sheet-version-tag" class="status-tag tag-blue">v1</span>
    </div>

    <div class="sheet-body">
      <div class="sheet-header">
        <div>
          <h1 class="editorial-title">Model</h1>
          <p class="muted-copy">Canonical dataset. Edits sync to View 1 and View 2.</p>
        </div>
        <div class="toolbar-group" role="toolbar" aria-label="Sheet presets and CSV">
          <button type="button" class="btn btn-ghost btn-sm" data-preset="default">Reset</button>
          <button type="button" class="btn btn-ghost btn-sm" data-preset="doubled">20/40/40</button>
          <button type="button" class="btn btn-ghost btn-sm" data-preset="equal">Equal</button>
          <span class="toolbar-divider" aria-hidden="true"></span>
          <button type="button" class="btn btn-ghost btn-sm" id="export-csv-btn">Export</button>
          <label class="btn btn-ghost btn-sm file-btn">
            <span>Import</span>
            <input type="file" id="import-csv-input" accept=".csv,text/csv" hidden />
          </label>
        </div>
      </div>

      <div class="formula-bar" aria-label="Formula Bar">
        <div class="cell-ref-box" id="cell-ref">B1</div>
        <div class="fx-badge" aria-hidden="true">fx</div>
        <div class="formula-readout" id="formula-readout">Loading...</div>
      </div>

      <div class="excel-grid-wrap">
        <table class="excel-table" aria-label="Model Spreadsheet">
          <thead>
            <tr>
              <th class="col-num">#</th>
              <th>A · Category</th>
              <th class="col-val">B · Value</th>
              <th class="col-share">C · Share</th>
              <th class="col-color">D · Tint</th>
              <th class="col-del"><span class="sr-only">Delete</span></th>
            </tr>
          </thead>
          <tbody id="sheet-tbody">
            <tr>
              <td class="row-num-cell">1</td>
              <td colspan="5" style="padding:12px;"><div class="skeleton-line"></div></td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td class="row-num-cell">Σ</td>
              <td class="tfoot-label">Total</td>
              <td class="formula-cell tfoot-total" id="total-cell">=SUM(B1:B3) = --</td>
              <td class="formula-cell tfoot-total">100.0%</td>
              <td></td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <form id="add-row-form" class="add-row-strip" novalidate>
        <div class="add-field-group">
          <label for="new-label">Category</label>
          <input type="text" id="new-label" placeholder="w" maxlength="24" autocomplete="off" required />
        </div>
        <div class="add-field-group add-field-num">
          <label for="new-value">Value</label>
          <input type="number" id="new-value" placeholder="15" min="0" step="1" value="15" required />
        </div>
        <button type="submit" class="btn btn-solid btn-add-row">Add row</button>
        <p class="feedback-line" id="sheet-feedback" role="alert" aria-live="polite"></p>
      </form>

      <div class="sheet-hints" aria-hidden="true">
        <span><kbd>Enter</kbd> next row</span>
        <span><kbd>↑</kbd> <kbd>↓</kbd> navigate</span>
      </div>
    </div>
  `;

  const tbody = document.getElementById('sheet-tbody');
  const cellRefEl = document.getElementById('cell-ref');
  const formulaEl = document.getElementById('formula-readout');
  const totalCellEl = document.getElementById('total-cell');
  const versionTagEl = document.getElementById('sheet-version-tag');
  const feedbackEl = document.getElementById('sheet-feedback');

  function setFeedback(msg) {
    feedbackEl.textContent = msg || '';
  }

  function setFormulaDisplay(ref, text) {
    cellRefEl.textContent = ref;
    formulaEl.textContent = text;
  }

  function refreshActiveFormula(state) {
    if (!state.items.length) return;
    let idx = state.items.findIndex((i) => i.id === activeSelection.id);
    if (idx === -1) idx = 0;
    const item = state.items[idx];
    const rowNum = idx + 1;
    const col = activeSelection.col || 'B';
    if (col === 'A') {
      setFormulaDisplay(`A${rowNum}`, item.label);
    } else if (col === 'C') {
      setFormulaDisplay(`C${rowNum}`, `=B${rowNum}/SUM($B$1:$B$${state.items.length}) -> ${item.percentage.toFixed(1)}%`);
    } else {
      setFormulaDisplay(`B${rowNum}`, formatNumber(item.value));
    }
  }

  function renderSheet(state) {
    lastState = state;
    versionTagEl.textContent = `v${state.version}`;
    totalCellEl.textContent = `=SUM(B1:B${state.items.length}) = ${formatNumber(state.total)}`;

    const activeEl = document.activeElement;
    const activeTr = activeEl && tbody.contains(activeEl) ? activeEl.closest('tr[data-id]') : null;
    const activeId = activeTr ? activeTr.dataset.id : null;
    const activeField = activeEl && activeEl.dataset ? activeEl.dataset.field : null;

    const existingRows = Array.from(tbody.querySelectorAll('tr[data-id]'));
    const sameOrder =
      existingRows.length === state.items.length &&
      existingRows.every((tr, i) => tr.dataset.id === state.items[i].id);

    if (sameOrder) {
      state.items.forEach((item, idx) => {
        const tr = existingRows[idx];
        const labelInput = tr.querySelector('[data-field="label"]');
        const valInput = tr.querySelector('[data-field="value"]');
        const pctSpan = tr.querySelector('[data-role="pct-val"]');
        const pctBar = tr.querySelector('[data-role="pct-bar"]');
        const colorInput = tr.querySelector('[data-field="color"]');
        const delBtn = tr.querySelector('[data-remove-id]');

        if (!(activeId === item.id && activeField === 'label')) labelInput.value = item.label;
        if (!(activeId === item.id && activeField === 'value')) valInput.value = item.value;
        if (activeId !== item.id || activeField !== 'color') colorInput.value = item.color;
        pctSpan.textContent = `${item.percentage.toFixed(1)}%`;
        pctBar.style.width = `${item.percentage.toFixed(1)}%`;
        pctBar.style.backgroundColor = item.color;
        delBtn.disabled = state.items.length <= 1;
      });
      if (!activeTr) refreshActiveFormula(state);
      return;
    }

    tbody.innerHTML = '';
    state.items.forEach((item, idx) => {
      const rowNum = idx + 1;
      const tr = document.createElement('tr');
      tr.dataset.id = item.id;
      tr.dataset.row = String(rowNum);
      tr.innerHTML = `
        <td class="row-num-cell">${rowNum}</td>
        <td>
          <input type="text" class="sheet-input" data-field="label" data-col="A"
            value="${escapeHtml(item.label)}" maxlength="24" aria-label="Cell A${rowNum}" />
        </td>
        <td>
          <input type="number" class="sheet-input sheet-input-num" data-field="value" data-col="B"
            value="${item.value}" min="0" step="1" aria-label="Cell B${rowNum}" />
        </td>
        <td class="formula-cell" data-col="C">
          <div class="share-cell-inner">
            <div class="share-mini-track" aria-hidden="true">
              <div class="share-mini-fill" data-role="pct-bar" style="width:${item.percentage.toFixed(1)}%; background:${escapeHtml(item.color)}"></div>
            </div>
            <span data-role="pct-val">${item.percentage.toFixed(1)}%</span>
          </div>
        </td>
        <td class="color-cell">
          <input type="color" class="color-picker-input" data-field="color" value="${escapeHtml(item.color)}" aria-label="Color for ${escapeHtml(item.label)}" />
        </td>
        <td class="del-cell">
          <button type="button" class="btn-icon" data-remove-id="${escapeHtml(item.id)}"
            title="Remove ${escapeHtml(item.label)}" aria-label="Remove ${escapeHtml(item.label)}" ${state.items.length <= 1 ? 'disabled' : ''}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
            </svg>
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
    refreshActiveFormula(state);
  }

  tbody.addEventListener('focusin', (e) => {
    const input = e.target;
    const tr = input.closest('tr[data-id]');
    if (!tr || !input.dataset.col) return;
    tbody.querySelectorAll('tr.is-active-row').forEach((r) => r.classList.remove('is-active-row'));
    tr.classList.add('is-active-row');
    activeSelection = { id: tr.dataset.id, col: input.dataset.col };
    setFormulaDisplay(`${input.dataset.col}${tr.dataset.row}`, input.value);
  });

  tbody.addEventListener('keydown', (e) => {
    const input = e.target;
    const tr = input.closest('tr[data-id]');
    if (!tr || !input.dataset.field) return;

    if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (input.type === 'number' && e.key !== 'Enter') return;
      e.preventDefault();
      const rows = Array.from(tbody.querySelectorAll('tr[data-id]'));
      const curIdx = rows.indexOf(tr);
      const nextIdx = e.key === 'ArrowUp' ? Math.max(0, curIdx - 1) : Math.min(rows.length - 1, curIdx + 1);
      const targetInput = rows[nextIdx].querySelector(`[data-field="${input.dataset.field}"]`);
      if (targetInput) {
        input.dispatchEvent(new Event('change', { bubbles: true }));
        targetInput.focus();
        targetInput.select();
      }
    }
  });

  let valueTimer = null;
  tbody.addEventListener('input', (e) => {
    const input = e.target;
    const tr = input.closest('tr[data-id]');
    if (!tr) return;
    const id = tr.dataset.id;
    setFeedback('');
    if (input.dataset.col) {
      setFormulaDisplay(`${input.dataset.col}${tr.dataset.row}`, input.value);
    }

    if (input.dataset.field === 'value') {
      clearTimeout(valueTimer);
      valueTimer = setTimeout(async () => {
        if (input.value === '') return;
        const num = Number(input.value);
        if (!Number.isFinite(num) || num < 0) return;
        await model.mutate('updateValue', { id, value: input.value }, 'ModelSheet(/model)');
      }, 180);
    }
  });

  tbody.addEventListener('change', async (e) => {
    const input = e.target;
    const tr = input.closest('tr[data-id]');
    if (!tr) return;
    const id = tr.dataset.id;

    if (input.dataset.field === 'value') {
      clearTimeout(valueTimer);
      const res = await model.mutate('updateValue', { id, value: input.value }, 'ModelSheet(/model)');
      if (!res.ok) {
        setFeedback(res.error);
        if (lastState) {
          const cur = lastState.items.find((i) => i.id === id);
          if (cur) input.value = cur.value;
        }
      } else {
        setFeedback('');
      }
    } else if (input.dataset.field === 'label') {
      const res = await model.mutate('renameItem', { id, label: input.value }, 'ModelSheet(/model)');
      if (!res.ok) {
        setFeedback(res.error);
        if (lastState) {
          const cur = lastState.items.find((i) => i.id === id);
          if (cur) input.value = cur.label;
        }
      } else {
        setFeedback('');
      }
    } else if (input.dataset.field === 'color') {
      const res = await model.mutate('updateColor', { id, color: input.value }, 'ModelSheet(/model)');
      setFeedback(res.ok ? '' : res.error);
    }
  });

  root.addEventListener('click', async (e) => {
    const presetBtn = e.target.closest('[data-preset]');
    if (presetBtn) {
      const res = await model.mutate('applyPreset', { preset: presetBtn.dataset.preset }, 'ModelSheet(/model)');
      setFeedback(res.ok ? '' : res.error);
      return;
    }
    const delBtn = e.target.closest('[data-remove-id]');
    if (delBtn) {
      const res = await model.mutate('removeItem', { id: delBtn.dataset.removeId }, 'ModelSheet(/model)');
      setFeedback(res.ok ? '' : res.error);
    }
  });

  document.getElementById('add-row-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const labelEl = document.getElementById('new-label');
    const valEl = document.getElementById('new-value');
    const res = await model.mutate('addItem', { label: labelEl.value, value: valEl.value }, 'ModelSheet(/model)');
    if (res.ok) {
      setFeedback('');
      labelEl.value = '';
      valEl.value = '15';
      labelEl.focus();
    } else {
      setFeedback(res.error);
    }
  });

  function parseCsvLine(line) {
    const out = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  }

  document.getElementById('export-csv-btn').addEventListener('click', () => {
    if (!lastState) return;
    const lines = ['Category,Value,Color'];
    lastState.items.forEach((item) => {
      lines.push(`"${item.label.replace(/"/g, '""')}",${item.value},${item.color}`);
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mvc-model-${model.sheet}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById('import-csv-input').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const text = await file.text();
    const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

    const parsed = [];
    rows.forEach((line, idx) => {
      const cols = parseCsvLine(line);
      if (idx === 0 && cols[0] && cols[0].toLowerCase() === 'category') return;
      if (cols.length >= 2 && cols[0] && cols[1] !== '' && Number.isFinite(Number(cols[1]))) {
        parsed.push({ label: cols[0], value: Number(cols[1]), color: cols[2] || '' });
      }
    });

    if (!parsed.length) {
      setFeedback('CSV must contain valid Category,Value rows.');
    } else {
      const res = await model.mutate('replaceSheet', { items: parsed }, 'ModelSheet(CSV Import)');
      setFeedback(res.ok ? '' : res.error);
    }
    e.target.value = '';
  });

  model.onStatus(updateBadge);
  model.subscribe(renderSheet);
  model.start();
})(window);
