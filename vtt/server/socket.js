'use strict';

const { getGameState, scheduleSave, deleteGameState } = require('./campaignStateManager');
const campaignStore = require('./campaignStore');

// ── Per-socket Rate Limiter ────────────────────────────────────────────────
// Tracks event counts per socket per 1-second window.
// Returns true if the event should be allowed, false if rate-limited.
function makeRateLimiter(maxPerSecond) {
  const buckets = new Map(); // socketId -> { count, resetAt }
  return {
    check(socketId) {
      const now = Date.now();
      const b   = buckets.get(socketId);
      if (!b || now >= b.resetAt) {
        buckets.set(socketId, { count: 1, resetAt: now + 1000 });
        return true;
      }
      if (b.count >= maxPerSecond) return false;
      b.count++;
      return true;
    },
    remove(socketId) { buckets.delete(socketId); }
  };
}

const moveLimit  = makeRateLimiter(30);  // token_move: 30/sec (smooth drag)
const rollLimit  = makeRateLimiter(5);   // dice_roll:  5/sec
const fogLimit   = makeRateLimiter(15);  // fog_toggle: 15/sec
const generalLimit = makeRateLimiter(10); // other DM events: 10/sec

// ── Session Timers ───────────────────────────────────────────────────────
// Tracks per-campaign timer state in memory.
const sessionTimers = new Map(); // campaignId -> { running, startedAt, elapsedMs }

function getTimer(cid) {
  if (!sessionTimers.has(cid)) {
    sessionTimers.set(cid, { running: false, startedAt: null, elapsedMs: 0 });
  }
  return sessionTimers.get(cid);
}

/**
 * Parse a dice expression like "2d6+3" or "d20" or "4d6-1".
 * Returns { result, breakdown } or throws on invalid input.
 */
function parseDice(expression) {
  const expr = expression.trim().toLowerCase();
  // Allow: NdM, NdM+K, NdM-K, dM, etc.
  const re = /^(\d*)d(\d+)([+-]\d+)?$/;
  const m = expr.match(re);
  if (!m) throw new Error(`Invalid dice expression: "${expression}"`);
  const count = parseInt(m[1] || '1', 10);
  const sides = parseInt(m[2], 10);
  const modifier = m[3] ? parseInt(m[3], 10) : 0;
  if (count < 1 || count > 100) throw new Error('Dice count must be 1–100.');
  if (sides < 2 || sides > 1000) throw new Error('Dice sides must be 2–1000.');

  const rolls = [];
  for (let i = 0; i < count; i++) {
    rolls.push(Math.floor(Math.random() * sides) + 1);
  }
  const sum = rolls.reduce((a, b) => a + b, 0);
  const result = sum + modifier;
  const breakdown = modifier !== 0
    ? `[${rolls.join(', ')}]${modifier > 0 ? '+' : ''}${modifier} = ${result}`
    : `[${rolls.join(', ')}] = ${result}`;

  return { result, breakdown, rolls, sum, modifier };
}

