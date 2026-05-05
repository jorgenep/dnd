'use strict';

const router = require('express').Router();
const charDb = require('../characters');
const { requireAuth } = require('./auth');

// All character routes require authentication
router.use(requireAuth);

// Larger body limit for full character sheets (spells, equipment, notes etc.)
router.use(require('express').json({ limit: '512kb' }));

// Validate the character name field only (other fields are free-form rich data)
const NAME_RE = /^[\p{L}\p{M}0-9 ''-]{1,64}$/u;

function validateName(name) {
  const s = String(name || '').trim();
  if (!s || !NAME_RE.test(s)) {
    return 'Character name is required and must be 1-64 characters (letters, numbers, spaces, apostrophes, hyphens).';
  }
  return null;
}

// GET /api/characters — list all characters for this account (summaries)
router.get('/', (req, res) => {
  const chars = charDb.readAll(req.session.userId);
  res.json(chars.map(c => ({
    name:  c.name,
    class: c.class || '',
    race:  c.race  || '',
    level: c.level || 1
  })));
});

// GET /api/characters/:name — full character sheet
router.get('/:name', (req, res) => {
  const name = req.params.name?.trim();
  if (!name || name.length > 64) return res.status(400).json({ error: 'Name required (max 64 chars).' });
  const character = charDb.findByName(req.session.userId, name);
  if (!character) return res.status(404).json({ error: 'Character not found.' });
  res.json(character);
});

// POST /api/characters — create or update a full character sheet
router.post('/', (req, res) => {
  const body = req.body || {};
  const err = validateName(body.name);
  if (err) return res.status(400).json({ error: err });
  const saved = charDb.save(req.session.userId, body);
  res.json(saved);
});

// DELETE /api/characters/:name
router.delete('/:name', (req, res) => {
  const name = req.params.name?.trim();
  if (!name) return res.status(400).json({ error: 'Name required.' });
  charDb.remove(req.session.userId, name);
  res.json({ ok: true });
});

module.exports = router;

