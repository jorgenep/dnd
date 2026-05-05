'use strict';

// Background theme variable maps
const BG_THEMES = {
  default:  {
    '--bg-darkest': '#0d0d0d', '--bg-dark': '#1a1a2e', '--bg-mid': '#16213e',
    '--bg-panel': '#1e1e2e', '--bg-card': '#252535',
    '--border': '#333355', '--border-light': '#444466'
  },
  midnight: {
    '--bg-darkest': '#000000', '--bg-dark': '#0a0a0a', '--bg-mid': '#111111',
    '--bg-panel': '#161616', '--bg-card': '#1e1e1e',
    '--border': '#2a2a2a', '--border-light': '#383838'
  },
  slate: {
    '--bg-darkest': '#0a0a0f', '--bg-dark': '#1a1a22', '--bg-mid': '#1f1f2a',
    '--bg-panel': '#242432', '--bg-card': '#2a2a3a',
    '--border': '#35354a', '--border-light': '#454560'
  },
  forest: {
    '--bg-darkest': '#030f03', '--bg-dark': '#0a1f0a', '--bg-mid': '#0f2a0f',
    '--bg-panel': '#122012', '--bg-card': '#162616',
    '--border': '#1e3a1e', '--border-light': '#2a4e2a'
  }
};

class Settings {
  constructor() {
    this._data = { displayName: '', ui: { accentColor: '#c9a84c', bgStyle: 'default', fontSize: 14 } };
    this._bound = false;
    // Bind after DOM is ready
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => this._bindAll());
    } else {
      this._bindAll();
    }
  }

  // ── Public API ─────────────────────────────────────────────────────────

  async load() {
    try {
      const res = await fetch('/api/settings');
      if (res.ok) {
        this._data = await res.json();
        this.applyUI(this._data.ui);
      }
    } catch { /* use defaults silently */ }
  }

  applyUI(ui) {
    if (!ui) return;
    const root = document.documentElement;

    // Background theme
    const theme = BG_THEMES[ui.bgStyle] || BG_THEMES.default;
    for (const [k, v] of Object.entries(theme)) {
      root.style.setProperty(k, v);
    }

    // Accent color
    if (ui.accentColor && /^#[0-9a-fA-F]{6}$/.test(ui.accentColor)) {
      root.style.setProperty('--accent', ui.accentColor);
      root.style.setProperty('--accent-dim', Settings._dimColor(ui.accentColor));
    }

    // Font size
    const sz = parseInt(ui.fontSize, 10);
    if (sz >= 12 && sz <= 20) {
      document.documentElement.style.fontSize = sz + 'px';
    }
  }

  getDisplayName() {
    return this._data.displayName || '';
  }

  open() {
    this._populate();
    document.getElementById('modal-settings').classList.add('active');
  }

  close() {
    document.getElementById('modal-settings').classList.remove('active');
  }

  // ── Private ────────────────────────────────────────────────────────────

  _populate() {
    const ui = (this._data && this._data.ui) || {};

    // Profile tab
    document.getElementById('settings-display-name').value = this._data.displayName || '';
    document.getElementById('settings-current-pass').value  = '';
    document.getElementById('settings-new-pass').value      = '';
    document.getElementById('settings-confirm-pass').value  = '';
    this._clearMsg('settings-profile-msg');
    this._clearMsg('settings-pass-msg');
    this._clearMsg('settings-ui-msg');

    // Appearance tab – accent
    const accent = ui.accentColor || '#c9a84c';
    document.querySelectorAll('.accent-swatch').forEach(s => {
      s.classList.toggle('active', s.dataset.color === accent);
    });
    document.getElementById('settings-accent-picker').value = accent;

    // Appearance tab – bg style
    document.querySelectorAll('.bg-style-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.style === (ui.bgStyle || 'default'));
    });

    // Appearance tab – font size
    const fs = ui.fontSize || 14;
    document.getElementById('settings-fontsize').value = fs;
    document.getElementById('settings-fontsize-val').textContent = fs + 'px';

    // Reset to first tab
    document.querySelectorAll('#modal-settings .settings-tab').forEach((btn, i) => {
      btn.classList.toggle('active', i === 0);
    });
    document.querySelectorAll('#modal-settings .settings-section').forEach((sec, i) => {
      sec.classList.toggle('active', i === 0);
    });
  }

  _bindAll() {
    if (this._bound) return;
    this._bound = true;

    // Close
    document.getElementById('btn-settings-close').addEventListener('click', () => this.close());

    // Click outside to close
    document.getElementById('modal-settings').addEventListener('click', e => {
      if (e.target === document.getElementById('modal-settings')) this.close();
    });

    // Tab switching
    document.querySelectorAll('#modal-settings .settings-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#modal-settings .settings-tab').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('#modal-settings .settings-section').forEach(s => s.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(btn.dataset.tab).classList.add('active');
      });
    });

    // Accent swatches
    document.querySelectorAll('.accent-swatch').forEach(s => {
      s.addEventListener('click', () => {
        document.querySelectorAll('.accent-swatch').forEach(x => x.classList.remove('active'));
        s.classList.add('active');
        document.getElementById('settings-accent-picker').value = s.dataset.color;
        this._previewUI();
      });
    });

    // Accent color picker
    document.getElementById('settings-accent-picker').addEventListener('input', e => {
      document.querySelectorAll('.accent-swatch').forEach(s => {
        s.classList.toggle('active', s.dataset.color === e.target.value);
      });
      this._previewUI();
    });

    // Background style
    document.querySelectorAll('.bg-style-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.bg-style-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this._previewUI();
      });
    });

    // Font size slider
    document.getElementById('settings-fontsize').addEventListener('input', e => {
      document.getElementById('settings-fontsize-val').textContent = e.target.value + 'px';
      this._previewUI();
    });

    // Save buttons
    document.getElementById('btn-settings-save-profile').addEventListener('click', () => this._saveProfile());
    document.getElementById('btn-settings-save-pass').addEventListener('click',    () => this._savePassword());
    document.getElementById('btn-settings-save-ui').addEventListener('click',      () => this._saveUI());
  }

  _previewUI() {
    this.applyUI(this._collectUI());
  }

  _collectUI() {
    const accent   = document.getElementById('settings-accent-picker').value;
    const bgStyle  = document.querySelector('.bg-style-btn.active')?.dataset.style || 'default';
    const fontSize = parseInt(document.getElementById('settings-fontsize').value, 10);
    return { accentColor: accent, bgStyle, fontSize };
  }

  async _saveUI() {
    const ui  = this._collectUI();
    const btn = document.getElementById('btn-settings-save-ui');
    btn.disabled = true;
    try {
      const res  = await fetch('/api/settings/ui', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ui)
      });
      const data = await res.json();
      if (!res.ok) { this._setMsg('settings-ui-msg', data.error, 'error'); return; }
      this._data.ui = data.ui;
      this.applyUI(data.ui);
      this._setMsg('settings-ui-msg', 'Appearance saved!', 'ok');
    } catch { this._setMsg('settings-ui-msg', 'Network error.', 'error'); }
    finally   { btn.disabled = false; }
  }

  async _saveProfile() {
    const displayName = document.getElementById('settings-display-name').value.trim();
    const btn = document.getElementById('btn-settings-save-profile');
    btn.disabled = true;
    try {
      const res  = await fetch('/api/settings/profile', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName })
      });
      const data = await res.json();
      if (!res.ok) { this._setMsg('settings-profile-msg', data.error, 'error'); return; }
      this._data.displayName = data.displayName;
      this._setMsg('settings-profile-msg', 'Display name saved!', 'ok');
    } catch { this._setMsg('settings-profile-msg', 'Network error.', 'error'); }
    finally   { btn.disabled = false; }
  }

  async _savePassword() {
    const currentPassword = document.getElementById('settings-current-pass').value;
    const newPassword     = document.getElementById('settings-new-pass').value;
    const confirmPassword = document.getElementById('settings-confirm-pass').value;

    if (!currentPassword || !newPassword) {
      this._setMsg('settings-pass-msg', 'All fields required.', 'error'); return;
    }
    if (newPassword !== confirmPassword) {
      this._setMsg('settings-pass-msg', 'Passwords do not match.', 'error'); return;
    }
    const btn = document.getElementById('btn-settings-save-pass');
    btn.disabled = true;
    try {
      const res  = await fetch('/api/settings/password', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      const data = await res.json();
      if (!res.ok) { this._setMsg('settings-pass-msg', data.error, 'error'); return; }
      document.getElementById('settings-current-pass').value = '';
      document.getElementById('settings-new-pass').value     = '';
      document.getElementById('settings-confirm-pass').value = '';
      this._setMsg('settings-pass-msg', 'Password changed!', 'ok');
    } catch { this._setMsg('settings-pass-msg', 'Network error.', 'error'); }
    finally   { btn.disabled = false; }
  }

  _setMsg(id, text, type) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.className   = type === 'ok' ? 'info-msg' : 'error-msg';
  }

  _clearMsg(id) {
    const el = document.getElementById(id);
    if (el) { el.textContent = ''; el.className = ''; }
  }

  // Darken a hex color by ~40% for accent-dim
  static _dimColor(hex) {
    const r   = parseInt(hex.slice(1, 3), 16);
    const g   = parseInt(hex.slice(3, 5), 16);
    const b   = parseInt(hex.slice(5, 7), 16);
    const dim = v => Math.max(0, Math.round(v * 0.6)).toString(16).padStart(2, '0');
    return `#${dim(r)}${dim(g)}${dim(b)}`;
  }
}