function registerSocketHandlers(io, socket) {
  // ── join ──────────────────────────────────────────────────────────────────
  socket.on('join', ({ name, wantsDM, campaignId }) => {
    if (!name || typeof name !== 'string') {
      socket.emit('error', { message: 'A display name is required.' });
      return;
    }
    if (!campaignId || typeof campaignId !== 'string') {
      socket.emit('error', { message: 'A campaign ID is required.' });
      return;
    }
    // Verify campaign exists
    const campaign = campaignStore.get(campaignId);
    if (!campaign) {
      socket.emit('error', { message: 'Campaign not found.' });
      return;
    }

    const cleanName = name.trim().slice(0, 32);
    const g = getGameState(campaignId);
    const result = g.addPlayer(socket.id, cleanName, !!wantsDM);
    if (!result.ok) {
      socket.emit('error', { message: result.reason });
      return;
    }

    // Join the Socket.io room for this campaign
    socket.join(campaignId);
    socket._campaignId = campaignId;

    // Send full state snapshot to the new joiner
    socket.emit('state_init', { ...g.getStateSnapshot(socket.id), campaignId, campaignName: campaign.name });
    // Send current timer state to the new joiner
    socket.emit('timer_sync', getTimer(campaignId));
    // Broadcast updated player list to everyone in this campaign
    const allPlayers = g.getPublicPlayers();
    console.log(`[join] ${cleanName} → campaign ${campaignId.slice(0,8)}. Players: ${allPlayers.length}`);
    io.to(campaignId).emit('players_update', allPlayers);

    campaignStore.touch(campaignId);
  });

  // Helper: get game state for the socket's current campaign (if joined)
  function gs() {
    return socket._campaignId ? getGameState(socket._campaignId) : null;
  }
  function room() {
    return socket._campaignId || null;
  }

  // ── token_add ─────────────────────────────────────────────────────────────
  socket.on('token_add', ({ label, x, y, image, hp, ac, size }) => {
    const g = gs(); if (!g) return;
    const player = g.state.players[socket.id];
    if (!player) return;
    const token = g.addToken(socket.id, label || player.name, x ?? 0, y ?? 0, image, hp, ac);
    token.size = Math.max(1, Math.min(3, parseInt(size) || 1));
    token.conditions = [];
    io.to(room()).emit('token_update', { action: 'add', token });
    scheduleSave(room());

    if (g.state.combat.active) {
      g.state.combat.order.push({
        tokenId: token.id, name: token.label,
        initiative: 0, hp: token.hp ?? 0, maxHp: token.maxHp ?? 0, ac: token.ac ?? 0
      });
      io.to(room()).emit('combat_update', g.getCombatState());
    }
  });

  // ── token_move ────────────────────────────────────────────────────────────
  socket.on('token_move', ({ tokenId, x, y }) => {
    if (!moveLimit.check(socket.id)) return;
    const g = gs(); if (!g) return;
    const token = g.state.tokens[tokenId];
    if (!token) return;
    if (g.state.dm !== socket.id && token.ownerId !== socket.id) return;
    const cx = Math.max(0, Math.min(59, Math.floor(Number(x) || 0)));
    const cy = Math.max(0, Math.min(39, Math.floor(Number(y) || 0)));
    g.moveToken(tokenId, cx, cy);
    io.to(room()).emit('token_update', { action: 'move', token: { id: tokenId, x: cx, y: cy } });
    scheduleSave(room());
  });

  // ── token_remove ──────────────────────────────────────────────────────────
  socket.on('token_remove', ({ tokenId }) => {
    if (!generalLimit.check(socket.id)) return;
    const g = gs(); if (!g) return;
    const token = g.state.tokens[tokenId];
    if (!token) return;
    if (g.state.dm !== socket.id && token.ownerId !== socket.id) return;
    g.removeToken(tokenId);
    io.to(room()).emit('token_update', { action: 'remove', tokenId });
    scheduleSave(room());
  });

  // ── token_visibility (DM only) ────────────────────────────────────────────
  socket.on('token_visibility', ({ tokenId, visible }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    if (!generalLimit.check(socket.id)) return;
    g.setTokenVisibility(tokenId, !!visible);
    const token = g.state.tokens[tokenId];
    if (!token) return;
    socket.emit('token_update', { action: 'visibility', token });
    if (!token.visible) {
      socket.to(room()).emit('token_update', { action: 'remove', tokenId });
    } else {
      socket.to(room()).emit('token_update', { action: 'add', token });
    }
    scheduleSave(room());
  });

  // ── token_resize (DM only) ───────────────────────────────────────────────
  socket.on('token_resize', ({ tokenId, size }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    const token = g.state.tokens[tokenId];
    if (!token) return;
    token.size = Math.max(1, Math.min(3, parseInt(size) || 1));
    io.to(room()).emit('token_update', { action: 'add', token });
    scheduleSave(room());
  });

  // ── token_status (set conditions) ────────────────────────────────────────
  socket.on('token_status', ({ tokenId, conditions }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    const token = g.state.tokens[tokenId];
    if (!token) return;
    if (!Array.isArray(conditions)) return;
    const VALID = ['blinded','charmed','deafened','frightened','grappled',
      'incapacitated','invisible','paralyzed','petrified','poisoned',
      'prone','restrained','stunned','unconscious','exhausted'];
    token.conditions = conditions.filter(c => VALID.includes(c)).slice(0, 14);
    io.to(room()).emit('token_update', { action: 'status', token: { id: tokenId, conditions: token.conditions } });
    scheduleSave(room());
  });

  // ── fog_rect (DM only) — fill/clear a rectangular region ─────────────────
  socket.on('fog_rect', ({ col1, row1, col2, row2, hidden }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    const c1 = Math.floor(Number(col1) || 0);
    const r1 = Math.floor(Number(row1) || 0);
    const c2 = Math.floor(Number(col2) || 0);
    const r2 = Math.floor(Number(row2) || 0);
    const h  = Boolean(hidden);
    g.setFogRect(c1, r1, c2, r2, h);
    io.to(room()).emit('fog_update', { action: 'rect', col1: c1, row1: r1, col2: c2, row2: r2, hidden: h, fog: g.getFogArray() });
    scheduleSave(room());
  });

  // ── fog_toggle (DM only) ──────────────────────────────────────────────────
  socket.on('fog_toggle', ({ col, row }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    if (!fogLimit.check(socket.id)) return;
    const c = Math.floor(Number(col) || 0);
    const r = Math.floor(Number(row) || 0);
    const hidden = g.toggleFog(c, r);
    io.to(room()).emit('fog_update', { action: 'toggle', col: c, row: r, hidden, fog: g.getFogArray() });
    scheduleSave(room());
  });

  // ── fog_clear (DM only) ───────────────────────────────────────────────────
  socket.on('fog_clear', () => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    g.clearFog();
    io.to(room()).emit('fog_update', { action: 'clear', fog: [] });
    scheduleSave(room());
  });

  // ── map_set (DM only) ─────────────────────────────────────────────────────
  socket.on('map_set', ({ url }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    if (typeof url !== 'string' || !url.startsWith('/maps/')) return;
    g.setMap(url);
    // Save to map library
    const cid = room();
    if (cid) campaignStore.saveMap(cid, url);
    io.to(room()).emit('map_update', { url });
    scheduleSave(room());
  });

  // ── dice_roll ─────────────────────────────────────────────────────────────
  socket.on('dice_roll', ({ expression, label }) => {
    if (!rollLimit.check(socket.id)) return;
    const g = gs(); if (!g) return;
    const player = g.state.players[socket.id];
    if (!player) return;
    if (typeof expression !== 'string' || expression.length > 64) return;
    let parsed;
    try {
      parsed = parseDice(expression);
    } catch (e) {
      socket.emit('error', { message: e.message });
      return;
    }
    const entry = {
      player: player.name, expression,
      label: label ? String(label).slice(0, 64) : undefined,
      result: parsed.result, breakdown: parsed.breakdown,
      ts: Date.now()
    };
    g.appendRoll(entry);
    io.to(room()).emit('dice_result', entry);
    scheduleSave(room());
  });

  // ── request_roll (DM → all players) ─────────────────────────────────────
  socket.on('request_roll', ({ rollType, description }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    if (!generalLimit.check(socket.id)) return;
    if (typeof rollType !== 'string' || rollType.length > 64) return;
    socket.to(room()).emit('roll_request', {
      rollType: rollType.slice(0, 64),
      description: description ? String(description).slice(0, 128) : '',
      ts: Date.now()
    });
  });

  // ── chat_message ──────────────────────────────────────────────────────────
  socket.on('chat_message', ({ text, toSocketId }) => {
    if (!generalLimit.check(socket.id)) return;
    const g = gs(); if (!g) return;
    const player = g.state.players[socket.id];
    if (!player) return;
    if (typeof text !== 'string' || text.trim() === '') return;
    const msg = {
      from: player.name,
      fromId: socket.id,
      text: text.slice(0, 500),
      whisper: !!toSocketId,
      ts: Date.now()
    };
    if (toSocketId && typeof toSocketId === 'string') {
      // Whisper — only sender + recipient see it
      socket.emit('chat_message', msg);
      const targetSock = io.sockets.sockets.get(toSocketId);
      if (targetSock) targetSock.emit('chat_message', msg);
    } else {
      io.to(room()).emit('chat_message', msg);
    }
  });

  // ── map_ping (DM only) ────────────────────────────────────────────────────
  socket.on('map_ping', ({ col, row, label }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    if (!generalLimit.check(socket.id)) return;
    io.to(room()).emit('map_ping', {
      col: Math.floor(Number(col) || 0),
      row: Math.floor(Number(row) || 0),
      label: label ? String(label).slice(0, 32) : '',
      ts: Date.now()
    });
  });

  // ── aoe_show ──────────────────────────────────────────────────────────────
  socket.on('aoe_show', ({ shape, col, row, col2, row2, radius, color }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    if (!generalLimit.check(socket.id)) return;
    const SHAPES = ['circle', 'cone', 'line', 'square'];
    if (!SHAPES.includes(shape)) return;
    io.to(room()).emit('aoe_show', {
      shape, col: Number(col)||0, row: Number(row)||0,
      col2: Number(col2)||0, row2: Number(row2)||0,
      radius: Math.min(20, Math.max(1, parseInt(radius)||3)),
      color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#ff000055',
      ts: Date.now()
    });
  });

  socket.on('aoe_clear', () => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    io.to(room()).emit('aoe_clear');
  });

  // ── token_hp_sync (player syncs char HP to their token) ───────────────────
  socket.on('token_hp_sync', ({ hp, maxHp }) => {
    const g = gs(); if (!g) return;
    const player = g.state.players[socket.id];
    if (!player) return;
    const token = Object.values(g.state.tokens).find(t => t.ownerId === socket.id);
    if (!token) return;
    token.hp    = Math.max(0, parseInt(hp) || 0);
    token.maxHp = Math.max(1, parseInt(maxHp) || 1);
    io.to(room()).emit('token_update', { action: 'hp', token: { id: token.id, hp: token.hp, maxHp: token.maxHp } });
    scheduleSave(room());
  });

  // ── combat_start (DM only) ────────────────────────────────────────────────
  socket.on('combat_start', ({ entries }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    if (!generalLimit.check(socket.id)) return;
    if (!Array.isArray(entries)) return;
    g.startCombat(entries);
    io.to(room()).emit('combat_update', g.getCombatState());
    scheduleSave(room());
  });

  // ── combat_end (DM only) ──────────────────────────────────────────────────
  socket.on('combat_end', () => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    g.endCombat();
    io.to(room()).emit('combat_update', g.getCombatState());
    scheduleSave(room());
  });

  // ── combat_next_turn (DM only) ────────────────────────────────────────────
  socket.on('combat_next_turn', () => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    g.nextTurn();
    io.to(room()).emit('combat_update', g.getCombatState());
  });

  // ── initiative_set (DM only) ──────────────────────────────────────────────
  socket.on('initiative_set', ({ tokenId, initiative }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    g.setInitiative(tokenId, initiative);
    io.to(room()).emit('combat_update', g.getCombatState());
  });

  // ── hp_change (DM only) ───────────────────────────────────────────────────
  socket.on('hp_change', ({ tokenId, delta }) => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    if (!generalLimit.check(socket.id)) return;
    const entry = g.changeHP(tokenId, delta);
    if (!entry) return;
    io.to(room()).emit('combat_update', g.getCombatState());
    const token = g.state.tokens[tokenId];
    if (token) io.to(room()).emit('token_update', { action: 'hp', token: { id: tokenId, hp: token.hp, maxHp: token.maxHp } });
    scheduleSave(room());
  });

  // ── timer_start (DM only) ─────────────────────────────────────────────────
  socket.on('timer_start', () => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    const cid = room();
    const t = getTimer(cid);
    if (!t.running) {
      t.running = true;
      t.startedAt = Date.now() - t.elapsedMs;
      io.to(cid).emit('timer_sync', t);
    }
  });

  // ── timer_stop (DM only) ──────────────────────────────────────────────────
  socket.on('timer_stop', () => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    const cid = room();
    const t = getTimer(cid);
    if (t.running) {
      t.elapsedMs = Date.now() - t.startedAt;
      t.running = false;
      t.startedAt = null;
      io.to(cid).emit('timer_sync', t);
    }
  });

  // ── timer_reset (DM only) ─────────────────────────────────────────────────
  socket.on('timer_reset', () => {
    const g = gs(); if (!g) return;
    if (g.state.dm !== socket.id) return;
    const cid = room();
    const t = getTimer(cid);
    t.running = false;
    t.startedAt = null;
    t.elapsedMs = 0;
    io.to(cid).emit('timer_sync', t);
  });

  // ── disconnect ────────────────────────────────────────────────────────────
  socket.on('disconnect', () => {
    const cid = socket._campaignId;
    if (cid) {
      const g = getGameState(cid);
      g.removePlayer(socket.id);
      io.to(cid).emit('players_update', g.getPublicPlayers());
      // Clean up in-memory state if campaign is now empty
      if (Object.keys(g.state.players).length === 0) {
        deleteGameState(cid);
      }
    }
    moveLimit.remove(socket.id);
    rollLimit.remove(socket.id);
    fogLimit.remove(socket.id);
    generalLimit.remove(socket.id);
  });
}

module.exports = { registerSocketHandlers };
