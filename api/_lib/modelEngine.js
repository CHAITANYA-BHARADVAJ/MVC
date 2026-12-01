'use strict';

const DEFAULT_PALETTE = [
  '#3b6e8c', // Muted Slate Blue
  '#457359', // Sage Forest
  '#b5843a', // Warm Ochre
  '#a84a4a', // Dusty Crimson
  '#6b5b8c', // Muted Plum
  '#b06142', // Soft Terracotta
  '#4b5563', // Charcoal Slate
  '#6b7a47'  // Olive Moss
];

function createDefaultItems() {
  return [
    { id: 'item-x', label: 'x', value: 10, color: DEFAULT_PALETTE[0] },
    { id: 'item-y', label: 'y', value: 20, color: DEFAULT_PALETTE[1] },
    { id: 'item-z', label: 'z', value: 20, color: DEFAULT_PALETTE[2] }
  ];
}

function createInitialState(sheetId = 'default') {
  return decorateState({
    sheet: sanitizeSheetId(sheetId),
    version: 1,
    items: createDefaultItems(),
    events: [
      {
        version: 1,
        type: 'INIT',
        source: 'ModelSheet',
        detail: 'Initialized default sheet (x=10, y=20, z=20)',
        timestamp: new Date().toISOString()
      }
    ],
    updatedAt: new Date().toISOString()
  });
}

