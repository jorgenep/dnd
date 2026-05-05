'use strict';
/* global io, VTTCanvas, DiceUI, CombatTracker, CharBuilder, Settings, CampaignLobby */

// Surface any uncaught JS errors visibly so they can be reported
window.onerror = function(msg, src, line) {
  const el = document.getElementById('js-error-banner');
  if (el) { el.textContent = `JS Error: ${msg} (${src}:${line})`; el.style.display = 'block'; }
  return false;
};
window.onunhandledrejection = function(e) {
  const el = document.getElementById('js-error-banner');
  if (el) { el.textContent = `Unhandled Promise: ${e.reason}`; el.style.display = 'block'; }
};

// ═══════════════════════════════════════════════════════════════════════════
//  Bootstrap
// ═══════════════════════════════════════════════════════════════════════════

const socket    = io();
// Expose socket emit for charbuilder.js (ability rolls, conditions)
window._socketEmit = (event, data) => socket.emit(event, data);
let myRole      = 'player';
let myName      = '';
let isDM        = false;
let myCharacter = null;

let vttCanvas, diceUI, combat, charBuilder, settings, lobby;
try {
  vttCanvas   = new VTTCanvas(document.getElementById('vtt-canvas'));
  diceUI      = new DiceUI(expression => socket.emit('dice_roll', { expression }));
  combat      = new CombatTracker({
    onStartCombat:   entries  => socket.emit('combat_start', { entries }),
    onEndCombat:     ()       => socket.emit('combat_end'),
    onNextTurn:      ()       => socket.emit('combat_next_turn'),
    onHpChange:      (tid, d) => socket.emit('hp_change', { tokenId: tid, delta: d }),
    onInitiativeSet: (tid, v) => socket.emit('initiative_set', { tokenId: tid, initiative: v })
  });
  charBuilder = new CharBuilder();
  settings    = new Settings();
  lobby       = new CampaignLobby();
} catch (e) {
  const el = document.getElementById('js-error-banner');
  if (el) { el.textContent = `Init error: ${e.message}`; el.style.display = 'block'; }
  console.error('VTT init error:', e);
  // Do NOT re-throw — allow auth listeners below to still register
}

let activeCampaignId   = null;
let activeCampaignName = '';

if (charBuilder) charBuilder.onApply(char => applyCharacter(char));

if (vttCanvas) {
  vttCanvas.onTokenMove = (tokenId, x, y) => socket.emit('token_move', { tokenId, x, y });
  vttCanvas.onFogToggle = (col, row)       => socket.emit('fog_toggle', { col, row });
  vttCanvas.onFogRect   = (col1, row1, col2, row2, hidden) => socket.emit('fog_rect', { col1, row1, col2, row2, hidden });
  vttCanvas.onAoeShow   = (aoe)            => socket.emit('aoe_show', aoe);
}

// ═══════════════════════════════════════════════════════════════════════════
//  Auth Flow
// ═══════════════════════════════════════════════════════════════════════════

(async function initAuth() {
  // Check for ?join= invite link
  const urlJoin = new URLSearchParams(location.search).get('join');
  if (urlJoin) {
    history.replaceState({}, '', '/');
  }

  try {
    const res = await fetch('/api/auth/me');
    if (res.ok) {
      const user = await res.json();
      onAuthenticated(user, urlJoin);
    } else {
      showModal('modal-auth');
    }
  } catch {
    showModal('modal-auth');
  }
})();

function onAuthenticated(user, prefillJoinCode) {
  document.getElementById('topbar-user').textContent = user.username;
  hideModal('modal-auth');
  lobby.setUserId(user.id);
  settings.load().then(() => {
    const dn = settings.getDisplayName();
    document.getElementById('login-name').value = dn || user.username;
    lobby.open();
    // Auto-fill join code if arriving from invite link
    if (prefillJoinCode) {
      document.getElementById('campaign-join-code').value = prefillJoinCode;
    }
  });

  lobby.onEnter(campaign => {
    activeCampaignId   = campaign.id;
    activeCampaignName = campaign.name;
    document.getElementById('login-campaign-name').textContent = campaign.name;
    lobby.close();
    showModal('modal-login');
  });
}

