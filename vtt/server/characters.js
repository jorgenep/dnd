'use strict';

const fs   = require('fs');
const path = require('path');

const CHARS_DIR = path.join(__dirname, '..', 'data', 'characters');

// Ensure a user's directory exists and return its path
function userDir(userId) {
  const dir = path.join(CHARS_DIR, userId);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Convert a character name to a safe filename
function safeName(name) {
  return String(name).trim().toLowerCase()
    .replace(/[^a-z0-9 '_-]/gi, '_')
    .replace(/\s+/g, '_')
    .slice(0, 64);
}

function charPath(userId, name) {
  return path.join(userDir(userId), safeName(name) + '.json');
}

// Return all characters for a user
function readAll(userId) {
  const dir = userDir(userId);
  try {
    return fs.readdirSync(dir)
      .filter(f => f.endsWith('.json'))
      .map(f => {
        try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
        catch { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  } catch {
    return [];
  }
}

// Find a specific character by name
function findByName(userId, name) {
  try {
    return JSON.parse(fs.readFileSync(charPath(userId, name), 'utf8'));
  } catch {
    return null;
  }
}

// Save (create or update) a character; returns the saved object
function save(userId, character) {
  const data = { ...character, userId, updatedAt: new Date().toISOString() };
  fs.writeFileSync(charPath(userId, character.name), JSON.stringify(data, null, 2), 'utf8');
  return data;
}

// Delete a character by name; returns true if it existed
function remove(userId, name) {
  try { fs.unlinkSync(charPath(userId, name)); return true; }
  catch { return false; }
}

module.exports = { readAll, findByName, save, remove };

