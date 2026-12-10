/**
 * Doodle World — Story Mode: correct pronunciation of children's Arabic names.
 *
 * The browser's voice reads unvocalised names by guessing (سارة / عمر / ملك …).
 * config/names-ar.json lists names written WITH tashkeel; before a line is spoken,
 * every cast name found in it is swapped for its vocalised form, so the voice
 * says it correctly. Spelling variants match the same entry:
 *   أحمد = احمد · فاطمة = فاطمه · عبدالله = عبد الله · أي تشكيل يكتبه الطفل يُتجاهل
 * A full name ("أحمد خالد") is looked up as a whole, then word by word.
 *
 * Only the SPOKEN text changes — subtitles keep the name exactly as the child typed it.
 * Only the cast's names are touched, so ordinary words in a line stay as written.
 *
 * Pure functions, unit-tested in tests/names.test.mjs.
 */

const MARKS = /[ً-ٰٟـ]/g; // tashkeel + superscript alef + tatweel
const L = '\\u0621-\\u064A\\u0671-\\u06D3';   // Arabic letters
const M = '\\u064B-\\u065F\\u0670';           // Arabic marks

/** Lookup key: no tashkeel, hamza-alef → ا, ى → ي, ة → ه, no spaces. */
export function nameKey(s) {
  return String(s || '')
    .replace(MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, '');
}

/**
 * @param {{names?:string[], custom?:Object<string,string>}} doc contents of names-ar.json
 * @returns {Map<string,string>} key → vocalised name
 */
export function buildNameDictionary(doc) {
  const dict = new Map();
  for (const n of doc?.names || []) {
    const k = nameKey(n);
    if (k && !dict.has(k)) dict.set(k, String(n).trim());
  }
  for (const [written, spoken] of Object.entries(doc?.custom || {})) {
    const k = nameKey(written);
    if (k && spoken) dict.set(k, String(spoken).trim()); // custom always wins
  }
  return dict;
}

/** How to say one name ("احمد" → "أَحْمَد"); unknown names come back unchanged. */
export function vocalizeName(name, dict) {
  const raw = String(name || '').trim();
  if (!raw || !dict?.size) return raw;
  const whole = dict.get(nameKey(raw));
  if (whole) return whole;
  const words = raw.split(/\s+/);
  if (words.length < 2) return raw;
  // "عبد الله خالد": try two-word compounds first, then single words.
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const pair = i + 1 < words.length ? dict.get(nameKey(words[i] + words[i + 1])) : null;
    if (pair) { out.push(pair); i++; continue; }
    out.push(dict.get(nameKey(words[i])) || words[i]);
  }
  return out.join(' ');
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/**
 * Put the vocalised form of each cast name into a line before it is spoken.
 * A name matches as a whole word, also after a joined و / ف / ب / ل / ك ("وسارة").
 * @param {string} text the line as shown in the subtitle
 * @param {string[]} names the children's names in the story
 * @param {Map<string,string>} dict from buildNameDictionary
 */
export function applyNamePronunciation(text, names, dict) {
  let out = String(text ?? '');
  if (!dict?.size || !names?.length) return out;
  const unique = [...new Set(names.map((n) => String(n || '').trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length); // "عبد الله" before "عبد"
  for (const name of unique) {
    const spoken = vocalizeName(name, dict);
    if (spoken === name) continue;
    const re = new RegExp(`(?<=^|[^${L}${M}]|(?:^|[^${L}${M}])[وفبلك])${escapeRe(name)}(?![${L}${M}])`, 'g');
    out = out.replace(re, spoken);
  }
  return out;
}