// Auth tab switching
document.querySelectorAll('#modal-auth .tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#modal-auth .tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('#modal-auth .tab-content').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.add('active');
  });
});

document.getElementById('btn-auth-login').addEventListener('click', submitAuthLogin);
document.getElementById('auth-login-pass').addEventListener('keydown', e => { if (e.key === 'Enter') submitAuthLogin(); });

async function submitAuthLogin() {
  const username = document.getElementById('auth-login-user').value.trim();
  const password = document.getElementById('auth-login-pass').value;
  if (!username || !password) { showError('auth-login-error', 'Username and password are required.'); return; }
  try {
    const res  = await fetch('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (!res.ok) { showError('auth-login-error', data.error || 'Login failed.'); return; }
    onAuthenticated(data.user);
  } catch { showError('auth-login-error', 'Network error.'); }
}

document.getElementById('btn-auth-register').addEventListener('click', submitAuthRegister);
document.getElementById('auth-reg-pass2').addEventListener('keydown', e => { if (e.key === 'Enter') submitAuthRegister(); });

async function submitAuthRegister() {
  const username = document.getElementById('auth-reg-user').value.trim();
  const password = document.getElementById('auth-reg-pass').value;
  const confirm  = document.getElementById('auth-reg-pass2').value;
  if (!username || !password) { showError('auth-reg-error', 'All fields are required.'); return; }
  if (password !== confirm) { showError('auth-reg-error', 'Passwords do not match.'); return; }
  try {
    const res  = await fetch('/api/auth/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (!res.ok) { showError('auth-reg-error', data.error || 'Registration failed.'); return; }
    onAuthenticated(data.user);
  } catch { showError('auth-reg-error', 'Network error.'); }
}

document.getElementById('btn-auth-logout') && document.getElementById('btn-auth-logout').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  location.reload();
});

// ═══════════════════════════════════════════════════════════════════════════
//  Session Join
// ═══════════════════════════════════════════════════════════════════════════

document.getElementById('btn-login').addEventListener('click', submitLogin);
document.getElementById('login-name').addEventListener('keydown', e => { if (e.key === 'Enter') submitLogin(); });
document.getElementById('btn-login-back').addEventListener('click', () => {
  hideModal('modal-login');
  lobby.open();
});

function submitLogin() {
  const name    = document.getElementById('login-name').value.trim();
  const wantsDM = document.getElementById('login-dm').checked;
  if (!name) { showError('login-error', 'Please enter a display name.'); return; }
  if (!activeCampaignId) { showError('login-error', 'No campaign selected.'); return; }
  myName = name;
  socket.emit('join', { name, wantsDM, campaignId: activeCampaignId });
  hideModal('modal-login');
  document.getElementById('app').classList.remove('hidden');
  loadPlayerNotes();
  renderDiceMacros();
}

// ═══════════════════════════════════════════════════════════════════════════
//  Socket Events
// ═══════════════════════════════════════════════════════════════════════════

socket.on('state_init', state => {
  myRole = state.role;
  isDM   = myRole === 'dm';
  vttCanvas.isDM = isDM;
  combat.isDM    = isDM;

  if (state.campaignName) {
    document.getElementById('topbar-campaign').textContent = state.campaignName;
  }

  vttCanvas.setTokens(state.tokens);
  vttCanvas.setFog(state.fog);
  if (state.mapImage) vttCanvas.setMap(state.mapImage);

  combat.setTokens(state.tokens);
  combat.update(state.combat);

  renderPlayers(state.players);
  renderRollLog(state.rollLog);
  updateDMControls();

  document.getElementById('topbar-role').textContent = isDM ? 'Dungeon Master' : 'Player';
  document.getElementById('topbar-role').className   = `topbar-role${isDM ? ' dm' : ''}`;

  if (isDM) loadDMNotes();
});

socket.on('players_update', players => {
  console.log('[players_update] received', players.length, 'players:', players.map(p => p.name));
  renderPlayers(players);
  // Populate whisper target dropdown
  _updateWhisperSelect(players);
  combat.setTokens(vttCanvas.tokens);
});

socket.on('token_update', update => {
  vttCanvas.applyTokenUpdate(update);
  combat.setTokens(vttCanvas.tokens);
  combat.render();
});

