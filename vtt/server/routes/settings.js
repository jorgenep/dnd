'use strict';

const express = require('express');
const path    = require('path');
const fs      = require('fs');
const { requireAuth } = require('./auth');
const { updatePassword } = require('../auth');

const router = express.Router();

router.use(requireAuth);
router.use(express.json({ limit: '16kb' }));

const SETTINGS_DIR = path.join(__dirname, '../../data/settings');
if (!fs.existsSync(SETTINGS_DIR)) fs.mkdirSync(SETTINGS_DIR, { recursive: true });

const BG_STYLES = ['default', 'midnight', 'slate', 'forest'];
const HEX_RE    = /^#[0-9a-fA-F]{6}$/;

function settingsPath(userId) {
  return path.join(SETTINGS_DIR, `${userId}.json`);
}

function defaultSettings() {
  return { displayName: '', ui: { accentColor: '#c9a84c', bgStyle: 'default', fontSize: 14 } };
}

function readSettings(userId) {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(userId), 'utf8'));
    // Merge with defaults in case new fields were added
    const def = defaultSettings();
    return { ...def, ...raw, ui: { ...def.ui, ...(raw.ui || {}) } };
  } catch {
    return defaultSettings();
  }
}

function writeSettings(userId, s) {
  fs.writeFileSync(settingsPath(userId), JSON.stringify(s, null, 2), 'utf8');
}

// GET /api/settings
router.get('/', (req, res) => {
  res.json(readSettings(req.session.userId));
});

// PUT /api/settings/ui
router.put('/ui', (req, res) => {
  const { accentColor, bgStyle, fontSize } = req.body;
  const s = readSettings(req.session.userId);

  if (accentColor !== undefined) {
    if (!HEX_RE.test(accentColor)) return res.status(400).json({ error: 'Invalid accent color.' });
    s.ui.accentColor = accentColor;
  }
  if (bgStyle !== undefined) {
    if (!BG_STYLES.includes(bgStyle)) return res.status(400).json({ error: 'Invalid background style.' });
    s.ui.bgStyle = bgStyle;
  }
  if (fontSize !== undefined) {
    const sz = parseInt(fontSize, 10);
    if (isNaN(sz) || sz < 12 || sz > 20) return res.status(400).json({ error: 'Font size must be 12-20.' });
    s.ui.fontSize = sz;
  }

  writeSettings(req.session.userId, s);
  res.json({ ok: true, ui: s.ui });
});

// PUT /api/settings/profile
router.put('/profile', (req, res) => {
  const { displayName } = req.body;
  const s = readSettings(req.session.userId);

  if (displayName !== undefined) {
    s.displayName = String(displayName).trim().slice(0, 32);
  }

  writeSettings(req.session.userId, s);
  res.json({ ok: true, displayName: s.displayName });
});

// PUT /api/settings/password
router.put('/password', async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'All fields required.' });
  }
  try {
    await updatePassword(req.session.userId, currentPassword, newPassword);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

module.exports = router;
