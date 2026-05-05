'use strict';

/**
 * Dice expression parser and roller.
 * Supports: NdM, NdM+K, NdM-K, dM
 */
function parseDiceExpression(expression) {
  const expr = expression.trim().toLowerCase();
  const re = /^(\d*)d(\d+)([+-]\d+)?$/;
  const m = expr.match(re);
  if (!m) throw new Error(`Invalid expression "${expression}". Use format: 2d6+3`);
  const count    = parseInt(m[1] || '1', 10);
  const sides    = parseInt(m[2], 10);
  const modifier = m[3] ? parseInt(m[3], 10) : 0;
  if (count < 1 || count > 100) throw new Error('Number of dice must be 1–100.');
  if (sides < 2 || sides > 1000) throw new Error('Sides must be 2–1000.');
  return { count, sides, modifier };
}

function rollExpression(expression) {
  const { count, sides, modifier } = parseDiceExpression(expression);
  const rolls = [];
  for (let i = 0; i < count; i++) {
    rolls.push(Math.floor(Math.random() * sides) + 1);
  }
  const sum = rolls.reduce((a, b) => a + b, 0);
  const result = sum + modifier;
  const modStr = modifier > 0 ? `+${modifier}` : modifier < 0 ? `${modifier}` : '';
  const breakdown = `[${rolls.join(', ')}]${modStr} = ${result}`;
  return { result, breakdown, rolls, modifier };
}

/**
 * DiceUI — manages dice roller panel interactions.
 * Requires app.js to pass in a `rollCallback(expression)` function.
 */
class DiceUI {
  constructor(rollCallback) {
    this.roll = rollCallback;
    this._bindEvents();
  }

  _bindEvents() {
    // Quick-roll die buttons
    document.querySelectorAll('.btn-die').forEach(btn => {
      btn.addEventListener('click', () => {
        const die = btn.dataset.die;
        this.roll(`1${die}`);
      });
    });

    // Expression input + roll button
    const exprInput = document.getElementById('dice-expr');
    const rollBtn   = document.getElementById('btn-roll');

    rollBtn.addEventListener('click', () => this._submitExpr(exprInput));
    exprInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') this._submitExpr(exprInput);
    });
  }

  _submitExpr(input) {
    const val = input.value.trim();
    if (!val) return;
    try {
      parseDiceExpression(val); // validate locally first
      this.roll(val);
    } catch (err) {
      alert(err.message);
    }
  }

  /**
   * Append a roll result to the on-screen log.
   */
  static appendToLog(entry) {
    const log = document.getElementById('roll-log');
    const li  = document.createElement('li');
    li.className = 'roll-entry';
    const time = new Date(entry.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    li.innerHTML = `
      <span class="roll-player">${escHtml(entry.player)}</span>
      <span class="roll-result">${entry.result}</span>
      rolled <em>${escHtml(entry.expression)}</em>
      <span class="roll-breakdown">${escHtml(entry.breakdown)}</span>
      <span class="muted">${time}</span>
    `.trim();
    log.prepend(li);
    // Cap visual log at 50 entries
    while (log.children.length > 50) log.lastElementChild.remove();
  }
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