socket.on('fog_update', update => { vttCanvas.applyFogUpdate(update); });
socket.on('map_update', ({ url }) => { vttCanvas.setMap(url); });
socket.on('dice_result', entry => { DiceUI.appendToLog(entry); });
socket.on('combat_update', state => { combat.update(state); });

socket.on('aoe_show', aoe => { vttCanvas.applyAoe(aoe); });
socket.on('aoe_clear', () => { vttCanvas.clearAoe(); });
socket.on('map_ping', ping => { vttCanvas.applyPing(ping); });

// Session timer sync
socket.on('timer_sync', timerState => { applyTimerState(timerState); });

// Chat messages
socket.on('chat_message', msg => { appendChatMessage(msg); });

// DM roll request → show toast to players
socket.on('roll_request', ({ rollType, description }) => {
  if (!isDM) {
    showToast(`🎲 DM requests a ${rollType} roll${description ? ': ' + description : ''}!`, 'info');
    // Pre-fill dice input if recognised
    const rollMap = {
      'Perception': '1d20', 'Stealth': '1d20', 'Investigation': '1d20',
      'Strength': '1d20', 'Dexterity': '1d20', 'Constitution': '1d20',
      'Intelligence': '1d20', 'Wisdom': '1d20', 'Charisma': '1d20'
    };
    const expr = rollMap[rollType] || '1d20';
    const inp = document.getElementById('dice-input');
    if (inp) inp.value = expr;
  }
});

socket.on('error', ({ message }) => {
  if (!document.getElementById('app').classList.contains('hidden')) {
    showToast(message, 'error');
  } else {
    showError('login-error', message);
  }
});

