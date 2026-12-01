'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  sanitizeSheetId,
  createInitialState,
  decorateState,
  applyMutation
} = require('./_lib/modelEngine');

const LOCAL_FILE = path.join(os.tmpdir(), 'mvc-vercel-sheets.json');
const memorySheets = new Map();

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  if (url && token) {
    return { url: url.replace(/\/+$/, ''), token };
  }
  return null;
}

async function redisCommand(cfg, commandArray) {
  const resp = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commandArray)
  });
  if (!resp.ok) {
    throw new Error(`Redis REST HTTP ${resp.status}`);
  }
  const data = await resp.json();
  if (data.error) {
    throw new Error(data.error);
  }
  return data.result;
}

function readLocalDisk() {
  try {
    if (fs.existsSync(LOCAL_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Ignore corrupt temp cache
  }
  return {};
}

function writeLocalDisk(allSheets) {
  try {
    fs.writeFileSync(LOCAL_FILE, JSON.stringify(allSheets), 'utf8');
  } catch {
    // Ignore read-only environments
  }
}

async function loadState(sheetId) {
  const sheet = sanitizeSheetId(sheetId);
  const redis = getRedisConfig();
  if (redis) {
    const key = `mvc:sheet:${sheet}`;
    const raw = await redisCommand(redis, ['GET', key]);
    if (raw) {
      return { state: decorateState(JSON.parse(raw)), storageMode: 'upstash-redis' };
    }
    const initial = createInitialState(sheet);
    await redisCommand(redis, ['SET', key, JSON.stringify(initial)]);
    return { state: initial, storageMode: 'upstash-redis' };
  }

  if (memorySheets.has(sheet)) {
    return { state: decorateState(memorySheets.get(sheet)), storageMode: 'local-memory' };
  }
  const disk = readLocalDisk();
  if (disk[sheet]) {
    memorySheets.set(sheet, disk[sheet]);
    return { state: decorateState(disk[sheet]), storageMode: 'local-memory' };
  }
  const initial = createInitialState(sheet);
  memorySheets.set(sheet, initial);
  disk[sheet] = initial;
  writeLocalDisk(disk);
  return { state: initial, storageMode: 'local-memory' };
}

async function saveState(sheetId, state) {
  const sheet = sanitizeSheetId(sheetId);
  const redis = getRedisConfig();
  if (redis) {
    const key = `mvc:sheet:${sheet}`;
    await redisCommand(redis, ['SET', key, JSON.stringify(state)]);
    return 'upstash-redis';
  }
  memorySheets.set(sheet, state);
  const disk = readLocalDisk();
  disk[sheet] = state;
  writeLocalDisk(disk);
  return 'local-memory';
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) return JSON.parse(req.body);
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try {
        resolve(raw.trim() ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Invalid JSON payload.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

module.exports = async function handler(req, res) {
  const reqUrl = new URL(req.url || '/api/model', 'http://localhost');
  const sheet = sanitizeSheetId(reqUrl.searchParams.get('sheet'));

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    if (req.method === 'GET') {
      const since = Number(reqUrl.searchParams.get('since') || '0');
      const { state, storageMode } = await loadState(sheet);
      if (since > 0 && state.version === since) {
        return sendJson(res, 200, {
          changed: false,
          version: state.version,
          storageMode
        });
      }
      return sendJson(res, 200, {
        changed: true,
        state,
        storageMode
      });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const targetSheet = sanitizeSheetId(body.sheet || sheet);
      const { state: current, storageMode: currentMode } = await loadState(targetSheet);
      const result = applyMutation(current, body.action, body.payload || {}, body.source || 'RemoteController');
      if (!result.ok) {
        return sendJson(res, 400, { ok: false, error: result.error });
      }
      if (result.unchanged) {
        return sendJson(res, 200, {
          ok: true,
          unchanged: true,
          state: result.state,
          storageMode: currentMode
        });
      }
      const storageMode = await saveState(targetSheet, result.state);
      return sendJson(res, 200, {
        ok: true,
        state: result.state,
        storageMode
      });
    }

    return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  } catch (err) {
    return sendJson(res, err.statusCode || 500, { ok: false, error: err.message || 'Server error' });
  }
};