function sanitizeSheetId(raw) {
  const cleaned = String(raw || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned || 'default';
}

function roundTwo(n) {
  return Math.round(n * 100) / 100;
}

function parseNonNegativeNumber(raw) {
  if (raw === '' || raw === null || raw === undefined || typeof raw === 'boolean') {
    return null;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return roundTwo(num);
}

function parseFiniteDelta(raw) {
  if (raw === '' || raw === null || raw === undefined || typeof raw === 'boolean') {
    return null;
  }
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function decorateState(state) {
  const items = Array.isArray(state.items) ? state.items : createDefaultItems();
  const total = roundTwo(items.reduce((sum, item) => sum + Number(item.value || 0), 0));
  const enrichedItems = items.map((item) => {
    const value = roundTwo(Math.max(0, Number(item.value || 0)));
    return {
      id: String(item.id),
      label: String(item.label),
      value,
      color: String(item.color || DEFAULT_PALETTE[0]),
      percentage: total > 0 ? (value / total) * 100 : 0
    };
  });

  return {
    sheet: sanitizeSheetId(state.sheet),
    version: Number(state.version || 1),
    items: enrichedItems,
    total,
    events: Array.isArray(state.events) ? state.events.slice(0, 12) : [],
    updatedAt: state.updatedAt || new Date().toISOString()
  };
}

function pushEvent(state, type, source, detail) {
  const nextVersion = Number(state.version || 1) + 1;
  const now = new Date().toISOString();
  const nextEvents = [
    {
      version: nextVersion,
      type,
      source: String(source || 'UnknownController'),
      detail,
      timestamp: now
    },
    ...(Array.isArray(state.events) ? state.events : [])
  ].slice(0, 12);

  return decorateState({
    ...state,
    version: nextVersion,
    events: nextEvents,
    updatedAt: now
  });
}

function applyMutation(rawState, action, payload = {}, source = 'Controller') {
  const state = decorateState(rawState || createInitialState());
  const items = state.items.map((item) => ({
    id: item.id,
    label: item.label,
    value: item.value,
    color: item.color
  }));

  switch (action) {
    case 'updateValue': {
      const target = items.find((i) => i.id === payload.id);
      if (!target) return { ok: false, error: 'Category not found.' };
      const next = parseNonNegativeNumber(payload.value);
      if (next === null) return { ok: false, error: 'Enter a valid number (0 or greater).' };
      if (target.value === next) return { ok: true, unchanged: true, state };
      const prev = target.value;
      target.value = next;
      return {
        ok: true,
        state: pushEvent({ ...state, items }, 'VALUE_UPDATED', source, `${target.label}: ${prev} → ${next}`)
      };
    }

    case 'stepValue': {
      const target = items.find((i) => i.id === payload.id);
      if (!target) return { ok: false, error: 'Category not found.' };
      const delta = parseFiniteDelta(payload.delta);
      if (delta === null) return { ok: false, error: 'Invalid step delta.' };
      const prev = target.value;
      const next = roundTwo(Math.max(0, prev + delta));
      if (prev === next) return { ok: true, unchanged: true, state };
      target.value = next;
      return {
        ok: true,
        state: pushEvent({ ...state, items }, 'VALUE_STEPPED', source, `${target.label}: ${prev} → ${next}`)
      };
    }

    case 'renameItem': {
      const target = items.find((i) => i.id === payload.id);
      if (!target) return { ok: false, error: 'Category not found.' };
      const trimmed = String(payload.label || '').trim();
      if (!trimmed) return { ok: false, error: 'Category name cannot be empty.' };
      const nextLabel = trimmed.slice(0, 24);
      if (target.label === nextLabel) return { ok: true, unchanged: true, state };
      const prev = target.label;
      target.label = nextLabel;
      return {
        ok: true,
        state: pushEvent({ ...state, items }, 'LABEL_UPDATED', source, `Renamed "${prev}" → "${target.label}"`)
      };
    }

    case 'updateColor': {
      const target = items.find((i) => i.id === payload.id);
      if (!target) return { ok: false, error: 'Category not found.' };
      const color = String(payload.color || '').trim();
      if (!/^#[0-9a-fA-F]{6}$/.test(color)) return { ok: false, error: 'Invalid hex color.' };
      if (target.color.toLowerCase() === color.toLowerCase()) return { ok: true, unchanged: true, state };
      target.color = color;
      return {
        ok: true,
        state: pushEvent({ ...state, items }, 'COLOR_UPDATED', source, `${target.label} color → ${color}`)
      };
    }

    case 'addItem': {
      const trimmed = String(payload.label || '').trim();
      const value = parseNonNegativeNumber(payload.value);
      if (!trimmed) return { ok: false, error: 'Enter a category label.' };
      if (value === null) return { ok: false, error: 'Enter a valid non-negative value.' };
      const id = `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const color = DEFAULT_PALETTE[items.length % DEFAULT_PALETTE.length];
      const nextLabel = trimmed.slice(0, 24);
      items.push({ id, label: nextLabel, value, color });
      return {
        ok: true,
        state: pushEvent({ ...state, items }, 'ITEM_ADDED', source, `Added "${nextLabel}" = ${value}`)
      };
    }

    case 'removeItem': {
      if (items.length <= 1) return { ok: false, error: 'Keep at least one row in the Model.' };
      const idx = items.findIndex((i) => i.id === payload.id);
      if (idx === -1) return { ok: false, error: 'Row not found.' };
      const [removed] = items.splice(idx, 1);
      return {
        ok: true,
        state: pushEvent({ ...state, items }, 'ITEM_REMOVED', source, `Deleted "${removed.label}" (${removed.value})`)
      };
    }

    case 'applyPreset': {
      const key = String(payload.preset || 'default').toLowerCase();
      let nextItems;
      if (key === 'default') {
        nextItems = createDefaultItems();
      } else if (key === 'doubled') {
        nextItems = [
          { id: 'item-x', label: 'x', value: 20, color: DEFAULT_PALETTE[0] },
          { id: 'item-y', label: 'y', value: 40, color: DEFAULT_PALETTE[1] },
          { id: 'item-z', label: 'z', value: 40, color: DEFAULT_PALETTE[2] }
        ];
      } else if (key === 'equal') {
        nextItems = [
          { id: 'item-x', label: 'x', value: 25, color: DEFAULT_PALETTE[0] },
          { id: 'item-y', label: 'y', value: 25, color: DEFAULT_PALETTE[1] },
          { id: 'item-z', label: 'z', value: 25, color: DEFAULT_PALETTE[2] }
        ];
      } else {
        return { ok: false, error: `Unknown preset "${key}".` };
      }
      return {
        ok: true,
        state: pushEvent({ ...state, items: nextItems }, 'MODEL_RESET', source, `Loaded "${key}" preset`)
      };
    }

    case 'replaceSheet': {
      const incoming = Array.isArray(payload.items) ? payload.items : [];
      if (!incoming.length) return { ok: false, error: 'At least one valid row is required.' };
      const sanitized = [];
      for (let i = 0; i < incoming.length; i++) {
        const row = incoming[i] || {};
        const label = String(row.label || '').trim();
        const val = parseNonNegativeNumber(row.value);
        if (!label || val === null) {
          return { ok: false, error: `Invalid row ${i + 1}: label and non-negative value required.` };
        }
        sanitized.push({
          id: row.id ? String(row.id) : `item-${Date.now()}-${i}`,
          label: label.slice(0, 24),
          value: val,
          color: /^#[0-9a-fA-F]{6}$/.test(String(row.color || ''))
            ? row.color
            : DEFAULT_PALETTE[i % DEFAULT_PALETTE.length]
        });
      }
      return {
        ok: true,
        state: pushEvent({ ...state, items: sanitized }, 'SHEET_IMPORTED', source, `Imported ${sanitized.length} row(s)`)
      };
    }

    default:
      return { ok: false, error: `Unsupported action "${action}".` };
  }
}

module.exports = {
  DEFAULT_PALETTE,
  sanitizeSheetId,
  createInitialState,
  decorateState,
  applyMutation
};
