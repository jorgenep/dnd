'use strict';

const fs   = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const CAMPAIGNS_DIR = path.join(__dirname, '..', 'data', 'campaigns');
fs.mkdirSync(CAMPAIGNS_DIR, { recursive: true });

function _file(id) {
  return path.join(CAMPAIGNS_DIR, `${id}.json`);
}
function _stateFile(id) {
  return path.join(CAMPAIGNS_DIR, `${id}.state.json`);
}
function _notesFile(id) {
  return path.join(CAMPAIGNS_DIR, `${id}.notes.txt`);
}
function _mapsFile(id) {
  return path.join(CAMPAIGNS_DIR, `${id}.maps.json`);
}

function _read(id) {
  try {
    return JSON.parse(fs.readFileSync(_file(id), 'utf8'));
  } catch {
    return null;
  }
}

function _write(campaign) {
  fs.writeFileSync(_file(campaign.id), JSON.stringify(campaign, null, 2));
}

/** List all campaigns the user created or has joined. */
function listForUser(userId) {
  try {
    return fs.readdirSync(CAMPAIGNS_DIR)
      .filter(f => f.endsWith('.json') && !f.includes('.state') && !f.includes('.maps'))
      .map(f => {
        try { return JSON.parse(fs.readFileSync(path.join(CAMPAIGNS_DIR, f), 'utf8')); }
        catch { return null; }
      })
      .filter(c => c && (c.createdBy === userId || (Array.isArray(c.members) && c.members.includes(userId))))
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  } catch {
    return [];
  }
}

/** Create a new campaign owned by userId. */
function create(userId, name, description) {
  const id = uuidv4();
  const now = new Date().toISOString();
  const campaign = {
    id,
    name:        name.trim().slice(0, 64),
    description: (description || '').trim().slice(0, 256),
    createdBy:   userId,
    createdAt:   now,
    updatedAt:   now,
    members:     [userId]
  };
  _write(campaign);
  return campaign;
}

/** Get a campaign by id, or null if not found. */
function get(id) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return _read(id);
}

/** Add userId as a member of campaign id. Returns updated campaign or null. */
function addMember(id, userId) {
  const c = get(id);
  if (!c) return null;
  if (!c.members.includes(userId)) {
    c.members.push(userId);
    c.updatedAt = new Date().toISOString();
    _write(c);
  }
  return c;
}

/** Remove userId from campaign members. Returns updated campaign or null. */
function removeMember(id, userId) {
  const c = get(id);
  if (!c) return null;
  c.members = c.members.filter(uid => uid !== userId);
  c.updatedAt = new Date().toISOString();
  _write(c);
  return c;
}

/** Update the campaign's updatedAt timestamp. */
function touch(id) {
  const c = get(id);
  if (!c) return;
  c.updatedAt = new Date().toISOString();
  _write(c);
}

// ── Persistent VTT state ──────────────────────────────────────────────────

/**
 * Serialize a gameState instance to disk (debounced by caller).
 * Fog is a Set — convert to array for JSON.
 */
function saveVttState(id, gs) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  try {
    const snap = {
      tokens:   Object.values(gs.state.tokens),
      fog:      Array.from(gs.state.fog),
      mapImage: gs.state.mapImage,
      maps:     loadMaps(id),
      combat:   gs.getCombatState(),
      rollLog:  gs.state.rollLog
    };
    fs.writeFileSync(_stateFile(id), JSON.stringify(snap));
  } catch (e) {
    console.error('[saveVttState]', e.message);
  }
}

/** Restore a saved VTT state into a fresh gameState instance. */
function loadVttState(id, gs) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  try {
    const raw = fs.readFileSync(_stateFile(id), 'utf8');
    const snap = JSON.parse(raw);
    // Restore tokens
    for (const t of (snap.tokens || [])) {
      gs.state.tokens[t.id] = t;
    }
    // Restore fog
    for (const k of (snap.fog || [])) {
      gs.state.fog.add(k);
    }
    if (snap.mapImage) gs.state.mapImage = snap.mapImage;
    if (snap.combat)   gs.state.combat   = snap.combat;
    if (snap.rollLog)  gs.state.rollLog  = snap.rollLog;
  } catch {
    // No saved state yet — fresh campaign
  }
}

// ── DM Notes ──────────────────────────────────────────────────────────────

function loadNotes(id) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return '';
  try { return fs.readFileSync(_notesFile(id), 'utf8'); }
  catch { return ''; }
}

function saveNotes(id, text) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  fs.writeFileSync(_notesFile(id), String(text).slice(0, 100000));
}

// ── Map Library ───────────────────────────────────────────────────────────

function loadMaps(id) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return [];
  try { return JSON.parse(fs.readFileSync(_mapsFile(id), 'utf8')); }
  catch { return []; }
}

function saveMap(id, url, name) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const maps = loadMaps(id);
  if (!maps.find(m => m.url === url)) {
    maps.push({ url, name: (name || url.split('/').pop()).slice(0, 64), addedAt: new Date().toISOString() });
    fs.writeFileSync(_mapsFile(id), JSON.stringify(maps));
  }
}

function deleteMap(id, url) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const maps = loadMaps(id).filter(m => m.url !== url);
  fs.writeFileSync(_mapsFile(id), JSON.stringify(maps));
}

module.exports = {
  listForUser, create, get, addMember, removeMember, touch,
  saveVttState, loadVttState,
  loadNotes, saveNotes,
  loadMaps, saveMap, deleteMap
};