socket.on('reconnect', () => {
  if (myName && activeCampaignId) {
    socket.emit('join', { name: myName, wantsDM: isDM, campaignId: activeCampaignId });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
//  Chat UI
// ═══════════════════════════════════════════════════════════════════════════

const _chatMessages = [];

function appendChatMessage(msg) {
  _chatMessages.push(msg);
  const log = document.getElementById('chat-log');
  if (!log) return;
  const li = document.createElement('li');
  li.className = 'chat-msg' + (msg.whisper ? ' chat-whisper' : '');
  const time = new Date(msg.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (msg.system) {
    li.innerHTML = `<em class="chat-system">${escHtml(msg.text)}</em>`;
  } else {
    li.innerHTML = `
      <span class="chat-time">${time}</span>
      <span class="chat-sender">${escHtml(msg.from)}${msg.whisper ? ' 🤫' : ''}</span>
      <span class="chat-text">${escHtml(msg.text)}</span>
    `;
  }
  log.appendChild(li);
  log.scrollTop = log.scrollHeight;
}

document.getElementById('btn-chat-send') && document.getElementById('btn-chat-send').addEventListener('click', sendChatMessage);
document.getElementById('chat-input') && document.getElementById('chat-input').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChatMessage(); }
});

function sendChatMessage() {
  const input = document.getElementById('chat-input');
  const whisperSel = document.getElementById('chat-whisper');
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  const toSocketId = whisperSel && whisperSel.value !== '__all__' ? whisperSel.value : null;
  socket.emit('chat_message', { text, toSocketId });
  input.value = '';
}

function _updateWhisperSelect(players) {
  const sel = document.getElementById('chat-whisper');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="__all__">Table</option>';
  players.forEach(p => {
    if (p.name === myName) return;
    const opt = document.createElement('option');
    opt.value = p.socketId || '';
    opt.textContent = `🤫 ${p.name}`;
    if (opt.value === cur) opt.selected = true;
    sel.appendChild(opt);
  });
}

// ═══════════════════════════════════════════════════════════════════════════
//  Character Sheet
// ═══════════════════════════════════════════════════════════════════════════

document.getElementById('btn-character').addEventListener('click', () => {
  charBuilder.open(myCharacter ? myCharacter.name : null);
});

document.getElementById('btn-open-sheet') && document.getElementById('btn-open-sheet').addEventListener('click', () => {
  charBuilder.open(myCharacter ? myCharacter.name : null);
});

function applyCharacter(data) {
  myCharacter = data;
  renderCharacterSummary(data);

  // Check if we already have a token on the map (by ownerId matching our socket)
  const existingToken = vttCanvas.getTokenByOwner && vttCanvas.getTokenByOwner(socket.id);

  if (!existingToken) {
    // Add a new token for this character
    socket.emit('token_add', {
      label:  data.name,
      x: 1, y: 1,
      hp:     parseInt(data.maxHp || data.hp) || null,
      ac:     parseInt(data.ac) || null,
      image:  data.portrait || null,
      size:   1
    });
  }

  // Sync HP to token
  if (data.maxHp) {
    socket.emit('token_hp_sync', {
      hp:    parseInt(data.currentHp ?? data.maxHp) || 0,
      maxHp: parseInt(data.maxHp) || 1
    });
  }
  showToast(`Applied ${data.name} to VTT`);
}

// ═══════════════════════════════════════════════════════════════════════════
//  DM Controls
// ═══════════════════════════════════════════════════════════════════════════

document.getElementById('btn-settings').addEventListener('click',  () => settings.open());
document.getElementById('btn-leave-campaign').addEventListener('click', () => {
  stopTimerTick();
  document.getElementById('app').classList.add('hidden');
  document.getElementById('session-timer').textContent = '00:00:00';
  myName = '';
  activeCampaignId = null;
  activeCampaignName = '';
  myRole = 'player';
  isDM = false;
  vttCanvas.isDM = false;
  vttCanvas.setTokens([]);
  vttCanvas.setFog([]);
  lobby.open();
});

// ── Leave Campaign permanently (removes self from members) ────────────────
document.getElementById('btn-leave-campaign-perm') && document.getElementById('btn-leave-campaign-perm').addEventListener('click', async () => {
  if (!activeCampaignId) return;
  if (!confirm(`Leave "${activeCampaignName}"? You will be removed from the member list.\nYou can rejoin later with the campaign ID.`)) return;
  try {
    const res  = await fetch(`/api/campaigns/${encodeURIComponent(activeCampaignId)}/leave`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Could not leave campaign.', 'error');
      return;
    }
  } catch { /* best effort — still navigate away */ }
  // Return to lobby (campaign will be removed from list on refresh)
  stopTimerTick();
  document.getElementById('app').classList.add('hidden');
  document.getElementById('session-timer').textContent = '00:00:00';
  myName = '';
  const leftId = activeCampaignId;
  activeCampaignId = null;
  activeCampaignName = '';
  myRole = 'player';
  isDM = false;
  vttCanvas.isDM = false;
  vttCanvas.setTokens([]);
  vttCanvas.setFog([]);
  // Remove the campaign from the lobby list without a full refresh
  lobby._campaigns = (lobby._campaigns || []).filter(c => c.id !== leftId);
  lobby.open();
});

// ── Fullscreen Toggle ─────────────────────────────────────────────────────
document.getElementById('btn-fullscreen').addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
});
document.addEventListener('fullscreenchange', () => {
  const btn = document.getElementById('btn-fullscreen');
  if (btn) btn.title = document.fullscreenElement ? 'Exit Fullscreen' : 'Toggle Fullscreen';
  if (btn) btn.textContent = document.fullscreenElement ? '\u26f6' : '\u26f6';
});

// ── Session Timer (DM controls) ───────────────────────────────────────────
let _timerInterval = null;
let _timerState    = { running: false, startedAt: null, elapsedMs: 0 };

function applyTimerState(t) {
  _timerState = t;
  updateTimerDisplay();
  if (t.running) {
    startTimerTick();
  } else {
    stopTimerTick();
  }
}

function startTimerTick() {
  if (_timerInterval) return;
  _timerInterval = setInterval(updateTimerDisplay, 1000);
}

function stopTimerTick() {
  if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
}

