/**
 * RemoteModel (Client-Side Observer Proxy for /model, /view1, /view2)
 * Syncs Model state across devices via /api/model and across same-browser tabs via BroadcastChannel.
 */
(function (global) {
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

  class RemoteModel {
    constructor(options = {}) {
      const params = new URLSearchParams(global.location.search);
      this.sheet = (options.sheet || params.get('sheet') || 'default')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '') || 'default';
      this.pollIntervalMs = options.pollIntervalMs || 700;

      this._observers = new Set();
      this._statusListeners = new Set();
      this._state = null;
      this._storageMode = 'connecting';
      this._pollTimer = null;
      this._inFlight = false;
      this._onVisibility = () => {
        if (!document.hidden) this.fetchLatest();
      };

      this._channel = typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(`mvc-sheet:${this.sheet}`)
        : null;

      if (this._channel) {
        this._channel.onmessage = (ev) => {
          const msg = ev.data;
          if (!msg || !msg.state) return;
          this._applyIncoming(msg.state, msg.storageMode || this._storageMode);
        };
      }
    }

    subscribe(observer) {
      this._observers.add(observer);
      if (this._state) {
        this._invokeObserver(observer, this._state);
      }
      return () => this._observers.delete(observer);
    }

    onStatus(listener) {
      this._statusListeners.add(listener);
      return () => this._statusListeners.delete(listener);
    }

    getState() {
      return this._state;
    }

    getStorageMode() {
      return this._storageMode;
    }

    start() {
      this.fetchLatest();
      if (!this._pollTimer) {
        this._pollTimer = setInterval(() => this.fetchLatest(), this.pollIntervalMs);
      }
      document.addEventListener('visibilitychange', this._onVisibility);
    }

    stop() {
      if (this._pollTimer) {
        clearInterval(this._pollTimer);
        this._pollTimer = null;
      }
      document.removeEventListener('visibilitychange', this._onVisibility);
      if (this._channel) {
        this._channel.close();
      }
    }

    async fetchLatest() {
      if (this._inFlight) return;
      this._inFlight = true;
      try {
        const since = this._state ? this._state.version : 0;
        const resp = await fetch(`/api/model?sheet=${encodeURIComponent(this.sheet)}&since=${since}`, {
          cache: 'no-store'
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        if (data.storageMode && data.storageMode !== this._storageMode) {
          this._storageMode = data.storageMode;
          this._emitStatus({ online: true, storageMode: this._storageMode });
        }
        if (data.changed && data.state) {
          this._applyIncoming(data.state, data.storageMode);
        }
      } catch (err) {
        this._emitStatus({ online: false, storageMode: this._storageMode, error: err.message });
      } finally {
        this._inFlight = false;
      }
    }

    async mutate(action, payload, source) {
      try {
        const resp = await fetch(`/api/model?sheet=${encodeURIComponent(this.sheet)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sheet: this.sheet,
            action,
            payload,
            source
          })
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          return { ok: false, error: data.error || `HTTP ${resp.status}` };
        }
        if (data.state) {
          this._applyIncoming(data.state, data.storageMode || this._storageMode);
          if (this._channel && !data.unchanged) {
            this._channel.postMessage({ state: data.state, storageMode: data.storageMode || this._storageMode });
          }
        }
        return { ok: true, unchanged: Boolean(data.unchanged), state: data.state };
      } catch (err) {
        return { ok: false, error: err.message || 'Network error' };
      }
    }

    _applyIncoming(nextState, storageMode) {
      if (!nextState) return;
      if (this._state && nextState.version < this._state.version) {
        return;
      }
      const prevVersion = this._state ? this._state.version : 0;
      this._state = nextState;
      if (storageMode) {
        this._storageMode = storageMode;
      }
      this._emitStatus({ online: true, storageMode: this._storageMode });
      if (nextState.version !== prevVersion || prevVersion === 0) {
        this._observers.forEach((observer) => this._invokeObserver(observer, nextState));
      }
    }

    _invokeObserver(observer, state) {
      if (typeof observer === 'function') {
        observer(state);
      } else if (observer && typeof observer.update === 'function') {
        observer.update(state);
      }
    }

    _emitStatus(status) {
      this._statusListeners.forEach((fn) => fn(status));
    }
  }

  /**
   * Computes optimal ink (#ffffff or #111111) for slice label contrast.
   */
  function getContrastInk(hexColor) {
    const clean = String(hexColor || '').replace('#', '');
    if (clean.length !== 6) return '#ffffff';
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const toLinear = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    return lum > 0.36 ? '#111111' : '#ffffff';
  }

  const THEME_STORAGE_KEY = 'mvc-theme';

  function getPreferredTheme() {
    try {
      const saved = global.localStorage && global.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (_) {
      // Ignore storage access errors
    }
    if (global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    if (isDark) {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    return isDark;
  }

  const SUN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
  const MOON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

  /**
   * Minimalist frosted-glass navigation bar with strictly 3 routes: Model, View 1, View 2.
   */
  function renderTopBar(container, activeRoute, sheet) {
    const suffix = sheet && sheet !== 'default' ? `?sheet=${encodeURIComponent(sheet)}` : '';
    applyTheme(getPreferredTheme());

    container.innerHTML = `
      <header class="top-nav-shell">
        <nav class="top-nav" aria-label="MVC Views">
          <div class="nav-brand">
            <svg class="brand-svg" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="7" y="2.5" width="10" height="6" rx="1.5" stroke="currentColor" stroke-width="1.75"/>
              <path d="M12 8.5V12.5M12 12.5H6V15.5M12 12.5H18V15.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
              <rect x="2.5" y="15.5" width="7" height="6" rx="1.5" stroke="currentColor" stroke-width="1.75"/>
              <rect x="14.5" y="15.5" width="7" height="6" rx="1.5" stroke="currentColor" stroke-width="1.75"/>
            </svg>
            <span class="brand-title">MVC</span>
            <span class="sheet-chip">${escapeHtml(sheet || 'default')}</span>
          </div>

          <div class="nav-links" role="navigation">
            <a href="/model${suffix}" class="nav-link ${activeRoute === 'model' ? 'is-active' : ''}">Model</a>
            <a href="/view1${suffix}" class="nav-link ${activeRoute === 'view1' ? 'is-active' : ''}">View 1 · Pie</a>
            <a href="/view2${suffix}" class="nav-link ${activeRoute === 'view2' ? 'is-active' : ''}">View 2 · Bar</a>
          </div>

          <div class="nav-actions">
            <button type="button" class="theme-toggle" data-role="theme-toggle" aria-label="Toggle dark mode" aria-pressed="false"></button>
            <div class="sync-badge" data-role="sync-badge">
              <span class="sync-dot" aria-hidden="true"></span>
              <span data-role="sync-text">Syncing</span>
            </div>
          </div>
        </nav>
      </header>
    `;

    const themeBtn = container.querySelector('[data-role="theme-toggle"]');
    function syncThemeButton(theme) {
      const isDark = theme === 'dark';
      themeBtn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      themeBtn.setAttribute('title', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      themeBtn.innerHTML = `${isDark ? SUN_ICON : MOON_ICON}<span>${isDark ? 'Light' : 'Dark'}</span>`;
    }

    syncThemeButton(getPreferredTheme());

    themeBtn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      syncThemeButton(next);
      try {
        if (global.localStorage) global.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch (_) {
        // Ignore storage access errors
      }
    });

    global.addEventListener('storage', (ev) => {
      if (ev.key === THEME_STORAGE_KEY && (ev.newValue === 'dark' || ev.newValue === 'light')) {
        applyTheme(ev.newValue);
        syncThemeButton(ev.newValue);
      }
    });

    const badge = container.querySelector('[data-role="sync-badge"]');
    const badgeText = container.querySelector('[data-role="sync-text"]');
    return function updateBadge(status) {
      if (!status.online) {
        badge.className = 'sync-badge is-offline';
        badgeText.textContent = 'Offline';
        return;
      }
      if (status.storageMode === 'upstash-redis') {
        badge.className = 'sync-badge is-cloud';
        badgeText.textContent = 'Cloud Sync';
      } else {
        badge.className = 'sync-badge is-local';
        badgeText.textContent = 'Local Sync';
      }
    };
  }

  function formatNumber(n) {
    return Number.isInteger(n) ? String(n) : Number(n).toFixed(2).replace(/\.?0+$/, '');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  global.MVCCloud = {
    DEFAULT_PALETTE,
    RemoteModel,
    renderTopBar,
    getContrastInk,
    formatNumber,
    escapeHtml
  };
})(window);
