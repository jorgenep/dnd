'use strict';

const express = require('express');
const router  = express.Router();
const { requireAuth } = require('./auth');
const campaignStore   = require('../campaignStore');
const { getGameState } = require('../campaignStateManager');

router.use(requireAuth);

// ── List user's campaigns ──────────────────────────────────────────────────
router.get('/', (req, res) => {
  res.json(campaignStore.listForUser(req.session.userId));
});

// ── Create campaign ────────────────────────────────────────────────────────
router.post('/', (req, res) => {
  const { name, description } = req.body;
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Campaign name is required.' });
  }
  const campaign = campaignStore.create(req.session.userId, name, description || '');
  res.status(201).json(campaign);
});

// ── Get a single campaign ──────────────────────────────────────────────────
router.get('/:id', (req, res) => {
  const c = campaignStore.get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Campaign not found.' });
  res.json(c);
});

// ── Join a campaign by ID (add self as member) ─────────────────────────────
router.post('/:id/join', (req, res) => {
  const c = campaignStore.addMember(req.params.id, req.session.userId);
  if (!c) return res.status(404).json({ error: 'Campaign not found.' });
  res.json(c);
});

// ── DM Notes (GET/PUT) ────────────────────────────────────────────────────
router.get('/:id/notes', (req, res) => {
  const c = campaignStore.get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Campaign not found.' });
  if (c.createdBy !== req.session.userId) return res.status(403).json({ error: 'DM only.' });
  res.json({ notes: campaignStore.loadNotes(req.params.id) });
});

router.put('/:id/notes', (req, res) => {
  const c = campaignStore.get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Campaign not found.' });
  if (c.createdBy !== req.session.userId) return res.status(403).json({ error: 'DM only.' });
  const text = typeof req.body.notes === 'string' ? req.body.notes : '';
  campaignStore.saveNotes(req.params.id, text);
  res.json({ ok: true });
});

// ── Map Library (GET/POST/DELETE) ─────────────────────────────────────────
router.get('/:id/maps', (req, res) => {
  const c = campaignStore.get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Campaign not found.' });
  res.json(campaignStore.loadMaps(req.params.id));
});

router.post('/:id/maps', (req, res) => {
  const c = campaignStore.get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Campaign not found.' });
  if (c.createdBy !== req.session.userId) return res.status(403).json({ error: 'DM only.' });
  const { url, name } = req.body;
  if (typeof url !== 'string' || !url.startsWith('/maps/')) return res.status(400).json({ error: 'Invalid map URL.' });
  campaignStore.saveMap(req.params.id, url, name || '');
  res.json(campaignStore.loadMaps(req.params.id));
});

router.delete('/:id/maps', (req, res) => {
  const c = campaignStore.get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Campaign not found.' });
  if (c.createdBy !== req.session.userId) return res.status(403).json({ error: 'DM only.' });
  const { url } = req.body;
  if (typeof url !== 'string') return res.status(400).json({ error: 'Invalid.' });
  campaignStore.deleteMap(req.params.id, url);
  res.json({ ok: true });
});

// ── Leave a campaign (remove self from members) ────────────────────────────
router.delete('/:id/leave', (req, res) => {
  const c = campaignStore.get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Campaign not found.' });
  if (c.createdBy === req.session.userId) {
    return res.status(400).json({ error: 'The creator cannot leave. Delete the campaign instead.' });
  }
  if (!Array.isArray(c.members) || !c.members.includes(req.session.userId)) {
    return res.status(400).json({ error: 'You are not a member of this campaign.' });
  }
  campaignStore.removeMember(req.params.id, req.session.userId);
  res.json({ ok: true });
});

// ── Export campaign (metadata + VTT state + notes) ────────────────────────
router.get('/:id/export', (req, res) => {
  const c = campaignStore.get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Campaign not found.' });
  if (c.createdBy !== req.session.userId) return res.status(403).json({ error: 'DM only.' });
  const gs = getGameState(req.params.id);
  const tokens = Object.values(gs.state.tokens);
  const fog    = Array.from(gs.state.fog);
  const exportData = {
    campaign: c,
    vttState: {
      tokens, fog,
      mapImage:  gs.state.mapImage,
      combat:    gs.getCombatState(),
      rollLog:   gs.state.rollLog
    },
    notes: campaignStore.loadNotes(req.params.id),
    maps:  campaignStore.loadMaps(req.params.id),
    exportedAt: new Date().toISOString()
  };
  res.setHeader('Content-Disposition', `attachment; filename="campaign-${req.params.id.slice(0,8)}.json"`);
  res.json(exportData);
});

module.exports = router;