function updateTimerDisplay() {
  const el = document.getElementById('session-timer');
  if (!el) return;
  let ms = _timerState.elapsedMs;
  if (_timerState.running && _timerState.startedAt) {
    ms = Date.now() - _timerState.startedAt;
  }
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  el.textContent = `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}

document.getElementById('btn-timer-start') && document.getElementById('btn-timer-start').addEventListener('click', () => {
  socket.emit('timer_start');
});
document.getElementById('btn-timer-stop') && document.getElementById('btn-timer-stop').addEventListener('click', () => {
  socket.emit('timer_stop');
});
document.getElementById('btn-timer-reset') && document.getElementById('btn-timer-reset').addEventListener('click', () => {
  socket.emit('timer_reset');
});

document.getElementById('btn-add-token').addEventListener('click', () => showModal('modal-token'));
document.getElementById('btn-token-cancel').addEventListener('click', () => hideModal('modal-token'));

document.getElementById('btn-token-add').addEventListener('click', async () => {
  const label   = document.getElementById('token-label').value.trim() || 'Token';
  const hp      = parseInt(document.getElementById('token-hp').value)  || 0;
  const ac      = parseInt(document.getElementById('token-ac').value)  || 0;
  const imgFile = document.getElementById('token-image').files[0];
  const size    = parseInt(document.getElementById('token-size') ? document.getElementById('token-size').value : '1') || 1;

  let imageUrl = null;
  if (imgFile) {
    const fd = new FormData();
    fd.append('token', imgFile);
    try {
      const res  = await fetch('/api/upload/token', { method: 'POST', body: fd });
      const data = await res.json();
      if (res.ok) imageUrl = data.url;
    } catch { /* ignore */ }
  }

  socket.emit('token_add', { label, x: 1, y: 1, image: imageUrl, hp, ac, size });
  hideModal('modal-token');
  ['token-label','token-hp','token-ac','token-image'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
});

document.getElementById('vtt-canvas').addEventListener('contextmenu', e => {
  e.preventDefault();
  if (!isDM) return;
  const token = vttCanvas.getTokenAt(e);
  if (!token) return;
  showTokenContextMenu(e, token);
});

function showTokenContextMenu(e, token) {
  // Remove any existing context menu
  const old = document.getElementById('ctx-menu');
  if (old) old.remove();

  const CONDITIONS = ['blinded','charmed','deafened','frightened','grappled',
    'incapacitated','invisible','paralyzed','petrified','poisoned',
    'prone','restrained','stunned','unconscious','exhausted'];
  const curConds = token.conditions || [];

  const menu = document.createElement('div');
  menu.id = 'ctx-menu';
  menu.style.cssText = `position:fixed;left:${e.clientX}px;top:${e.clientY}px;
    background:var(--bg-card,#1e1e2e);border:1px solid var(--border,#444);
    border-radius:6px;padding:4px;z-index:9999;min-width:160px;font-size:.85rem;`;

  const items = [
    { label: '🗑 Remove', action: () => socket.emit('token_remove', { tokenId: token.id }) },
    { label: token.visible ? '👁 Hide' : '👁 Show', action: () => socket.emit('token_visibility', { tokenId: token.id, visible: !token.visible }) },
    { label: '📐 Size: Small (1)', action: () => socket.emit('token_resize', { tokenId: token.id, size: 1 }) },
    { label: '📐 Size: Large (2)', action: () => socket.emit('token_resize', { tokenId: token.id, size: 2 }) },
    { label: '📐 Size: Huge (3)',  action: () => socket.emit('token_resize', { tokenId: token.id, size: 3 }) },
    { type: 'sep' },
    { label: '🎲 Request Roll', action: () => {
      const rt = prompt('Roll type (e.g. Perception, Stealth, Strength):', 'Perception');
      if (rt) socket.emit('request_roll', { rollType: rt.trim(), description: '' });
    }},
    { label: '📍 Ping Here', action: () => {
      const { col, row } = vttCanvas._posToGrid(
        e.clientX - vttCanvas.canvas.getBoundingClientRect().left,
        e.clientY - vttCanvas.canvas.getBoundingClientRect().top
      );
      socket.emit('map_ping', { col, row, label: token.label });
    }},
    { type: 'sep' },
    { label: 'Conditions:', type: 'header' },
    ...CONDITIONS.map(c => ({
      label: (curConds.includes(c) ? '✓ ' : '  ') + c.charAt(0).toUpperCase() + c.slice(1),
      action: () => {
        const next = curConds.includes(c)
          ? curConds.filter(x => x !== c)
          : [...curConds, c];
        socket.emit('token_status', { tokenId: token.id, conditions: next });
      }
    }))
  ];

  items.forEach(item => {
    if (item.type === 'sep') {
      const hr = document.createElement('hr');
      hr.style.cssText = 'border:0;border-top:1px solid #444;margin:3px 0;';
      menu.appendChild(hr);
    } else if (item.type === 'header') {
      const h = document.createElement('div');
      h.textContent = item.label;
      h.style.cssText = 'color:var(--text-dim,#888);padding:2px 8px;font-size:.78rem;';
      menu.appendChild(h);
    } else {
      const btn = document.createElement('button');
      btn.textContent = item.label;
      btn.style.cssText = `display:block;width:100%;text-align:left;background:none;
        border:none;color:var(--text-primary,#eee);padding:5px 10px;cursor:pointer;border-radius:3px;`;
      btn.addEventListener('mouseenter', () => { btn.style.background = 'rgba(255,255,255,0.08)'; });
      btn.addEventListener('mouseleave', () => { btn.style.background = 'none'; });
      btn.addEventListener('click', () => { item.action(); menu.remove(); });
      menu.appendChild(btn);
    }
  });

  document.body.appendChild(menu);
  const closeMenu = (ev) => {
    if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('mousedown', closeMenu); }
  };
  setTimeout(() => document.addEventListener('mousedown', closeMenu), 50);
}

