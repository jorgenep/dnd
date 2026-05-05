'use strict';

/**
 * CombatTracker — renders and manages the initiative tracker UI.
 * All HP mutation events are DM-only and emitted via onHpChange / onNextTurn.
 */
class CombatTracker {
  constructor({ onStartCombat, onEndCombat, onNextTurn, onHpChange, onInitiativeSet }) {
    this.onStartCombat   = onStartCombat;
    this.onEndCombat     = onEndCombat;
    this.onNextTurn      = onNextTurn;
    this.onHpChange      = onHpChange;
    this.onInitiativeSet = onInitiativeSet;
    this.isDM   = false;
    this.state  = { active: false, order: [], currentTurn: 0 };
    this.tokens = []; // reference kept by app.js
    this._panel = document.getElementById('combat-panel');
  }

  setTokens(tokens) { this.tokens = tokens; }

  update(combatState) {
    this.state = combatState;
    this.render();
  }

  render() {
    const panel = this._panel;
    if (!panel) return;

    let html = '';

    if (this.isDM) {
      html += `<div class="combat-controls">`;
      if (!this.state.active) {
        html += `<button class="btn btn-sm btn-primary" id="cc-start">Start Combat</button>`;
      } else {
        html += `<button class="btn btn-sm btn-primary" id="cc-next">Next Turn</button>`;
        html += `<button class="btn btn-sm btn-warn" id="cc-end">End Combat</button>`;
      }
      html += `</div>`;
    }

    if (this.state.active && this.state.order.length > 0) {
      html += `<div class="combatant-list">`;
      this.state.order.forEach((c, idx) => {
        const isActive   = idx === this.state.currentTurn;
        // Coerce all server values to safe numbers before putting them in innerHTML
        const hp     = Math.max(0, parseInt(c.hp,         10) || 0);
        const maxHp  = Math.max(0, parseInt(c.maxHp,      10) || 0);
        const ac     = Math.max(0, parseInt(c.ac,         10) || 0);
        const init   = parseInt(c.initiative, 10) || 0;
        const hpRatio  = maxHp > 0 ? (hp / maxHp) : 1;
        const barClass = hpRatio > 0.5 ? '' : hpRatio > 0.25 ? 'low' : 'crit';
        const barPct   = Math.max(0, Math.min(100, Math.round(hpRatio * 100)));

        html += `<div class="combatant${isActive ? ' active-turn' : ''}" data-token-id="${escHtml(c.tokenId)}">`;
        html += `  <div class="combatant-header">`;
        html += `    <span class="combatant-name">${isActive ? '▶ ' : ''}${escHtml(c.name)}</span>`;
        if (this.isDM) {
          html += `    <input class="initiative-input" type="number" data-tid="${escHtml(c.tokenId)}" value="${init}" title="Initiative" />`;
        } else {
          html += `    <span class="combatant-init">Init: ${init}</span>`;
        }
        html += `  </div>`;
        html += `  <div class="hp-bar-wrapper"><div class="hp-bar ${barClass}" style="width:${barPct}%"></div></div>`;
        html += `  <div class="combatant-stats">`;
        html += `    <span>HP: ${hp}/${maxHp}</span>`;
        html += `    <span>AC: ${ac}</span>`;
        html += `  </div>`;
        if (this.isDM) {
          html += `  <div class="dm-hp-controls">`;
          html += `    <input class="hp-delta" type="number" placeholder="±HP" data-tid="${escHtml(c.tokenId)}" />`;
          html += `    <button class="btn btn-sm btn-warn hp-deal" data-tid="${escHtml(c.tokenId)}">Damage</button>`;
          html += `    <button class="btn btn-sm hp-heal" data-tid="${escHtml(c.tokenId)}" style="border-color:var(--accent-green);color:var(--accent-green)">Heal</button>`;
          html += `  </div>`;
        }
        html += `</div>`;
      });
      html += `</div>`;
    } else if (!this.state.active) {
      html += `<p class="muted">No combat in progress.</p>`;
    }

    panel.innerHTML = html;
    this._bindPanelEvents();
  }

  _bindPanelEvents() {
    const panel = this._panel;

    // Start combat — build entries from current tokens
    const startBtn = panel.querySelector('#cc-start');
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        if (!this.tokens.length) { alert('No tokens on the map. Add tokens first.'); return; }
        const entries = this.tokens.map(t => ({
          tokenId: t.id,
          name: t.label,
          initiative: 0,
          hp: t.hp ?? 0,
          maxHp: t.maxHp ?? 0,
          ac: t.ac ?? 0
        }));
        this.onStartCombat(entries);
      });
    }

    const endBtn = panel.querySelector('#cc-end');
    if (endBtn) endBtn.addEventListener('click', () => this.onEndCombat());

    const nextBtn = panel.querySelector('#cc-next');
    if (nextBtn) nextBtn.addEventListener('click', () => this.onNextTurn());

    // HP damage/heal buttons
    panel.querySelectorAll('.hp-deal').forEach(btn => {
      btn.addEventListener('click', () => {
        const tid   = btn.dataset.tid;
        const input = panel.querySelector(`.hp-delta[data-tid="${tid}"]`);
        const val   = parseInt(input?.value || '0', 10);
        if (val <= 0) return;
        this.onHpChange(tid, -Math.abs(val));
        if (input) input.value = '';
      });
    });

    panel.querySelectorAll('.hp-heal').forEach(btn => {
      btn.addEventListener('click', () => {
        const tid   = btn.dataset.tid;
        const input = panel.querySelector(`.hp-delta[data-tid="${tid}"]`);
        const val   = parseInt(input?.value || '0', 10);
        if (val <= 0) return;
        this.onHpChange(tid, Math.abs(val));
        if (input) input.value = '';
      });
    });

    // Initiative inputs
    panel.querySelectorAll('.initiative-input').forEach(input => {
      input.addEventListener('change', () => {
        const tid  = input.dataset.tid;
        const val  = parseInt(input.value, 10);
        if (!isNaN(val)) this.onInitiativeSet(tid, val);
      });
    });
  }
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
