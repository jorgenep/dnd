'use strict';
/* global io */

// Condition abbreviation map for status dot labels
const CONDITION_ABBR = {
  blinded:'BL', charmed:'CH', deafened:'DE', frightened:'FR', grappled:'GR',
  incapacitated:'IN', invisible:'IV', paralyzed:'PA', petrified:'PE', poisoned:'PO',
  prone:'PR', restrained:'RE', stunned:'ST', unconscious:'UC', exhausted:'EX'
};
const CONDITION_COLOR = {
  blinded:'#888', charmed:'#e91e63', deafened:'#795548', frightened:'#9c27b0',
  grappled:'#ff9800', incapacitated:'#f44336', invisible:'#00bcd4', paralyzed:'#f44336',
  petrified:'#607d8b', poisoned:'#4caf50', prone:'#ff5722', restrained:'#ff9800',
  stunned:'#ffeb3b', unconscious:'#212121', exhausted:'#9e9e9e'
};

/**
 * VTTCanvas — manages the HTML5 canvas: grid, map, tokens, fog of war,
 *             AoE overlays, pings, and distance measurement.
 */
class VTTCanvas {
  constructor(canvasEl) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.gridSize = 50;          // px per cell
    this.cols = 30;
    this.rows = 20;
    this.mapImage = null;        // HTMLImageElement or null
    this.tokens = [];            // array of token objects from server
    this.fog = new Set();        // "col,row" strings
    this.isDM = false;
    this.imageCache = {};        // url -> HTMLImageElement

    // Drag state
    this._drag = null;           // { tokenId, offsetX, offsetY }
    this._pendingMove = null;

    // Fog edit mode (DM) — drag to paint/erase a fog rectangle
    this.fogEditMode = false;     // toggled by DM Controls button
    this._fogDrag = null;         // { startCol, startRow, endCol, endRow, hidden } | null

    // Hover state
    this._hoveredToken = null;    // token id or null

    // AoE overlay
    this._aoe = null;            // { shape, col, row, col2, row2, radius, color } | null

    // Ping animations: [{col, row, label, startTime}]
    this._pings = [];

    // Distance measure: { active, startX, startY, endX, endY }
    this._measure = null;

    // AoE draw mode (DM): 'circle'|'square'|'cone'|null
    this.aoeMode = null;
    this._aoeStart = null;

