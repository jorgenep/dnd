'use strict';

/**
 * Per-campaign in-memory game state factory.
 * Call createGameState() to get an independent state instance per campaign.
 */

const { v4: uuidv4 } = require('uuid');

function createGameState() {
  const state = {
    dm: null,           // socket.id of the DM (locked once set)
    players: {},        // socketId -> { id, name, role, character }
    tokens: {},         // tokenId -> { id, x, y, label, color, image, ownerId, visible, hp, maxHp, ac }
    fog: new Set(),     // Set of "col,row" strings that are hidden
    mapImage: null,     // relative URL served from /maps/...
    combat: {
      active: false,
      order: [],        // [{ tokenId, name, initiative, hp, maxHp, ac }]
      currentTurn: 0
    },
    rollLog: []         // last 50 rolls
  };

  // ── Players ──────────────────────────────────────────────────────────────

  function addPlayer(socketId, name, isDM) {
    if (isDM && state.dm !== null) {
      return { ok: false, reason: 'A Dungeon Master is already connected.' };
    }
    const role = isDM ? 'dm' : 'player';
    if (isDM) state.dm = socketId;
    state.players[socketId] = { id: socketId, name, role, character: null, socketId };
    return { ok: true };
  }

  function removePlayer(socketId) {
    if (state.dm === socketId) state.dm = null;
    delete state.players[socketId];
  }

  function setCharacter(socketId, character) {
    if (state.players[socketId]) {
      state.players[socketId].character = character;
      return true;
    }
    return false;
  }

  function getPublicPlayers() {
    return Object.values(state.players).map(({ id, name, role, character, socketId }) => ({
      id,
      name,
      role,
      socketId: socketId || null,
      character: character
        ? { name: character.name, class: character.class, race: character.race, level: character.level, hp: character.hp, maxHp: character.maxHp, ac: character.ac }
        : null
    }));
  }

  // ── Tokens ────────────────────────────────────────────────────────────────

  const TOKEN_COLORS = ['#e74c3c','#3498db','#2ecc71','#f39c12','#9b59b6','#1abc9c','#e67e22','#e91e63'];
  let colorIdx = 0;

  function addToken(ownerId, label, x, y, image, hp, ac) {
    const id = uuidv4();
    const color = TOKEN_COLORS[colorIdx % TOKEN_COLORS.length];
    colorIdx++;
    state.tokens[id] = {
      id, x, y, label,
      color,
      image: image || null,
      ownerId,
      visible: true,
      hp: hp ?? null,
      maxHp: hp ?? null,
      ac: ac ?? null
    };
    return state.tokens[id];
  }

  function moveToken(tokenId, x, y) {
    if (!state.tokens[tokenId]) return false;
    state.tokens[tokenId].x = x;
    state.tokens[tokenId].y = y;
    return true;
  }

  function removeToken(tokenId) {
    delete state.tokens[tokenId];
  }

  function setTokenVisibility(tokenId, visible) {
    if (!state.tokens[tokenId]) return false;
    state.tokens[tokenId].visible = visible;
    return true;
  }

  function setTokenImage(tokenId, imageUrl) {
    if (!state.tokens[tokenId]) return false;
    state.tokens[tokenId].image = imageUrl;
    return true;
  }

  function getTokensForSocket(socketId) {
    const isDM = state.dm === socketId;
    return Object.values(state.tokens).filter(t => isDM || t.visible);
  }

  // ── Fog of War ────────────────────────────────────────────────────────────

  function toggleFog(col, row) {
    const key = `${col},${row}`;
    if (state.fog.has(key)) {
      state.fog.delete(key);
      return false;
    } else {
      state.fog.add(key);
      return true;
    }
  }

  function clearFog() {
    state.fog.clear();
  }

  // Fill or clear a rectangular region of fog
  function setFogRect(col1, row1, col2, row2, hidden) {
    const minC = Math.max(0, Math.min(col1, col2));
    const maxC = Math.min(29, Math.max(col1, col2));
    const minR = Math.max(0, Math.min(row1, row2));
    const maxR = Math.min(19, Math.max(row1, row2));
    for (let c = minC; c <= maxC; c++) {
      for (let r = minR; r <= maxR; r++) {
        const key = `${c},${r}`;
        if (hidden) state.fog.add(key);
        else state.fog.delete(key);
      }
    }
  }

  function getFogArray() {
    return Array.from(state.fog);
  }

  // ── Map ───────────────────────────────────────────────────────────────────

  function setMap(url) {
    state.mapImage = url;
  }

  // ── Dice Rolls ────────────────────────────────────────────────────────────

  function appendRoll(entry) {
    state.rollLog.unshift(entry);
    if (state.rollLog.length > 50) state.rollLog.length = 50;
  }

  // ── Combat ────────────────────────────────────────────────────────────────

  function startCombat(entries) {
    state.combat.active = true;
    state.combat.order = entries.slice().sort((a, b) => b.initiative - a.initiative);
    state.combat.currentTurn = 0;
  }

  function endCombat() {
    state.combat.active = false;
    state.combat.order = [];
    state.combat.currentTurn = 0;
  }

  function nextTurn() {
    if (!state.combat.active || state.combat.order.length === 0) return;
    state.combat.currentTurn = (state.combat.currentTurn + 1) % state.combat.order.length;
  }

  function setInitiative(tokenId, initiative) {
    const entry = state.combat.order.find(e => e.tokenId === tokenId);
    if (entry) {
      entry.initiative = initiative;
      state.combat.order.sort((a, b) => b.initiative - a.initiative);
      return true;
    }
    return false;
  }

  function changeHP(tokenId, delta) {
    const entry = state.combat.order.find(e => e.tokenId === tokenId);
    if (entry) {
      entry.hp = Math.max(0, Math.min(entry.maxHp, entry.hp + delta));
    }
    if (state.tokens[tokenId]) {
      state.tokens[tokenId].hp = Math.max(0, Math.min(state.tokens[tokenId].maxHp || Infinity, (state.tokens[tokenId].hp || 0) + delta));
    }
    return entry || null;
  }

  function getCombatState() {
    return {
      active: state.combat.active,
      order: state.combat.order,
      currentTurn: state.combat.currentTurn
    };
  }

  // ── Full State Snapshot ───────────────────────────────────────────────────

  function getStateSnapshot(socketId) {
    return {
      role: state.players[socketId]?.role ?? 'observer',
      players: getPublicPlayers(),
      tokens: getTokensForSocket(socketId),
      fog: getFogArray(),
      mapImage: state.mapImage,
      combat: getCombatState(),
      rollLog: state.rollLog
    };
  }

  return {
    state,
    addPlayer, removePlayer, setCharacter, getPublicPlayers,
    addToken, moveToken, removeToken, setTokenVisibility, setTokenImage, getTokensForSocket,
    toggleFog, clearFog, setFogRect, getFogArray,
    setMap,
    appendRoll,
    startCombat, endCombat, nextTurn, setInitiative, changeHP, getCombatState,
    getStateSnapshot
  };
}

module.exports = { createGameState };
