'use strict';

const fs = require('fs');
const { PDFDocument } = require('pdf-lib');
const pdfParse = require('pdf-parse');

/**
 * Known AcroForm field names used in the official WotC fillable character sheet.
 * Values are the target character object keys.
 */
const ACROFORM_MAP = {
  'CharacterName':   'name',
  'CharacterName 2': 'name',
  'ClassLevel':      '_classLevel',   // e.g. "Fighter 3" — split later
  'Race ':           'race',
  'Race':            'race',
  'STR':             'str',
  'DEX':             'dex',
  'CON':             'con',
  'INT':             'int',
  'WIS':             'wis',
  'CHA':             'cha',
  'HPMax':           'hp',
  'AC':              'ac',
  'Lvl':             'level',
  'XP':              '_xp',
  'Background':      'background',
};

/** Attempt to parse an official WotC fillable PDF using AcroForm fields. */
async function tryAcroForm(buffer) {
  const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const form = pdfDoc.getForm();
  const fields = form.getFields();
  if (fields.length === 0) return null;

  const result = {};
  for (const field of fields) {
    const name = field.getName();
    const key = ACROFORM_MAP[name];
    if (!key) continue;
    try {
      const val = field.getText ? field.getText() : null;
      if (val !== null && val !== undefined && val !== '') {
        result[key] = val.trim();
      }
    } catch {
      // field may not support getText (e.g. checkbox)
    }
  }

  if (!result.name) return null; // nothing useful

  // Parse "Fighter 3" → class + level
  if (result._classLevel) {
    const m = result._classLevel.match(/^([A-Za-z\s]+?)\s+(\d+)$/);
    if (m) {
      result.class = m[1].trim();
      result.level = parseInt(m[2], 10);
    } else {
      result.class = result._classLevel;
    }
    delete result._classLevel;
  }
  delete result._xp;

  // Coerce numbers
  for (const num of ['level','str','dex','con','int','wis','cha','hp','ac']) {
    if (result[num] !== undefined) result[num] = parseInt(result[num], 10) || result[num];
  }

  result.parsed = true;
  return result;
}

/** Regex patterns for text-extracted PDF fallback. */
const TEXT_PATTERNS = [
  { key: 'name',  re: /character\s+name[:\s]+([A-Za-z ''-]+)/i },
  { key: 'race',  re: /\brace[:\s]+([A-Za-z '-]+)/i },
  { key: 'class', re: /(?:class|class\s*&?\s*level)[:\s]+([A-Za-z '-]+?)\s*(\d+)?/i },
  { key: 'level', re: /\blevel[:\s]+(\d+)/i },
  { key: 'hp',    re: /(?:hit\s*point\s*maximum|hp\s*max)[:\s]+(\d+)/i },
  { key: 'ac',    re: /armor\s*class[:\s]+(\d+)/i },
  { key: 'str',   re: /strength[:\s]+(\d+)/i },
  { key: 'dex',   re: /dexterity[:\s]+(\d+)/i },
  { key: 'con',   re: /constitution[:\s]+(\d+)/i },
  { key: 'int',   re: /intelligence[:\s]+(\d+)/i },
  { key: 'wis',   re: /wisdom[:\s]+(\d+)/i },
  { key: 'cha',   re: /charisma[:\s]+(\d+)/i },
];

async function tryTextExtraction(buffer) {
  const data = await pdfParse(buffer);
  const text = data.text || '';
  if (!text.trim()) return null;

  const result = {};
  for (const { key, re } of TEXT_PATTERNS) {
    const m = text.match(re);
    if (m && m[1]) {
      result[key] = m[1].trim();
    }
    // Grab level from class pattern if not found separately
    if (key === 'class' && m && m[2] && !result.level) {
      result.level = parseInt(m[2], 10);
    }
  }

  // Coerce numbers
  for (const num of ['level','str','dex','con','int','wis','cha','hp','ac']) {
    if (result[num] !== undefined) result[num] = parseInt(result[num], 10) || result[num];
  }

  if (!result.name) return null;
  result.parsed = true;
  return result;
}

/**
 * Parse a character sheet PDF. Returns a partial character object.
 * `parsed: false` if nothing useful could be extracted.
 */
async function parseCharacterPDF(filePath) {
  let buffer;
  try {
    buffer = fs.readFileSync(filePath);
  } catch {
    return { parsed: false, error: 'Could not read file.' };
  }

  // 1. Try AcroForm fields (official WotC fillable PDF)
  try {
    const acro = await tryAcroForm(buffer);
    if (acro) return acro;
  } catch {
    // fall through
  }

  // 2. Try text extraction + regex
  try {
    const text = await tryTextExtraction(buffer);
    if (text) return text;
  } catch {
    // fall through
  }

  // 3. Graceful failure
  return { parsed: false, error: 'Could not extract character data from PDF. Please fill in manually.' };
}

module.exports = { parseCharacterPDF };