// AoE mode buttons (DM only, wired in HTML)
document.querySelectorAll('[data-aoe]').forEach(btn => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.aoe;
    if (vttCanvas.aoeMode === mode) {
      vttCanvas.aoeMode = null;
      document.querySelectorAll('[data-aoe]').forEach(b => b.classList.remove('active'));
    } else {
      vttCanvas.aoeMode = mode;
      document.querySelectorAll('[data-aoe]').forEach(b => b.classList.toggle('active', b.dataset.aoe === mode));
    }
  });
});

document.getElementById('btn-aoe-clear') && document.getElementById('btn-aoe-clear').addEventListener('click', () => {
  socket.emit('aoe_clear');
  vttCanvas.clearAoe();
});

document.getElementById('map-file') && document.getElementById('map-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('map', file);
  try {
    const res  = await fetch('/api/upload/map', { method: 'POST', body: fd });
    const data = await res.json();
    if (res.ok) socket.emit('map_set', { url: data.url });
    else showToast(data.error || 'Map upload failed', 'error');
  } catch { showToast('Map upload failed', 'error'); }
});

document.getElementById('btn-fog-clear') && document.getElementById('btn-fog-clear').addEventListener('click', () => {
  if (confirm('Clear all fog of war?')) socket.emit('fog_clear');
});

document.getElementById('btn-fog-edit') && document.getElementById('btn-fog-edit').addEventListener('click', () => {
  vttCanvas.fogEditMode = !vttCanvas.fogEditMode;
  const btn = document.getElementById('btn-fog-edit');
  btn.classList.toggle('active', vttCanvas.fogEditMode);
  vttCanvas.canvas.style.cursor = vttCanvas.fogEditMode ? 'crosshair' : 'default';
});

document.getElementById('btn-roll-log-clear') && document.getElementById('btn-roll-log-clear').addEventListener('click', () => {
  document.getElementById('roll-log').innerHTML = '';
});

document.getElementById('grid-size') && document.getElementById('grid-size').addEventListener('change', e => {
  const size = parseInt(e.target.value, 10);
  if (size >= 20 && size <= 200) vttCanvas.setGridSize(size);
});

// ── DM Request Roll shortcut ───────────────────────────────────────────────
document.getElementById('btn-request-roll') && document.getElementById('btn-request-roll').addEventListener('click', () => {
  const rt = prompt('Request roll type (e.g. Perception, Stealth, Strength):', 'Perception');
  if (rt && rt.trim()) {
    socket.emit('request_roll', { rollType: rt.trim(), description: '' });
    showToast(`Roll request sent: ${rt.trim()}`);
  }
});

// ── DM Ping button ────────────────────────────────────────────────────────
document.getElementById('btn-ping') && document.getElementById('btn-ping').addEventListener('click', () => {
  showToast('Click the map to place a ping');
  const once = (e) => {
    const rect = vttCanvas.canvas.getBoundingClientRect();
    const scaleX = vttCanvas.canvas.width / rect.width;
    const scaleY = vttCanvas.canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    const { col, row } = vttCanvas._posToGrid(x, y);
    socket.emit('map_ping', { col, row, label: '' });
    vttCanvas.canvas.removeEventListener('click', once);
  };
  vttCanvas.canvas.addEventListener('click', once);
});

