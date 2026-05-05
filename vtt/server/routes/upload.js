'use strict';

const router = require('express').Router();
const path = require('path');
const multer = require('multer');
const { parseCharacterPDF } = require('../pdfParser');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');

// ── Multer storage configs ─────────────────────────────────────────────────

function makeStorage(subdir) {
  return multer.diskStorage({
    destination: path.join(DATA_DIR, subdir),
    filename: (_req, file, cb) => {
      // Sanitize: keep only alphanumerics, dots, dashes, underscores
      const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}-${safe}`);
    }
  });
}

const mapUpload = multer({
  storage: makeStorage('maps'),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only image files are accepted for maps.'));
    }
    cb(null, true);
  }
});

const pdfUpload = multer({
  storage: makeStorage('pdfs'),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== 'application/pdf') {
      return cb(new Error('Only PDF files are accepted for character sheets.'));
    }
    cb(null, true);
  }
});

const tokenUpload = multer({
  storage: makeStorage('tokens'),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only image files are accepted for tokens.'));
    }
    cb(null, true);
  }
});

// ── Routes ─────────────────────────────────────────────────────────────────

router.post('/map', mapUpload.single('map'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
  const url = `/maps/${req.file.filename}`;
  res.json({ url });
});

router.post('/pdf', pdfUpload.single('pdf'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
  const result = await parseCharacterPDF(req.file.path);
  res.json(result);
});

router.post('/token', tokenUpload.single('token'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
  const url = `/tokens/${req.file.filename}`;
  res.json({ url });
});

// ── Error handler for multer validation ────────────────────────────────────
router.use((err, _req, res, _next) => {
  res.status(400).json({ error: err.message });
});

module.exports = router;
