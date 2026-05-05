'use strict';

/**
 * CampaignLobby — manages the campaign selection screen.
 * Exposed globally so app.js can call lobby.open() / lobby.selectCampaign().
 */
class CampaignLobby {
  constructor() {
    this._campaigns = [];
    this._onEnter = null; // callback(campaign) when user wants to enter a session
    this._bound = false;
    this._userId = null;
    this._searchTerm = '';

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => this._bind());
    } else {
      this._bind();
    }
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /** Register callback invoked when user clicks "Enter Session" on a campaign. */
  onEnter(fn) { this._onEnter = fn; }

  /** Store current user id so we can show/hide leave buttons. */
  setUserId(id) { this._userId = id; }

  /** Open the lobby and refresh the campaign list. */
  async open() {
    document.getElementById('modal-campaigns').classList.add('active');
    await this.refresh();
  }

  close() {
    document.getElementById('modal-campaigns').classList.remove('active');
  }

  /** Reload campaigns from the server and re-render the list. */
  async refresh() {
    const list = document.getElementById('campaign-list');
    list.innerHTML = '<div class="campaign-loading">Loading…</div>';
    try {
      const res = await fetch('/api/campaigns', { credentials: 'include' });
      if (res.status === 401) {
        list.innerHTML = '<div class="campaign-loading error">Session expired — please log in again.</div>';
        return;
      }
      if (!res.ok) throw new Error('Failed to load campaigns');
      this._campaigns = await res.json();
      this._render();
    } catch (e) {
      list.innerHTML = `<div class="campaign-loading error">Could not load campaigns. ${escHtmlL(e.message)}</div>`;
    }
  }

  // ── Private ───────────────────────────────────────────────────────────────

  _bind() {
    if (this._bound) return;
    this._bound = true;

    // Logout button in campaigns lobby
    document.getElementById('btn-campaigns-logout').addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST' });
      location.reload();
    });

    // Search/filter
    const searchEl = document.getElementById('campaign-search');
    if (searchEl) {
      searchEl.addEventListener('input', () => {
        this._searchTerm = searchEl.value.trim().toLowerCase();
        this._render();
      });
    }

    // Create campaign
    document.getElementById('btn-campaign-create').addEventListener('click', () => this._create());
    document.getElementById('campaign-new-name').addEventListener('keydown', e => {
      if (e.key === 'Enter') this._create();
    });

    // Join by code
    document.getElementById('btn-campaign-join-code').addEventListener('click', () => this._joinByCode());
    document.getElementById('campaign-join-code').addEventListener('keydown', e => {
      if (e.key === 'Enter') this._joinByCode();
    });
  }

  _render() {
    const list = document.getElementById('campaign-list');
    const filtered = this._searchTerm
      ? this._campaigns.filter(c =>
          c.name.toLowerCase().includes(this._searchTerm) ||
          (c.description || '').toLowerCase().includes(this._searchTerm))
      : this._campaigns;

    if (!filtered.length) {
      list.innerHTML = this._campaigns.length
        ? '<div class="campaign-empty">No campaigns match your search.</div>'
        : '<div class="campaign-empty">No campaigns yet — create one below!</div>';
      return;
    }
    list.innerHTML = filtered.map(c => this._cardHTML(c)).join('');

    // Bind enter buttons
    list.querySelectorAll('.btn-campaign-enter').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const campaign = this._campaigns.find(c => c.id === id);
        if (campaign && this._onEnter) this._onEnter(campaign);
      });
    });

    // Bind copy buttons
    list.querySelectorAll('.btn-campaign-copy').forEach(btn => {
      btn.addEventListener('click', () => {
        navigator.clipboard.writeText(btn.dataset.id).then(() => {
          btn.textContent = '✓';
          setTimeout(() => { btn.textContent = '📋'; }, 1500);
        }).catch(() => {
          prompt('Copy this campaign ID:', btn.dataset.id);
        });
      });
    });

    // Bind leave buttons
    list.querySelectorAll('.btn-campaign-leave').forEach(btn => {
      btn.addEventListener('click', () => this._leave(btn.dataset.id));
    });
  }

  _cardHTML(c) {
    const shortId = c.id.slice(0, 8);
    const memberCount = Array.isArray(c.members) ? c.members.length : 0;
    const date = c.updatedAt
      ? new Date(c.updatedAt).toLocaleDateString()
      : new Date(c.createdAt).toLocaleDateString();
    const isOwner = this._userId && c.createdBy === this._userId;
    const isMember = !isOwner && this._userId && Array.isArray(c.members) && c.members.includes(this._userId);
    const ownerBadge = isOwner ? '<span class="campaign-owner-badge">DM</span>' : '';
    const leaveBtn = isMember
      ? `<button class="btn-campaign-leave btn btn-warn btn-xs" data-id="${escHtmlL(c.id)}" title="Leave this campaign">✕ Leave</button>`
      : '';
    return `
      <div class="campaign-card">
        <div class="campaign-card-top">
          <span class="campaign-card-name">${escHtmlL(c.name)}</span>
          <span class="campaign-card-date">${escHtmlL(date)}</span>
        </div>
        ${c.description ? `<div class="campaign-card-desc">${escHtmlL(c.description)}</div>` : ''}
        <div class="campaign-card-meta">
          ${ownerBadge}
          <span class="campaign-card-id" title="Campaign ID: ${escHtmlL(c.id)}">#${escHtmlL(shortId)}</span>
          <button class="btn-campaign-copy btn btn-ghost btn-xs" data-id="${escHtmlL(c.id)}" title="Copy full campaign ID">📋</button>
          <span class="campaign-card-members">${memberCount} member${memberCount !== 1 ? 's' : ''}</span>
        </div>
        <div style="display:flex;gap:.4rem;margin-top:.2rem;align-items:stretch">
          <button class="btn-campaign-enter btn btn-primary btn-sm" data-id="${escHtmlL(c.id)}" style="flex:1;min-width:0">Enter Session →</button>
          ${leaveBtn}
        </div>
      </div>
    `;
  }

  async _leave(id) {
    if (!confirm('Leave this campaign? You can rejoin later with the campaign ID.')) return;
    try {
      const res  = await fetch(`/api/campaigns/${encodeURIComponent(id)}/leave`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) { alert(data.error || 'Could not leave campaign.'); return; }
      this._campaigns = this._campaigns.filter(c => c.id !== id);
      this._render();
    } catch {
      alert('Network error.');
    }
  }

  async _create() {
    const nameEl  = document.getElementById('campaign-new-name');
    const descEl  = document.getElementById('campaign-new-desc');
    const errEl   = document.getElementById('campaign-create-error');
    const name    = nameEl.value.trim();
    if (!name) {
      _showErr(errEl, 'Please enter a campaign name.');
      return;
    }
    errEl.classList.add('hidden');
    const btn = document.getElementById('btn-campaign-create');
    btn.disabled = true;
    try {
      const res  = await fetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: descEl.value.trim() })
      });
      const data = await res.json();
      if (!res.ok) { _showErr(errEl, data.error || 'Failed to create campaign.'); return; }
      nameEl.value = '';
      descEl.value = '';
      this._campaigns.unshift(data);
      this._render();
    } catch {
      _showErr(errEl, 'Network error.');
    } finally {
      btn.disabled = false;
    }
  }

  async _joinByCode() {
    const codeEl = document.getElementById('campaign-join-code');
    const errEl  = document.getElementById('campaign-join-error');
    const code   = codeEl.value.trim();
    if (!code) { _showErr(errEl, 'Please enter a campaign ID.'); return; }
    errEl.classList.add('hidden');
    const btn = document.getElementById('btn-campaign-join-code');
    btn.disabled = true;
    try {
      const res  = await fetch(`/api/campaigns/${encodeURIComponent(code)}/join`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) { _showErr(errEl, data.error || 'Campaign not found.'); return; }
      codeEl.value = '';
      // Add to list if not already present
      if (!this._campaigns.find(c => c.id === data.id)) {
        this._campaigns.unshift(data);
      }
      this._render();
    } catch {
      _showErr(errEl, 'Network error.');
    } finally {
      btn.disabled = false;
    }
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

function escHtmlL(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function _showErr(el, msg) {
  el.textContent = msg;
  el.classList.remove('hidden');
}