// ── DM Map Library ────────────────────────────────────────────────────────
document.getElementById('btn-map-library') && document.getElementById('btn-map-library').addEventListener('click', async () => {
  if (!activeCampaignId) return;
  const res = await fetch(`/api/campaigns/${activeCampaignId}/maps`);
  if (!res.ok) return;
  const maps = await res.json();
  if (!maps.length) { showToast('No saved maps. Upload a map first.'); return; }
  const choices = maps.map((m, i) => `${i + 1}. ${m.name}`).join('\n');
  const input = prompt(`Select map number:\n${choices}`);
  const idx = parseInt(input) - 1;
  if (idx >= 0 && idx < maps.length) {
    socket.emit('map_set', { url: maps[idx].url });
  }
});

// ── DM Export Campaign ────────────────────────────────────────────────────
document.getElementById('btn-export') && document.getElementById('btn-export').addEventListener('click', () => {
  if (!activeCampaignId) return;
  const a = document.createElement('a');
  a.href = `/api/campaigns/${activeCampaignId}/export`;
  a.download = '';
  a.click();
});

// ── DM Notes ──────────────────────────────────────────────────────────────
let _notesSaveTimer = null;

async function loadDMNotes() {
  if (!activeCampaignId) return;
  const el = document.getElementById('dm-notes');
  if (!el) return;
  try {
    const res = await fetch(`/api/campaigns/${activeCampaignId}/notes`);
    if (res.ok) { const d = await res.json(); el.value = d.notes || ''; }
  } catch { /* ignore */ }
}

document.getElementById('dm-notes') && document.getElementById('dm-notes').addEventListener('input', () => {
  clearTimeout(_notesSaveTimer);
  _notesSaveTimer = setTimeout(saveDMNotes, 1500);
});

async function saveDMNotes() {
  if (!activeCampaignId) return;
  const el = document.getElementById('dm-notes');
  if (!el) return;
  try {
    await fetch(`/api/campaigns/${activeCampaignId}/notes`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: el.value })
    });
  } catch { /* ignore */ }
}

// ── Player Notes (localStorage per campaign) ─────────────────────────────
let _playerNotesTimer = null;

function loadPlayerNotes() {
  if (!activeCampaignId) return;
  const el = document.getElementById('player-notes');
  if (!el) return;
  el.value = localStorage.getItem(`vtt-notes-${activeCampaignId}`) || '';
}

const _playerNotesEl = document.getElementById('player-notes');
if (_playerNotesEl) {
  _playerNotesEl.addEventListener('input', () => {
    clearTimeout(_playerNotesTimer);
    _playerNotesTimer = setTimeout(() => {
      if (activeCampaignId) {
        localStorage.setItem(`vtt-notes-${activeCampaignId}`, _playerNotesEl.value);
        const status = document.getElementById('player-notes-status');
        if (status) {
          status.textContent = 'Saved';
          setTimeout(() => { status.textContent = ''; }, 1500);
        }
      }
    }, 600);
  });
}

// ── Dice Macros (localStorage) ────────────────────────────────────────────
const MACROS_KEY = 'vtt-dice-macros';

function loadMacros() {
  try { return JSON.parse(localStorage.getItem(MACROS_KEY)) || []; }
  catch { return []; }
}

function saveMacros(macros) {
  localStorage.setItem(MACROS_KEY, JSON.stringify(macros));
}

function renderDiceMacros() {
  const list = document.getElementById('dice-macros-list');
  if (!list) return;
  const macros = loadMacros();
  if (!macros.length) {
    list.innerHTML = '<span class="muted" style="font-size:.78rem">No macros yet.</span>';
    return;
  }
  list.innerHTML = macros.map((m, i) => `
    <div class="dice-macro-row">
      <button class="btn btn-die dice-macro-btn" data-expr="${escHtml(m.expr)}" title="${escHtml(m.expr)}">${escHtml(m.label)}</button>
      <button class="btn-remove-row dice-macro-del" data-index="${i}" title="Remove macro">\u2715</button>
    </div>
  `).join('');

  list.querySelectorAll('.dice-macro-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      socket.emit('dice_roll', { expression: btn.dataset.expr, label: btn.textContent });
    });
  });

  list.querySelectorAll('.dice-macro-del').forEach(btn => {
    btn.addEventListener('click', () => {
      const macros = loadMacros();
      macros.splice(parseInt(btn.dataset.index), 1);
      saveMacros(macros);
      renderDiceMacros();
    });
  });
}

