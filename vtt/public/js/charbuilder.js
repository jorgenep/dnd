/* global escHtml */
'use strict';

// ═══════════════════════════════════════════════════════════════════════════
//  D&D 5e Full Character Builder
// ═══════════════════════════════════════════════════════════════════════════

// ── Static data ──────────────────────────────────────────────────────────

const ABILITIES = ['str','dex','con','int','wis','cha'];
const ABILITY_NAMES = { str:'Strength', dex:'Dexterity', con:'Constitution', int:'Intelligence', wis:'Wisdom', cha:'Charisma' };
const ABILITY_ABBR  = { str:'STR', dex:'DEX', con:'CON', int:'INT', wis:'WIS', cha:'CHA' };

const SKILLS = [
  { key:'acrobatics',     ability:'dex', label:'Acrobatics' },
  { key:'animalHandling', ability:'wis', label:'Animal Handling' },
  { key:'arcana',         ability:'int', label:'Arcana' },
  { key:'athletics',      ability:'str', label:'Athletics' },
  { key:'deception',      ability:'cha', label:'Deception' },
  { key:'history',        ability:'int', label:'History' },
  { key:'insight',        ability:'wis', label:'Insight' },
  { key:'intimidation',   ability:'cha', label:'Intimidation' },
  { key:'investigation',  ability:'int', label:'Investigation' },
  { key:'medicine',       ability:'wis', label:'Medicine' },
  { key:'nature',         ability:'int', label:'Nature' },
  { key:'perception',     ability:'wis', label:'Perception' },
  { key:'performance',    ability:'cha', label:'Performance' },
  { key:'persuasion',     ability:'cha', label:'Persuasion' },
  { key:'religion',       ability:'int', label:'Religion' },
  { key:'sleightOfHand',  ability:'dex', label:'Sleight of Hand' },
  { key:'stealth',        ability:'dex', label:'Stealth' },
  { key:'survival',       ability:'wis', label:'Survival' },
];

// XP thresholds per level (index = level)
const XP_THRESHOLDS = [0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000,
  64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];

// Proficiency bonus by level
function profBonus(level) {
  return Math.ceil(level / 4) + 1;
}

// Ability modifier
function abilMod(score) {
  return Math.floor((score - 10) / 2);
}

// Format modifier with sign
function fmtMod(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}

// ── Default character template ────────────────────────────────────────────

function defaultCharacter() {
  const skills = {};
  SKILLS.forEach(s => { skills[s.key] = 'none'; });
  return {
    name:'', playerName:'', class:'', subclass:'', race:'', background:'', alignment:'',
    xp:0, level:1, inspiration:false,
    str:10, dex:10, con:10, int:10, wis:10, cha:10,
    savingThrows:{ str:false, dex:false, con:false, int:false, wis:false, cha:false },
    skills,
    ac:10, speed:30, initiative:0,
    maxHp:0, currentHp:0, tempHp:0,
    hitDiceType:'d8', hitDiceCurrent:1,
    deathSaves:{ successes:0, failures:0 },
    attacks:[],
    spellcastingClass:'', spellcastingAbility:'int',
    spellSlots:{ 1:{total:0,used:0}, 2:{total:0,used:0}, 3:{total:0,used:0},
                 4:{total:0,used:0}, 5:{total:0,used:0}, 6:{total:0,used:0},
                 7:{total:0,used:0}, 8:{total:0,used:0}, 9:{total:0,used:0} },
    spells:[],
    currency:{ cp:0, sp:0, ep:0, gp:0, pp:0 },
    equipment:[],
    proficienciesLanguages:'',
    features:[],
    personalityTraits:'', ideals:'', bonds:'', flaws:'',
    backstory:'', notes:'', alliesOrganizations:'',
    age:'', height:'', weight:'', eyes:'', skin:'', hair:'', appearance:'',
    portrait:'',
    conditions:[]
  };
}

// ═══════════════════════════════════════════════════════════════════════════
//  CharBuilder class
// ═══════════════════════════════════════════════════════════════════════════

class CharBuilder {
  constructor() {
    this._char = defaultCharacter();
    this._charList = [];   // [{name, class, race, level}] from server
    this._onApply = null;  // callback(char) when "Apply to VTT Token" is clicked
    this._saveTimer = null;

    this._initDOM();
    this._bindEvents();
    this._renderAbilitiesSidebars();
    this._renderSpellSlotGrid();
  }

  // ── Public API ──────────────────────────────────────────────────────────

