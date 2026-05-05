'use strict';

require('dotenv').config();

const http    = require('http');
const path    = require('path');
const express = require('express');
const helmet  = require('helmet');
const morgan  = require('morgan');
const session = require('express-session');
const FileStore = require('session-file-store')(session);
const { Server } = require('socket.io');
const { registerSocketHandlers } = require('./socket');

const PORT = parseInt(process.env.PORT || '3000', 10);

const app = express();

// ── Security Headers ───────────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false, hsts: false }));

// ── Request Logging ────────────────────────────────────────────────────────
app.use(morgan('combined'));

// ── Body Parsing (with size limits) ───────────────────────────────────────
app.use(express.json({ limit: '64kb' }));
app.use(express.urlencoded({ extended: false, limit: '64kb' }));

// ── Sessions ───────────────────────────────────────────────────────────────
app.use(session({
  store:             new FileStore({ path: path.join(__dirname, '..', 'data', 'sessions'), ttl: 7 * 24 * 60 * 60, retries: 5, logFn: () => {} }),
  secret:            process.env.SESSION_SECRET || 'change-me-please',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure:   false,           // LAN HTTP; set true when behind HTTPS proxy
    maxAge:   7 * 24 * 60 * 60 * 1000   // 7 days
  }
}));

// ── Static Files ───────────────────────────────────────────────────────────
app.use('/maps',   express.static(path.join(__dirname, '..', 'data', 'maps')));
app.use('/tokens', express.static(path.join(__dirname, '..', 'data', 'tokens')));

// Build token injected into index.html asset URLs — changes on every restart
const BUILD_TOKEN = Date.now().toString(36);
const _fs = require('fs');
const _indexSrc = _fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
// Inject ?v=<token> onto every local JS and CSS asset URL
const _indexHtml = _indexSrc
  .replace(/(src|href)="(\/(?:js|css)\/[^"]+)"/g, `$1="$2?v=${BUILD_TOKEN}"`);

// Serve the cache-busted index.html BEFORE express.static can intercept it
app.get('/', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(_indexHtml);
});

app.use(express.static(path.join(__dirname, '..', 'public'), { etag: true, lastModified: true, maxAge: 0 }));

// ── API Routes ─────────────────────────────────────────────────────────────
app.use('/api/auth',       require('./routes/auth'));
app.use('/api/campaigns',  require('./routes/campaigns'));
app.use('/api/characters', require('./routes/characters'));
app.use('/api/settings',   require('./routes/settings'));
app.use('/api/upload',     require('./routes/upload'));

// ── Campaign Invite Link ───────────────────────────────────────────────────
// GET /join/:id  →  redirect to /?join=:id so frontend can auto-fill the code
app.get('/join/:id', (req, res) => {
  const store = require('./campaignStore');
  const id = req.params.id;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.redirect('/');
  const c = store.get(id);
  if (!c) return res.redirect('/?error=notfound');
  res.redirect(`/?join=${encodeURIComponent(id)}`);
});

// ── Debug Endpoint (development only) ─────────────────────────────────────
app.get('/api/debug/state/:campaignId', (req, res) => {
  const { getGameState } = require('./campaignStateManager');
  const gs = getGameState(req.params.campaignId);
  res.json({ players: gs.getPublicPlayers(), dm: gs.state.dm });
});

// ── Express Error Middleware ───────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  console.error('[HTTP error]', status, err.message);
  res.status(status).json({ error: err.message || 'Internal server error' });
});

// ── HTTP + Socket.io ───────────────────────────────────────────────────────
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

io.on('connection', socket => {
  registerSocketHandlers(io, socket);
});

// ── Global Process Error Handlers ─────────────────────────────────────────
process.on('uncaughtException', err => {
  console.error('[uncaughtException]', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

// ── Graceful Shutdown ──────────────────────────────────────────────────────
function gracefulShutdown(signal) {
  console.log(`[shutdown] ${signal} received — draining connections…`);
  // Stop accepting new connections; wait up to 10 s for in-flight requests
  server.close(() => {
    console.log('[shutdown] All connections closed. Exiting.');
    process.exit(0);
  });
  setTimeout(() => {
    console.error('[shutdown] Timeout — forcing exit.');
    process.exit(1);
  }, 10000).unref();
}
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT',  () => gracefulShutdown('SIGINT'));

// ── Start ──────────────────────────────────────────────────────────────────
server.listen(PORT, '0.0.0.0', () => {
  console.log(`D&D VTT listening on http://0.0.0.0:${PORT}`);
  console.log(`Open on this machine: http://localhost:${PORT}`);
});