document.getElementById('btn-dice-macro-add') && document.getElementById('btn-dice-macro-add').addEventListener('click', () => {
  const labelEl = document.getElementById('dice-macro-label');
  const exprEl  = document.getElementById('dice-macro-expr');
  const errEl   = document.getElementById('dice-macro-error');
  const label   = labelEl.value.trim();
  const expr    = exprEl.value.trim();
  if (!expr) { _showMacroErr(errEl, 'Enter a dice expression.'); return; }
  if (!label) { _showMacroErr(errEl, 'Enter a label.'); return; }
  errEl && errEl.classList.add('hidden');
  const macros = loadMacros();
  if (macros.length >= 20) { _showMacroErr(errEl, 'Max 20 macros.'); return; }
  macros.push({ label: label.slice(0, 16), expr: expr.slice(0, 32) });
  saveMacros(macros);
  labelEl.value = '';
  exprEl.value  = '';
  renderDiceMacros();
});

function _showMacroErr(el, msg) {
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3000);
}

// ═══════════════════════════════════════════════════════════════════════════
//  Render Helpers
// ═══════════════════════════════════════════════════════════════════════════

function renderPlayers(players) {
  console.log('[renderPlayers] called with', players.length, 'players');
  document.getElementById('player-count').textContent = players.length;
  document.getElementById('player-list').innerHTML = players.map(p => `
    <li class="player-item">
      <span class="player-dot"></span>
      <span class="player-name">${escHtml(p.name)}</span>
      <span class="player-role${p.role === 'dm' ? ' dm' : ''}">${p.role.toUpperCase()}</span>
    </li>
  `).join('');
}

function renderCharacterSummary(c) {
  const el = document.getElementById('char-summary');
  if (!c) { el.innerHTML = '<span class="muted">No character set.</span>'; return; }
  const hp  = Number(c.currentHp ?? c.maxHp ?? c.hp) || '—';
  const mhp = Number(c.maxHp ?? c.hp) || '—';
  el.innerHTML = `
    <div><strong>${escHtml(c.name || '—')}</strong></div>
    <div class="char-stat">${escHtml(c.race || '')} ${escHtml(c.class || '')}${c.level ? ` Lv.${Number(c.level)}` : ''}</div>
    <div class="char-stat">HP: ${hp}/${mhp} &nbsp; AC: ${Number(c.ac) || '—'}</div>
    <div class="char-stat">STR:${Number(c.str)||'-'} DEX:${Number(c.dex)||'-'} CON:${Number(c.con)||'-'}</div>
    <div class="char-stat">INT:${Number(c.int)||'-'} WIS:${Number(c.wis)||'-'} CHA:${Number(c.cha)||'-'}</div>
  `;
}

function renderRollLog(log) {
  document.getElementById('roll-log').innerHTML = '';
  for (const entry of log) DiceUI.appendToLog(entry);
}

function updateDMControls() {
  document.querySelectorAll('.dm-only').forEach(el => el.classList.toggle('hidden', !isDM));
}

function showModal(id) { document.getElementById(id).classList.add('active'); }
function hideModal(id) { document.getElementById(id).classList.remove('active'); }

function showError(id, msg) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
}

let _toastTimer = null;
function showToast(message, type = 'info') {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.style.cssText = `
      position:fixed;bottom:20px;left:50%;transform:translateX(-50%);
      background:var(--bg-card);border:1px solid var(--border);border-radius:6px;
      padding:.5rem 1.2rem;color:var(--text-primary);font-size:.88rem;
      z-index:9999;pointer-events:none;transition:opacity .3s;
    `;
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.style.borderColor = type === 'error' ? 'var(--accent-red)' : 'var(--accent-dim)';
  toast.style.opacity = '1';
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { toast.style.opacity = '0'; }, 3000);
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
// ═══════════════════════════════════════════════════════════════════════════