  /** Register a callback invoked when the user clicks "Apply to VTT Token" */
  onApply(fn) { this._onApply = fn; }

  /** Open the sheet modal, optionally loading a named character first */
  async open(charName) {
    await this.refreshList();
    if (charName) {
      await this.load(charName);
    }
    document.getElementById('modal-sheet').classList.add('active');
  }

  close() {
    document.getElementById('modal-sheet').classList.remove('active');
  }

  /** Fetch character list from server and update the selector */
  async refreshList() {
    try {
      const res = await fetch('/api/characters');
      if (!res.ok) return;
      this._charList = await res.json();
      this._populateSelector();
    } catch { /* offline */ }
  }

  /** Load a named character from server into the form */
  async load(name) {
    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(name)}`);
      if (!res.ok) return;
      const data = await res.json();
      this._char = { ...defaultCharacter(), ...data };
      this._formFromChar();
      this._setSaveStatus('');
    } catch { /* ignore */ }
  }

  /** Collect form → character object (does not save) */
  collect() {
    this._formToChar();
    return { ...this._char };
  }

  // ── DOM init ────────────────────────────────────────────────────────────

  _initDOM() {
    // Section tab switching
    document.querySelectorAll('.sheet-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.sheet-tab').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.sheet-section').forEach(s => s.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(btn.dataset.section).classList.add('active');
      });
    });
  }

  _bindEvents() {
    // Close button
    document.getElementById('btn-sheet-close').addEventListener('click', () => this.close());

    // Character selector
    document.getElementById('sheet-char-select').addEventListener('change', async e => {
      if (e.target.value) await this.load(e.target.value);
    });

    // New character button
    document.getElementById('btn-sheet-new').addEventListener('click', () => {
      this._char = defaultCharacter();
      this._formFromChar();
      document.getElementById('sheet-char-select').value = '';
      this._setSaveStatus('New character — fill in the Core tab and save.');
    });

    // Delete button
    document.getElementById('btn-sheet-delete').addEventListener('click', async () => {
      const name = this._char.name;
      if (!name) return;
      if (!confirm(`Delete "${name}"? This cannot be undone.`)) return;
      await fetch(`/api/characters/${encodeURIComponent(name)}`, { method: 'DELETE' });
      this._char = defaultCharacter();
      this._formFromChar();
      await this.refreshList();
      this._setSaveStatus('Character deleted.');
    });

    // Save button
    document.getElementById('btn-sheet-save').addEventListener('click', () => this._save());

    // Apply to VTT
    document.getElementById('btn-sheet-apply').addEventListener('click', () => {
      this._formToChar();
      if (this._onApply) this._onApply({ ...this._char });
      this.close();
    });

    // Open sheet from sidebar button
    document.getElementById('btn-open-sheet').addEventListener('click', () => this.open());

    // Ability score changes → recalculate derived stats live
    ABILITIES.forEach(ab => {
      document.getElementById(`sa-${ab}`).addEventListener('input', () => this._recalcDerived());
    });
    document.getElementById('sc-level').addEventListener('input', () => this._recalcDerived());
    document.getElementById('sp-ability').addEventListener('change', () => this._recalcDerived());

    // Dynamic table buttons (attack, spell, equipment, feature) — use delegation
    document.getElementById('attack-rows').addEventListener('click', e => {
      if (e.target.classList.contains('row-del')) this._removeRow(e.target, this._char.attacks);
    });
    document.getElementById('spell-rows').addEventListener('click', e => {
      if (e.target.classList.contains('row-del')) this._removeRow(e.target, this._char.spells);
    });
    document.getElementById('equip-rows').addEventListener('click', e => {
      if (e.target.classList.contains('row-del')) {
        this._removeRow(e.target, this._char.equipment);
        this._updateEquipWeight();
      }
    });
    document.getElementById('feature-list').addEventListener('click', e => {
      if (e.target.classList.contains('row-del')) this._removeFeature(e.target);
    });

    // Equipment weight update on qty/weight change
    document.getElementById('equip-rows').addEventListener('input', () => this._updateEquipWeight());

    // Add row buttons
    document.getElementById('btn-add-attack').addEventListener('click', () => this._addAttackRow());
    document.getElementById('btn-add-spell').addEventListener('click', () => this._addSpellRow());
    document.getElementById('btn-add-equip').addEventListener('click', () => this._addEquipRow());
    document.getElementById('btn-add-feature').addEventListener('click', () => this._addFeatureBlock());

    // Rest buttons
    document.getElementById('btn-short-rest').addEventListener('click', () => this._doShortRest());
    document.getElementById('btn-long-rest').addEventListener('click', () => this._doLongRest());

    // Ability score block click → roll ability check
    document.querySelectorAll('.ability-block').forEach(block => {
      block.style.cursor = 'pointer';
      block.addEventListener('click', () => {
        this._formToChar();
        const ab = block.dataset.ability;
        if (!ab) return;
        const mod = Math.floor((this._char[ab] - 10) / 2);
        const sign = mod >= 0 ? '+' : '';
        if (window._socketEmit) window._socketEmit('dice_roll', { expression: `1d20${sign}${mod}`, label: `${ab.toUpperCase()} Check` });
      });
    });

    // Saving throw and skill row click → roll
    document.getElementById('saving-throw-list').addEventListener('click', e => {
      const row = e.target.closest('[data-ability][data-type="save"]');
      if (!row) return;
      this._formToChar();
      const ab = row.dataset.ability;
      const mod = parseInt(document.getElementById(`stv-${ab}`)?.textContent) || 0;
      const sign = mod >= 0 ? '+' : '';
      if (window._socketEmit) window._socketEmit('dice_roll', { expression: `1d20${sign}${mod}`, label: `${ab.toUpperCase()} Save` });
    });
    document.getElementById('skill-list').addEventListener('click', e => {
      const row = e.target.closest('[data-skill]');
      if (!row) return;
      const key = row.dataset.skill;
      const mod = parseInt(document.getElementById(`skv-${key}`)?.textContent) || 0;
      const sign = mod >= 0 ? '+' : '';
      const label = SKILLS.find(s => s.key === key)?.label || key;
      if (window._socketEmit) window._socketEmit('dice_roll', { expression: `1d20${sign}${mod}`, label });
    });

    // Portrait upload
    document.getElementById('sc-portrait').addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      const fd = new FormData();
      fd.append('token', file);
      const res = await fetch('/api/upload/token', { method: 'POST', body: fd });
      if (res.ok) {
        const { url } = await res.json();
        this._char.portrait = url;
        const img = document.getElementById('sc-portrait-img');
        img.src = url;
        img.style.display = '';
      }
    });
  }

  // ── Ability sections ────────────────────────────────────────────────────

  _renderAbilitiesSidebars() {
    // Saving throws
    const stList = document.getElementById('saving-throw-list');
    stList.innerHTML = ABILITIES.map(ab => `
      <div class="skill-row" data-ability="${ab}" data-type="save">
        <label class="skill-check-wrap">
          <input type="checkbox" class="skill-prof" id="st-${ab}" />
          <span class="skill-pip"></span>
        </label>
        <span class="skill-total" id="stv-${ab}">+0</span>
        <span class="skill-name">${ABILITY_NAMES[ab]}</span>
        <span class="skill-ability">${ABILITY_ABBR[ab]}</span>
      </div>`).join('');

    // Skills
    const skList = document.getElementById('skill-list');
    skList.innerHTML = SKILLS.map(s => `
      <div class="skill-row" data-skill="${s.key}">
        <label class="skill-check-wrap">
          <select class="skill-prof-sel" id="sk-${s.key}">
            <option value="none">○</option>
            <option value="proficient">●</option>
            <option value="expertise">◉</option>
          </select>
        </label>
        <span class="skill-total" id="skv-${s.key}">+0</span>
        <span class="skill-name">${s.label}</span>
        <span class="skill-ability">${ABILITY_ABBR[s.ability]}</span>
      </div>`).join('');

    ABILITIES.forEach(ab => {
      document.getElementById(`st-${ab}`).addEventListener('change', () => this._recalcDerived());
    });
    SKILLS.forEach(s => {
      document.getElementById(`sk-${s.key}`).addEventListener('change', () => this._recalcDerived());
    });
  }

  _renderSpellSlotGrid() {
    const grid = document.getElementById('spell-slot-grid');
    let html = '';
    for (let lvl = 1; lvl <= 9; lvl++) {
      html += `
        <div class="spell-slot-col">
          <div class="spell-slot-level">${lvl}${this._ordinal(lvl)}</div>
          <div class="form-group" style="margin:0">
            <label>Total</label>
            <input class="spell-slot-total" data-slot="${lvl}" type="number" min="0" max="9" value="0" />
          </div>
          <div class="form-group" style="margin:0">
            <label>Used</label>
            <input class="spell-slot-used" data-slot="${lvl}" type="number" min="0" max="9" value="0" />
          </div>
        </div>`;
    }
    grid.innerHTML = html;
  }

  _ordinal(n) {
    const s = ['th','st','nd','rd'];
    const v = n % 100;
    return (s[(v - 20) % 10] || s[v] || s[0]);
  }

  // ── Recalculate derived values ───────────────────────────────────────────

  _recalcDerived() {
    const level = parseInt(document.getElementById('sc-level').value, 10) || 1;
    const prof  = profBonus(level);
    document.getElementById('sc-prof-bonus').value = prof;

    const scores = {};
    ABILITIES.forEach(ab => {
      scores[ab] = parseInt(document.getElementById(`sa-${ab}`).value, 10) || 10;
      document.getElementById(`sm-${ab}`).textContent = fmtMod(abilMod(scores[ab]));
    });

    // Saving throws
    ABILITIES.forEach(ab => {
      const hasProfEl = document.getElementById(`st-${ab}`);
      const hasProf   = hasProfEl ? hasProfEl.checked : false;
      const total     = abilMod(scores[ab]) + (hasProf ? prof : 0);
      const el = document.getElementById(`stv-${ab}`);
      if (el) el.textContent = fmtMod(total);
    });

    // Skills
    SKILLS.forEach(s => {
      const sel   = document.getElementById(`sk-${s.key}`);
      const prof_ = sel ? sel.value : 'none';
      const mod   = abilMod(scores[s.ability]);
      const bonus = prof_ === 'expertise' ? prof * 2 : prof_ === 'proficient' ? prof : 0;
      const el    = document.getElementById(`skv-${s.key}`);
      if (el) el.textContent = fmtMod(mod + bonus);
    });

    // Passive perception / investigation
    const percSel = document.getElementById('sk-perception');
    const percProf = percSel ? percSel.value : 'none';
    const percBonus = percProf === 'expertise' ? prof*2 : percProf === 'proficient' ? prof : 0;
    const passPerc = 10 + abilMod(scores.wis) + percBonus;
    document.getElementById('sc-passive-perc').value = passPerc;

    const invSel = document.getElementById('sk-investigation');
    const invProf = invSel ? invSel.value : 'none';
    const invBonus = invProf === 'expertise' ? prof*2 : invProf === 'proficient' ? prof : 0;
    const passInv = 10 + abilMod(scores.int) + invBonus;
    document.getElementById('sc-passive-inv').value = passInv;

    // Initiative = DEX mod
    document.getElementById('sc-initiative').value = abilMod(scores.dex);

    // Hit dice total = level
    document.getElementById('sc-hit-dice-total').value = level;

    // Spell stats
    const spAbility = document.getElementById('sp-ability').value || 'int';
    const spDC      = 8 + prof + abilMod(scores[spAbility]);
    const spAtk     = prof + abilMod(scores[spAbility]);
    document.getElementById('sp-save-dc').value    = spDC;
    document.getElementById('sp-atk-bonus').value  = spAtk;
  }

  // ── Form ↔ Character object ──────────────────────────────────────────────

  _formFromChar() {
    const c = this._char;
    const set = (id, val) => { const el = document.getElementById(id); if (el && val != null) el.value = val; };
    const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = !!val; };

    // Core
    set('sc-name',      c.name);
    set('sc-class',     c.class);
    set('sc-subclass',  c.subclass);
    set('sc-level',     c.level);
    set('sc-race',      c.race);
    set('sc-background',c.background);
    set('sc-alignment', c.alignment);
    set('sc-xp',        c.xp);
    set('sc-player',    c.playerName);
    setChk('sc-inspiration', c.inspiration);
    set('sc-prof-lang', c.proficienciesLanguages);

    // Ability scores
    ABILITIES.forEach(ab => set(`sa-${ab}`, c[ab]));
    this._recalcDerived();

    // Saving throws
    const st = c.savingThrows || {};
    ABILITIES.forEach(ab => setChk(`st-${ab}`, st[ab]));

    // Skills
    const sk = c.skills || {};
    SKILLS.forEach(s => { const el = document.getElementById(`sk-${s.key}`); if (el) el.value = sk[s.key] || 'none'; });

    // Combat
    set('sc-ac',           c.ac);
    set('sc-speed',        c.speed);
    set('sc-max-hp',       c.maxHp);
    set('sc-current-hp',   c.currentHp);
    set('sc-temp-hp',      c.tempHp);
    set('sc-hit-dice-type',c.hitDiceType);
    set('sc-hit-dice-cur', c.hitDiceCurrent);

    const ds = c.deathSaves || { successes:0, failures:0 };
    document.querySelectorAll('[data-ds="success"]').forEach((cb, i) => { cb.checked = i < (ds.successes||0); });
    document.querySelectorAll('[data-ds="fail"]').forEach((cb, i) => { cb.checked = i < (ds.failures||0); });

    // Attacks
    const attackBody = document.getElementById('attack-rows');
    attackBody.innerHTML = '';
    (c.attacks || []).forEach(a => this._addAttackRow(a));

    // Spells
    set('sp-class',   c.spellcastingClass);
    set('sp-ability', c.spellcastingAbility || 'int');
    const slots = c.spellSlots || {};
    for (let lvl = 1; lvl <= 9; lvl++) {
      const s = (slots[lvl] || {});
      const tot = document.querySelector(`.spell-slot-total[data-slot="${lvl}"]`);
      const usd = document.querySelector(`.spell-slot-used[data-slot="${lvl}"]`);
      if (tot) tot.value = s.total || 0;
      if (usd) usd.value = s.used  || 0;
    }
    const spellBody = document.getElementById('spell-rows');
    spellBody.innerHTML = '';
    (c.spells || []).forEach(sp => this._addSpellRow(sp));

    // Equipment
    const currency = c.currency || {};
    ['cp','sp','ep','gp','pp'].forEach(k => set(`eq-${k}`, currency[k] || 0));
    const equipBody = document.getElementById('equip-rows');
    equipBody.innerHTML = '';
    (c.equipment || []).forEach(it => this._addEquipRow(it));
    this._updateEquipWeight();

    // Features
    const featList = document.getElementById('feature-list');
    featList.innerHTML = '';
    (c.features || []).forEach(f => this._addFeatureBlock(f));

    // Journal
    set('j-traits',     c.personalityTraits);
    set('j-ideals',     c.ideals);
    set('j-bonds',      c.bonds);
    set('j-flaws',      c.flaws);
    set('j-age',        c.age);
    set('j-height',     c.height);
    set('j-weight',     c.weight);
    set('j-eyes',       c.eyes);
    set('j-skin',       c.skin);
    set('j-hair',       c.hair);
    set('j-appearance', c.appearance);
    set('j-allies',     c.alliesOrganizations);
    set('j-backstory',  c.backstory);
    set('j-notes',      c.notes);

    // Portrait
    const img = document.getElementById('sc-portrait-img');
    if (img) { img.src = c.portrait || ''; img.style.display = c.portrait ? '' : 'none'; }

    this._recalcDerived();
    this._updateEquipWeight();
    this._renderConditions();
  }

  _formToChar() {
    const c = this._char;
    const g = id => { const el = document.getElementById(id); return el ? el.value : ''; };
    const gn = id => parseInt(g(id), 10) || 0;
    const gchk = id => { const el = document.getElementById(id); return el ? el.checked : false; };

    c.name              = g('sc-name').trim();
    c.class             = g('sc-class').trim();
    c.subclass          = g('sc-subclass').trim();
    c.level             = gn('sc-level') || 1;
    c.race              = g('sc-race').trim();
    c.background        = g('sc-background').trim();
    c.alignment         = g('sc-alignment');
    c.xp                = gn('sc-xp');
    c.playerName        = g('sc-player').trim();
    c.inspiration       = gchk('sc-inspiration');
    c.proficienciesLanguages = g('sc-prof-lang');

    ABILITIES.forEach(ab => { c[ab] = gn(`sa-${ab}`) || 10; });

    c.savingThrows = {};
    ABILITIES.forEach(ab => { c.savingThrows[ab] = gchk(`st-${ab}`); });

    c.skills = {};
    SKILLS.forEach(s => {
      const el = document.getElementById(`sk-${s.key}`);
      c.skills[s.key] = el ? el.value : 'none';
    });

    c.ac          = gn('sc-ac');
    c.speed       = gn('sc-speed');
    c.maxHp       = gn('sc-max-hp');
    c.currentHp   = gn('sc-current-hp');
    c.tempHp      = gn('sc-temp-hp');
    c.hitDiceType = g('sc-hit-dice-type');
    c.hitDiceCurrent = gn('sc-hit-dice-cur');

    c.deathSaves = { successes: 0, failures: 0 };
    document.querySelectorAll('[data-ds="success"]').forEach(cb => { if (cb.checked) c.deathSaves.successes++; });
    document.querySelectorAll('[data-ds="fail"]').forEach(cb => { if (cb.checked) c.deathSaves.failures++; });

    // Attacks
    c.attacks = [];
    document.querySelectorAll('#attack-rows tr').forEach(row => {
      const inputs = row.querySelectorAll('input, textarea');
      if (inputs.length >= 5) {
        c.attacks.push({
          name:        inputs[0].value.trim(),
          attackBonus: inputs[1].value.trim(),
          damage:      inputs[2].value.trim(),
          range:       inputs[3].value.trim(),
          notes:       inputs[4].value.trim()
        });
      }
    });

    // Spells
    c.spellcastingClass    = g('sp-class');
    c.spellcastingAbility  = g('sp-ability');
    c.spellSlots = {};
    for (let lvl = 1; lvl <= 9; lvl++) {
      const tot = document.querySelector(`.spell-slot-total[data-slot="${lvl}"]`);
      const usd = document.querySelector(`.spell-slot-used[data-slot="${lvl}"]`);
      c.spellSlots[lvl] = {
        total: tot ? (parseInt(tot.value, 10) || 0) : 0,
        used:  usd ? (parseInt(usd.value, 10) || 0) : 0
      };
    }
    c.spells = [];
    document.querySelectorAll('#spell-rows tr').forEach(row => {
      const inputs  = row.querySelectorAll('input[type="text"], input[type="number"]');
      const checks  = row.querySelectorAll('input[type="checkbox"]');
      const selects = row.querySelectorAll('select');
      if (inputs.length >= 2) {
        c.spells.push({
          prepared:     checks[0] ? checks[0].checked : false,
          level:        inputs[0] ? (parseInt(inputs[0].value, 10) || 0) : 0,
          name:         inputs[1] ? inputs[1].value.trim() : '',
          school:       inputs[2] ? inputs[2].value.trim() : '',
          castingTime:  inputs[3] ? inputs[3].value.trim() : '',
          range:        inputs[4] ? inputs[4].value.trim() : '',
          duration:     inputs[5] ? inputs[5].value.trim() : '',
          concentration: checks[1] ? checks[1].checked : false,
          ritual:       checks[2] ? checks[2].checked : false
        });
      }
    });

    // Equipment
    c.currency = {};
    ['cp','sp','ep','gp','pp'].forEach(k => { c.currency[k] = gn(`eq-${k}`); });
    c.equipment = [];
    document.querySelectorAll('#equip-rows tr').forEach(row => {
      const inputs = row.querySelectorAll('input[type="text"], input[type="number"]');
      const checks = row.querySelectorAll('input[type="checkbox"]');
      if (inputs.length >= 4) {
        c.equipment.push({
          equipped: checks[0] ? checks[0].checked : false,
          name:     inputs[0] ? inputs[0].value.trim() : '',
          qty:      inputs[1] ? (parseInt(inputs[1].value, 10) || 1) : 1,
          weight:   inputs[2] ? (parseFloat(inputs[2].value) || 0) : 0,
          value:    inputs[3] ? inputs[3].value.trim() : '',
          notes:    inputs[4] ? inputs[4].value.trim() : ''
        });
      }
    });

    // Features
    c.features = [];
    document.querySelectorAll('.feature-block').forEach(block => {
      const inputs    = block.querySelectorAll('input[type="text"]');
      const textareas = block.querySelectorAll('textarea');
      c.features.push({
        name:        inputs[0] ? inputs[0].value.trim() : '',
        source:      inputs[1] ? inputs[1].value.trim() : '',
        description: textareas[0] ? textareas[0].value.trim() : ''
      });
    });

    // Journal
    c.personalityTraits   = g('j-traits');
    c.ideals              = g('j-ideals');
    c.bonds               = g('j-bonds');
    c.flaws               = g('j-flaws');
    c.age                 = g('j-age');
    c.height              = g('j-height');
    c.weight              = g('j-weight');
    c.eyes                = g('j-eyes');
    c.skin                = g('j-skin');
    c.hair                = g('j-hair');
    c.appearance          = g('j-appearance');
    c.alliesOrganizations = g('j-allies');
    c.backstory           = g('j-backstory');
    c.notes               = g('j-notes');

    // Conditions — read from checkboxes rendered by _renderConditions
    c.conditions = [];
    document.querySelectorAll('#sheet-conditions input[type="checkbox"]').forEach(cb => {
      if (cb.checked) c.conditions.push(cb.dataset.condition);
    });
  }

  // ── Rest handlers ────────────────────────────────────────────────────────

  _doShortRest() {
    this._formToChar();
    const c = this._char;
    const diceType = parseInt((c.hitDiceType || 'd8').slice(1)) || 8;
    const available = c.hitDiceCurrent || 0;
    if (available <= 0) { alert('No hit dice remaining.'); return; }
    const count = parseInt(prompt(`You have ${available} hit dice (${c.hitDiceType}) available. How many to spend?`, '1'));
    if (!count || count < 1) return;
    const spend = Math.min(count, available);
    const conMod = Math.floor(((c.con || 10) - 10) / 2);
    let total = 0;
    for (let i = 0; i < spend; i++) {
      total += Math.floor(Math.random() * diceType) + 1 + conMod;
    }
    total = Math.max(total, spend);
    c.hitDiceCurrent = available - spend;
    c.currentHp = Math.min((c.currentHp || 0) + total, c.maxHp || 0);
    this._formFromChar();
    if (window._socketEmit) window._socketEmit('dice_roll', { expression: `${spend}${c.hitDiceType}+${conMod * spend}`, label: 'Short Rest — Hit Dice' });
    alert(`Recovered ${total} HP. Current HP: ${c.currentHp}`);
  }

  _doLongRest() {
    if (!confirm('Long rest: restore HP, half hit dice, all spell slots?')) return;
    this._formToChar();
    const c = this._char;
    c.currentHp = c.maxHp;
    const total = parseInt(document.getElementById('sc-hit-dice-total')?.value) || 1;
    c.hitDiceCurrent = Math.min(total, (c.hitDiceCurrent || 0) + Math.max(1, Math.floor(total / 2)));
    // Restore spell slots
    for (const lvl of Object.keys(c.spellSlots || {})) {
      if (c.spellSlots[lvl]) c.spellSlots[lvl].used = 0;
    }
    // Clear conditions that end on long rest
    c.conditions = (c.conditions || []).filter(cond => !['exhausted'].includes(cond));
    c.deathSaves = { successes: 0, failures: 0 };
    this._formFromChar();
    alert('Long rest complete. HP, hit dice, and spell slots restored.');
  }

  // ── Conditions ───────────────────────────────────────────────────────────

  _renderConditions() {
    const grid = document.getElementById('sheet-conditions');
    if (!grid) return;
    const ALL_CONDITIONS = ['blinded','charmed','deafened','exhausted','frightened','grappled',
      'incapacitated','invisible','paralyzed','petrified','poisoned','prone','restrained','stunned','unconscious'];
    const active = new Set(this._char.conditions || []);
    grid.innerHTML = ALL_CONDITIONS.map(cond => `
      <label class="condition-check">
        <input type="checkbox" data-condition="${cond}" ${active.has(cond) ? 'checked' : ''} />
        ${cond.charAt(0).toUpperCase() + cond.slice(1)}
      </label>`).join('');
    // Emit token_status when a condition is toggled
    grid.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', () => {
        const conditions = [];
        grid.querySelectorAll('input:checked').forEach(c => conditions.push(c.dataset.condition));
        this._char.conditions = conditions;
        if (window._socketEmit) window._socketEmit('token_status', { conditions });
      });
    });
  }

  // ── Dynamic row builders ────────────────────────────────────────────────

  _addAttackRow(a = {}) {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td><input type="text" value="${this._esc(a.name||'')}" placeholder="Shortsword" class="table-input" /></td>
      <td><input type="text" value="${this._esc(a.attackBonus||'')}" placeholder="+5" class="table-input-sm" /></td>
      <td><input type="text" value="${this._esc(a.damage||'')}" placeholder="1d6+3 piercing" class="table-input" /></td>
      <td><input type="text" value="${this._esc(a.range||'')}" placeholder="5 ft" class="table-input-sm" /></td>
      <td><input type="text" value="${this._esc(a.notes||'')}" placeholder="Finesse" class="table-input" /></td>
      <td><button class="btn btn-sm btn-warn row-del" type="button">✕</button></td>`;
    document.getElementById('attack-rows').appendChild(row);
  }

  _addSpellRow(sp = {}) {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td><input type="checkbox" ${sp.prepared ? 'checked' : ''} /></td>
      <td><input type="number" value="${Number(sp.level)||0}" min="0" max="9" class="table-input-xs" /></td>
      <td><input type="text" value="${this._esc(sp.name||'')}" placeholder="Fireball" class="table-input" /></td>
      <td><input type="text" value="${this._esc(sp.school||'')}" placeholder="Evocation" class="table-input-sm" /></td>
      <td><input type="text" value="${this._esc(sp.castingTime||'')}" placeholder="1 action" class="table-input-sm" /></td>
      <td><input type="text" value="${this._esc(sp.range||'')}" placeholder="150 ft" class="table-input-sm" /></td>
      <td><input type="text" value="${this._esc(sp.duration||'')}" placeholder="Instantaneous" class="table-input-sm" /></td>
      <td><input type="checkbox" ${sp.concentration ? 'checked' : ''} /></td>
      <td><input type="checkbox" ${sp.ritual ? 'checked' : ''} /></td>
      <td><button class="btn btn-sm btn-warn row-del" type="button">✕</button></td>`;
    document.getElementById('spell-rows').appendChild(row);
  }

  _addEquipRow(it = {}) {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td><input type="checkbox" ${it.equipped ? 'checked' : ''} /></td>
      <td><input type="text" value="${this._esc(it.name||'')}" placeholder="Longsword" class="table-input" /></td>
      <td><input type="number" value="${Number(it.qty)||1}" min="0" class="table-input-xs" /></td>
      <td><input type="number" value="${Number(it.weight)||0}" min="0" step="0.5" class="table-input-xs" /></td>
      <td><input type="text" value="${this._esc(it.value||'')}" placeholder="15 gp" class="table-input-sm" /></td>
      <td><input type="text" value="${this._esc(it.notes||'')}" placeholder="Notes" class="table-input" /></td>
      <td><button class="btn btn-sm btn-warn row-del" type="button">✕</button></td>`;
    document.getElementById('equip-rows').appendChild(row);
  }

  _addFeatureBlock(f = {}) {
    const block = document.createElement('div');
    block.className = 'feature-block';
    block.innerHTML = `
      <div class="feature-header">
        <input type="text" value="${this._esc(f.name||'')}" placeholder="Feature Name" class="feature-name-input" />
        <input type="text" value="${this._esc(f.source||'')}" placeholder="Source (e.g. Fighter 1)" class="feature-source-input" />
        <button class="btn btn-sm btn-warn row-del" type="button">✕</button>
      </div>
      <textarea class="sheet-textarea feature-desc" rows="2" placeholder="Description...">${this._esc(f.description||'')}</textarea>`;
    document.getElementById('feature-list').appendChild(block);
    block.querySelector('.row-del').addEventListener('click', () => block.remove());
  }

  _removeRow(btn, _arr) {
    btn.closest('tr')?.remove();
  }

  _removeFeature(btn) {
    btn.closest('.feature-block')?.remove();
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  _updateEquipWeight() {
    let total = 0;
    document.querySelectorAll('#equip-rows tr').forEach(row => {
      const inputs = row.querySelectorAll('input[type="number"]');
      const qty = inputs[0] ? (parseFloat(inputs[0].value) || 0) : 0;
      const wt  = inputs[1] ? (parseFloat(inputs[1].value) || 0) : 0;
      total += qty * wt;
    });
    document.getElementById('eq-weight-total').textContent = total > 0 ? `Total: ${total.toFixed(1)} lb` : '';
  }

  _populateSelector() {
    const sel = document.getElementById('sheet-char-select');
    const cur = sel.value;
    sel.innerHTML = '<option value="">— select character —</option>';
    this._charList.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.name;
      opt.textContent = `${c.name} (${c.class || '?'} ${c.level || 1})`;
      sel.appendChild(opt);
    });
    if (cur) sel.value = cur;
  }

  _setSaveStatus(msg) {
    const el = document.getElementById('sheet-save-status');
    if (el) el.textContent = msg;
  }

  async _save() {
    this._formToChar();
    if (!this._char.name) {
      this._setSaveStatus('⚠ Character name is required.');
      // Switch to Core tab
      document.querySelector('[data-section="sec-core"]').click();
      return;
    }
    try {
      const res = await fetch('/api/characters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this._char)
      });
      const data = await res.json();
      if (!res.ok) { this._setSaveStatus(`⚠ ${data.error || 'Save failed.'}`); return; }
      this._char = { ...this._char, ...data };
      await this.refreshList();
      document.getElementById('sheet-char-select').value = this._char.name;
      this._setSaveStatus(`✓ Saved ${new Date().toLocaleTimeString()}`);
    } catch {
      this._setSaveStatus('⚠ Network error — not saved.');
    }
  }

  /** HTML-escape a value before inserting into an attribute */
  _esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