    this._resize();
    this._bindEvents();
    this._startRenderLoop();
  }

  // ── Setup ───────────────────────────────────────────────────────────────

  setGridSize(size) {
    this.gridSize = size;
    this._resize();
    this.render();
  }

  _resize() {
    this.canvas.width  = this.cols * this.gridSize;
    this.canvas.height = this.rows * this.gridSize;
  }

  _startRenderLoop() {
    // Only need to animate when pings/AoE are active
    const loop = () => {
      if (this._pings.length > 0) {
        // Expire old pings
        const now = Date.now();
        const prev = this._pings.length;
        this._pings = this._pings.filter(p => now - p.startTime < 3000);
        if (prev !== this._pings.length || this._pings.length > 0) this.render();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  _bindEvents() {
    this.canvas.addEventListener('mousedown', e => this._onMouseDown(e));
    this.canvas.addEventListener('mousemove', e => this._onMouseMove(e));
    this.canvas.addEventListener('mouseup',   e => this._onMouseUp(e));
    this.canvas.addEventListener('mouseleave', () => { this._hoveredToken = null; this._onMouseUp(null); });
    this.canvas.addEventListener('contextmenu', e => {
      if (this.fogEditMode && this.isDM) e.preventDefault();
    });
    // Touch support
    this.canvas.addEventListener('touchstart', e => {
      e.preventDefault();
      this._onMouseDown(this._touchToMouse(e));
    }, { passive: false });
    this.canvas.addEventListener('touchmove', e => {
      e.preventDefault();
      this._onMouseMove(this._touchToMouse(e));
    }, { passive: false });
    this.canvas.addEventListener('touchend', e => {
      this._onMouseUp(this._touchToMouse(e));
    });
  }

  _touchToMouse(e) {
    const t = e.touches[0] || e.changedTouches[0];
    const rect = this.canvas.getBoundingClientRect();
    return { clientX: t.clientX, clientY: t.clientY, offsetX: t.clientX - rect.left, offsetY: t.clientY - rect.top };
  }

  // ── Event Handlers ───────────────────────────────────────────────────────

  _canvasPos(e) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top)  * scaleY
    };
  }

  _posToGrid(x, y) {
    return {
      col: Math.floor(x / this.gridSize),
      row: Math.floor(y / this.gridSize)
    };
  }

  _onMouseDown(e) {
    const { x, y } = this._canvasPos(e);

    // Shift+click: start distance measure
    if (e.shiftKey) {
      this._measure = { active: true, startX: x, startY: y, endX: x, endY: y };
      return;
    }

    // AoE draw mode (DM)
    if (this.aoeMode && this.isDM) {
      const { col, row } = this._posToGrid(x, y);
      this._aoeStart = { col, row };
      return;
    }

    // Fog edit mode (DM) — right-click = erase, left-click = fill
    if (this.fogEditMode && this.isDM) {
      const { col, row } = this._posToGrid(x, y);
      const hidden = e.button !== 2; // right-click erases
      this._fogDrag = { startCol: col, startRow: row, endCol: col, endRow: row, hidden };
      return;
    }

    // Check if clicking on a token
    for (let i = this.tokens.length - 1; i >= 0; i--) {
      const t = this.tokens[i];
      const sz = (t.size || 1);
      const tx = t.x * this.gridSize + sz * this.gridSize / 2;
      const ty = t.y * this.gridSize + sz * this.gridSize / 2;
      const r  = this.gridSize * 0.4 * sz;
      const dx = x - tx, dy = y - ty;
      if (dx * dx + dy * dy <= r * r) {
        this._drag = { tokenId: t.id, offsetX: x - t.x * this.gridSize, offsetY: y - t.y * this.gridSize };
        return;
      }
    }
  }

  _onMouseMove(e) {
    const { x, y } = this._canvasPos(e);

    // Measure mode
    if (this._measure) {
      this._measure.endX = x;
      this._measure.endY = y;
      this.render();
      return;
    }

    // AoE preview
    if (this._aoeStart && this.aoeMode) {
      const { col, row } = this._posToGrid(x, y);
      this._aoePrev = { shape: this.aoeMode, col: this._aoeStart.col, row: this._aoeStart.row, col2: col, row2: row, radius: 3, color: '#ff000044' };
      this.render();
      return;
    }

    // Fog drag rectangle preview
    if (this._fogDrag) {
      const { col, row } = this._posToGrid(x, y);
      this._fogDrag.endCol = col;
      this._fogDrag.endRow = row;
      this.render();
      return;
    }

    // Token hover highlight
    let newHover = null;
    for (let i = this.tokens.length - 1; i >= 0; i--) {
      const t = this.tokens[i];
      const sz = t.size || 1;
      const cx = t.x * this.gridSize + sz * this.gridSize / 2;
      const cy = t.y * this.gridSize + sz * this.gridSize / 2;
      const r  = this.gridSize * 0.4 * sz;
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r) { newHover = t.id; break; }
    }
    if (newHover !== this._hoveredToken) {
      this._hoveredToken = newHover;
      this.canvas.style.cursor = newHover ? 'pointer' : (this.fogEditMode && this.isDM ? 'crosshair' : 'default');
      this.render();
    }

    if (!this._drag) return;
    const col = Math.floor((x - this._drag.offsetX + this.gridSize / 2) / this.gridSize);
    const row = Math.floor((y - this._drag.offsetY + this.gridSize / 2) / this.gridSize);
    this._pendingMove = { tokenId: this._drag.tokenId, col, row };
    // Optimistic local move for smooth dragging
    const t = this.tokens.find(t => t.id === this._drag.tokenId);
    if (t) {
      t.x = Math.max(0, Math.min(this.cols - 1, col));
      t.y = Math.max(0, Math.min(this.rows - 1, row));
      this.render();
    }
  }

  _onMouseUp(e) {
    // End measure
    if (this._measure) {
      this._measure = null;
      this.render();
      return;
    }

    // Commit AoE
    if (this._aoeStart && this.aoeMode && e) {
      const { x, y } = this._canvasPos(e);
      const { col, row } = this._posToGrid(x, y);
      const dc = col - this._aoeStart.col;
      const dr = row - this._aoeStart.row;
      const radius = Math.max(1, Math.round(Math.sqrt(dc*dc + dr*dr)));
      if (this.onAoeShow) {
        this.onAoeShow({ shape: this.aoeMode, col: this._aoeStart.col, row: this._aoeStart.row, col2: col, row2: row, radius });
      }
      this._aoeStart = null;
      this._aoePrev  = null;
      return;
    }
    this._aoeStart = null;
    this._aoePrev  = null;

    // Commit fog rectangle
    if (this._fogDrag) {
      const fd = this._fogDrag;
      this._fogDrag = null;
      if (this.onFogRect) {
        this.onFogRect(fd.startCol, fd.startRow, fd.endCol, fd.endRow, fd.hidden);
      }
      this.render();
      return;
    }

    if (this._drag && this._pendingMove && this.onTokenMove) {
      const { tokenId, col, row } = this._pendingMove;
      this.onTokenMove(tokenId, Math.max(0, Math.min(this.cols - 1, col)), Math.max(0, Math.min(this.rows - 1, row)));
    }
    this._drag = null;
    this._pendingMove = null;
  }

  // ── Data Updates ─────────────────────────────────────────────────────────

  setMap(url) {
    if (!url) { this.mapImage = null; this.render(); return; }
    const img = new Image();
    img.onload = () => { this.mapImage = img; this.render(); };
    img.onerror = () => { this.mapImage = null; this.render(); };
    img.src = url;
  }

  setTokens(tokens) {
    this.tokens = tokens;
    // Preload token images
    for (const t of tokens) {
      if (t.image && !this.imageCache[t.image]) this._loadImage(t.image);
    }
    this.render();
  }

  applyTokenUpdate(update) {
    if (update.action === 'add') {
      const existing = this.tokens.findIndex(t => t.id === update.token.id);
      if (existing >= 0) {
        this.tokens[existing] = update.token;
      } else {
        this.tokens.push(update.token);
      }
      if (update.token.image) this._loadImage(update.token.image);
    } else if (update.action === 'move') {
      const t = this.tokens.find(t => t.id === update.token.id);
      if (t) { t.x = update.token.x; t.y = update.token.y; }
    } else if (update.action === 'remove') {
      this.tokens = this.tokens.filter(t => t.id !== update.tokenId);
    } else if (update.action === 'visibility') {
      const t = this.tokens.find(t => t.id === update.token.id);
      if (t) { Object.assign(t, update.token); }
      else { this.tokens.push(update.token); }
    } else if (update.action === 'hp') {
      const t = this.tokens.find(t => t.id === update.token.id);
      if (t) { t.hp = update.token.hp; t.maxHp = update.token.maxHp; }
    } else if (update.action === 'status') {
      const t = this.tokens.find(t => t.id === update.token.id);
      if (t) { t.conditions = update.token.conditions || []; }
    }
    this.render();
  }

  setFog(fogArray) {
    this.fog = new Set(fogArray);
    this.render();
  }

  applyFogUpdate(update) {
    if (update.action === 'clear') {
      this.fog.clear();
    } else if (update.action === 'toggle') {
      const key = `${update.col},${update.row}`;
      if (update.hidden) this.fog.add(key);
      else this.fog.delete(key);
    } else if (update.action === 'rect') {
      // Server sends back full fog array for rect operations (simplest sync)
      this.fog = new Set(update.fog);
    }
    this.render();
  }

  _loadImage(url) {
    if (this.imageCache[url]) return this.imageCache[url];
    const img = new Image();
    img.onload = () => { this.imageCache[url] = img; this.render(); };
    img.onerror = () => {};
    img.src = url;
    return null;
  }

  // ── Render ───────────────────────────────────────────────────────────────

  render() {
    const ctx = this.ctx;
    const gs  = this.gridSize;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Background fill
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Map image
    if (this.mapImage) {
      ctx.drawImage(this.mapImage, 0, 0, this.canvas.width, this.canvas.height);
    }

    // Grid lines
    ctx.strokeStyle = 'rgba(180,180,255,0.15)';
    ctx.lineWidth = 0.5;
    for (let c = 0; c <= this.cols; c++) {
      ctx.beginPath();
      ctx.moveTo(c * gs, 0);
      ctx.lineTo(c * gs, this.canvas.height);
      ctx.stroke();
    }
    for (let r = 0; r <= this.rows; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * gs);
      ctx.lineTo(this.canvas.width, r * gs);
      ctx.stroke();
    }

    // AoE overlay (below tokens)
    const aoe = this._aoe || this._aoePrev;
    if (aoe) this._drawAoe(ctx, aoe, gs);

    // Tokens (below fog)
    for (const t of this.tokens) {
      this._drawToken(ctx, t, gs, t.id === this._hoveredToken);
    }

    // Fog overlay
    for (let c = 0; c < this.cols; c++) {
      for (let r = 0; r < this.rows; r++) {
        const key = `${c},${r}`;
        if (this.fog.has(key)) {
          ctx.fillStyle = this.isDM ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.9)';
          ctx.fillRect(c * gs, r * gs, gs, gs);
          if (this.isDM) {
            ctx.strokeStyle = 'rgba(200,168,76,0.3)';
            ctx.lineWidth = 1;
            ctx.strokeRect(c * gs + 0.5, r * gs + 0.5, gs - 1, gs - 1);
          }
        }
      }
    }

    // Fog drag rectangle preview
    if (this._fogDrag) {
      const fd = this._fogDrag;
      const minC = Math.min(fd.startCol, fd.endCol);
      const maxC = Math.max(fd.startCol, fd.endCol);
      const minR = Math.min(fd.startRow, fd.endRow);
      const maxR = Math.max(fd.startRow, fd.endRow);
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = fd.hidden ? 'rgba(0,0,0,0.8)' : 'rgba(201,168,76,0.6)';
      ctx.fillRect(minC * gs, minR * gs, (maxC - minC + 1) * gs, (maxR - minR + 1) * gs);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = fd.hidden ? 'rgba(200,100,100,0.9)' : 'rgba(201,168,76,0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(minC * gs + 1, minR * gs + 1, (maxC - minC + 1) * gs - 2, (maxR - minR + 1) * gs - 2);
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Ping animations (above fog)
    const now = Date.now();
    for (const ping of this._pings) {
      this._drawPing(ctx, ping, gs, now);
    }

    // Distance measure (top layer)
    if (this._measure) {
      this._drawMeasure(ctx, this._measure, gs);
    }
  }

  // ── AoE Drawing ──────────────────────────────────────────────────────────

  _drawAoe(ctx, aoe, gs) {
    const color = aoe.color || '#ff000044';
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = color.length > 7 ? color : color + '77';
    ctx.strokeStyle = color.slice(0, 7);
    ctx.lineWidth = 2;

    const cx = aoe.col * gs + gs / 2;
    const cy = aoe.row * gs + gs / 2;
    const r  = (aoe.radius || 3) * gs;

    if (aoe.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (aoe.shape === 'square') {
      const side = (aoe.radius || 3) * 2 * gs;
      ctx.fillRect(cx - side / 2, cy - side / 2, side, side);
      ctx.strokeRect(cx - side / 2, cy - side / 2, side, side);
    } else if (aoe.shape === 'cone' || aoe.shape === 'line') {
      const ex = (aoe.col2 || aoe.col) * gs + gs / 2;
      const ey = (aoe.row2 || aoe.row) * gs + gs / 2;
      const angle = Math.atan2(ey - cy, ex - cx);
      const len   = Math.sqrt((ex - cx) ** 2 + (ey - cy) ** 2) || r;
      if (aoe.shape === 'cone') {
        const spread = Math.PI / 4; // 45°
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, len, angle - spread, angle + spread);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        // Line: thick rectangle
        const hw = gs * 0.4;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.fillRect(0, -hw, len, hw * 2);
        ctx.strokeRect(0, -hw, len, hw * 2);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // ── Ping Drawing ──────────────────────────────────────────────────────────

  _drawPing(ctx, ping, gs, now) {
    const elapsed = now - ping.startTime;
    if (elapsed >= 3000) return;
    const cx = ping.col * gs + gs / 2;
    const cy = ping.row * gs + gs / 2;
    const progress = elapsed / 3000;
    const maxR = gs * 1.2;
    const r = maxR * Math.min(1, progress * 3);
    const alpha = 1 - progress;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#f9ca24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    // Center dot
    ctx.globalAlpha = alpha * 0.8;
    ctx.fillStyle = '#f9ca24';
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
    // Label
    if (ping.label) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.floor(gs * 0.25)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(ping.label, cx, cy - gs * 0.6);
    }
    ctx.restore();
  }

  // ── Distance Measure ──────────────────────────────────────────────────────

  _drawMeasure(ctx, m, gs) {
    const dx = m.endX - m.startX;
    const dy = m.endY - m.startY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const cells = dist / gs;
    const feet  = Math.round(cells * 5);

    ctx.save();
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 3]);
    ctx.beginPath();
    ctx.moveTo(m.startX, m.startY);
    ctx.lineTo(m.endX, m.endY);
    ctx.stroke();
    ctx.setLineDash([]);
    // Endpoints
    [m.startX, m.endX].forEach((ex, i) => {
      const ey = i === 0 ? m.startY : m.endY;
      ctx.beginPath();
      ctx.arc(ex, ey, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#00e5ff';
      ctx.fill();
    });
    // Label
    const mx = (m.startX + m.endX) / 2;
    const my = (m.startY + m.endY) / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    const label = `${feet} ft`;
    ctx.font = 'bold 13px sans-serif';
    const tw = ctx.measureText(label).width;
    ctx.fillRect(mx - tw / 2 - 4, my - 10, tw + 8, 18);
    ctx.fillStyle = '#00e5ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, mx, my);
    ctx.restore();
  }

  _drawToken(ctx, t, gs, hovered = false) {
    const sz = t.size || 1;           // 1=medium, 2=large, 3=huge
    const cx = t.x * gs + sz * gs / 2;
    const cy = t.y * gs + sz * gs / 2;
    const r  = gs * 0.4 * sz;

    // Hover glow
    if (hovered) {
      ctx.save();
      ctx.shadowColor = 'rgba(255,255,255,0.85)';
      ctx.shadowBlur  = 14;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // Image or colored circle
    const img = t.image ? (this.imageCache[t.image] || null) : null;
    if (img) {
      ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    } else {
      ctx.fillStyle = t.color || '#888';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Initial letter
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.floor(gs * 0.35 * sz)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((t.label || '?')[0].toUpperCase(), cx, cy);
    }

    ctx.restore();

    // Border (thicker for hidden tokens, visible to DM only)
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    if (!t.visible) {
      ctx.strokeStyle = 'rgba(255,255,0,0.7)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([]);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Label below token
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    const labelW = Math.min(gs * 1.4 * sz, 80 * sz);
    ctx.fillRect(cx - labelW / 2, cy + r + 1, labelW, 14);
    ctx.fillStyle = '#eee';
    ctx.font = `${Math.floor(gs * 0.22)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(t.label || '', cx, cy + r + 2);

    // HP bar (only if HP is tracked)
    if (t.maxHp != null && t.maxHp > 0) {
      const barW = gs * 0.8 * sz;
      const barH = 4;
      const bx = cx - barW / 2;
      const by = cy - r - 8;
      const ratio = Math.max(0, Math.min(1, (t.hp || 0) / t.maxHp));
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = ratio > 0.5 ? '#27ae60' : ratio > 0.25 ? '#e67e22' : '#c0392b';
      ctx.fillRect(bx, by, barW * ratio, barH);
    }

    // Condition dots (above HP bar or above token)
    const conditions = t.conditions || [];
    if (conditions.length > 0) {
      const dotR = Math.max(4, gs * 0.1);
      const dotSpacing = dotR * 2 + 2;
      const totalW = conditions.length * dotSpacing - 2;
      let dx = cx - totalW / 2;
      const dy = cy - r - (t.maxHp ? 18 : 10);
      conditions.forEach(cond => {
        ctx.beginPath();
        ctx.arc(dx + dotR, dy, dotR, 0, Math.PI * 2);
        ctx.fillStyle = CONDITION_COLOR[cond] || '#aaa';
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.lineWidth = 1;
        ctx.stroke();
        // Tiny abbrev label
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.floor(dotR * 1.1)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((CONDITION_ABBR[cond] || cond.slice(0, 2).toUpperCase())[0], dx + dotR, dy);
        dx += dotSpacing;
      });
    }
  }

  // ── Context Menu Helper (token right-click) ───────────────────────────────
  // Called by app.js on right-click
  getTokenAt(e) {
    const { x, y } = this._canvasPos(e);
    const gs = this.gridSize;
    for (let i = this.tokens.length - 1; i >= 0; i--) {
      const t = this.tokens[i];
      const sz = t.size || 1;
      const cx = t.x * gs + sz * gs / 2;
      const cy = t.y * gs + sz * gs / 2;
      const r  = gs * 0.4 * sz;
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r) return t;
    }
    return null;
  }

  getTokenByOwner(ownerId) {
    return this.tokens.find(t => t.ownerId === ownerId) || null;
  }

  // ── AoE / Ping public API ─────────────────────────────────────────────────

  applyAoe(aoe) {
    this._aoe = aoe;
    this._aoePrev = null;
    this.render();
  }

  clearAoe() {
    this._aoe = null;
    this._aoePrev = null;
    this.render();
  }

  applyPing(ping) {
    this._pings.push({ ...ping, startTime: Date.now() });
    this.render();
  }
}
