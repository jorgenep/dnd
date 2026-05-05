'use strict';

const { createGameState } = require('./gameState');
const store = require('./campaignStore');

// Map of campaignId -> gameState instance (in-memory)
const instances = new Map();
// Debounce timers for save
const saveTimers = new Map();

/**
 * Get (or lazily create + restore) the game state for a campaign.
 */
function getGameState(campaignId) {
  if (!instances.has(campaignId)) {
    const gs = createGameState();
    store.loadVttState(campaignId, gs);
    instances.set(campaignId, gs);
  }
  return instances.get(campaignId);
}

/**
 * Schedule a debounced persist of the game state (500ms delay).
 * Call after any mutating event so state survives server restarts.
 */
function scheduleSave(campaignId) {
  if (saveTimers.has(campaignId)) clearTimeout(saveTimers.get(campaignId));
  const t = setTimeout(() => {
    const gs = instances.get(campaignId);
    if (gs) store.saveVttState(campaignId, gs);
    saveTimers.delete(campaignId);
  }, 500);
  saveTimers.set(campaignId, t);
}

/** Remove a campaign's in-memory state when all players leave. */
function deleteGameState(campaignId) {
  // Save one last time before evicting
  const gs = instances.get(campaignId);
  if (gs) store.saveVttState(campaignId, gs);
  if (saveTimers.has(campaignId)) {
    clearTimeout(saveTimers.get(campaignId));
    saveTimers.delete(campaignId);
  }
  instances.delete(campaignId);
}

function activeCount() { return instances.size; }

module.exports = { getGameState, scheduleSave, deleteGameState, activeCount };
