import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nameKey, buildNameDictionary, vocalizeName, applyNamePronunciation } from '../app/src/story/names.js';

const doc = JSON.parse(readFileSync(new URL('../app/config/names-ar.json', import.meta.url), 'utf8'));
const dict = buildNameDictionary(doc);

test('names-ar.json: every name carries tashkeel and keys are unique', () => {
  assert.ok(doc.names.length > 300);
  const seen = new Map();
  for (const n of doc.names) {
    assert.match(n, /[ً-ْ]/, `no tashkeel on "${n}"`);
    const k = nameKey(n);
    assert.ok(!seen.has(k), `"${n}" duplicates "${seen.get(k)}"`);
    seen.set(k, n);
  }
});

test('spelling variants find the same name', () => {
  assert.equal(vocalizeName('احمد', dict), 'أَحْمَد');
  assert.equal(vocalizeName('أحمد', dict), 'أَحْمَد');
  assert.equal(vocalizeName('فاطمه', dict), 'فَاطِمَة');
  assert.equal(vocalizeName('عبدالله', dict), 'عَبْدُ الله');
  assert.equal(vocalizeName('عبد الله', dict), 'عَبْدُ الله');
  assert.equal(vocalizeName('سلمي', dict), 'سَلْمَى');
  assert.equal(vocalizeName('عُمر', dict), 'عُمَر');
});

test('full names and unknown names', () => {
  assert.equal(vocalizeName('أحمد خالد', dict), 'أَحْمَد خَالِد');
  assert.equal(vocalizeName('عبد الرحمن علي', dict), 'عَبْدُ الرَّحْمَن عَلِيّ');
  assert.equal(vocalizeName('Adam', dict), 'Adam');
  assert.equal(vocalizeName('زمرد', dict), 'زمرد');
});

test('custom entries win', () => {
  const d = buildNameDictionary({ names: ['مَلَك'], custom: { 'ملك': 'مَالِك' } });
  assert.equal(vocalizeName('ملك', d), 'مَالِك');
});

test('only whole cast names in the spoken line change', () => {
  const line = 'ركض احمد نحو النجمة وقال: وأنا معك يا سارة! وسارة ضحكت.';
  assert.equal(applyNamePronunciation(line, ['احمد', 'سارة'], dict),
    'ركض أَحْمَد نحو النجمة وقال: وأنا معك يا سَارَة! وسَارَة ضحكت.');
  // "علي" inside "عليك" is not a name.
  assert.equal(applyNamePronunciation('سلّم عليك علي.', ['علي'], dict), 'سلّم عليك عَلِيّ.');
  // Words that are not cast names stay as they are.
  assert.equal(applyNamePronunciation('كان النور جميلاً', ['سارة'], dict), 'كان النور جميلاً');
  // English lines are untouched.
  assert.equal(applyNamePronunciation('Adam ran home', ['Adam'], dict), 'Adam ran home');
});
