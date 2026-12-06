import test from 'node:test';
import assert from 'node:assert/strict';
import { assignRoles, joinNames, teamCount, kindOfProfile } from '../app/src/story/roles.js';
import { readFileSync, readdirSync } from 'node:fs';
import { sceneApplies, fillText, storyForWorld, validateStory, validateStage } from '../app/src/story/storyFormat.js';
import { prettyJson } from '../app/src/story/prettyJson.js';

const dir = new URL('../app/stories/', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, dir), 'utf8'));
const STORY_IDS = read('index.json').stories;
const STORIES = Object.fromEntries(STORY_IDS.map((id) => [id, read(`${id}/story.json`)]));
const STAGES = Object.fromEntries(STORY_IDS.map((id) => [id, read(`${id}/stage.json`)]));

const seeded = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const make = (n, profiles = ['wander', 'fly', 'sway', 'hop']) => Array.from({ length: n }, (_, i) => ({
  id: `c${i}`, name: i % 3 === 0 ? null : `Kid${i}`, profile: profiles[i % profiles.length],
}));

test('every drawing gets exactly one part, for 1 to 30 drawings', () => {
  for (let n = 1; n <= 30; n++) {
    const cast = assignRoles(make(n), { lang: 'en', rand: seeded(n) });
    assert.equal(cast.size, n);
    assert.equal(cast.all.length, n);
    assert.equal(new Set(cast.all.map((m) => m.id)).size, n);
    const mains = ['hero', 'friend', 'guide', 'trickster'].filter((r) => cast[r]);
    assert.equal(mains.length, Math.min(n, 4));
    assert.equal(cast.helpers.length, Math.max(0, n - 4));
    if (cast.teams.length) {
      assert.equal(cast.teams.reduce((s, t) => s + t.members.length, 0), cast.helpers.length);
      for (const t of cast.teams) assert.ok(t.members.length >= 2);
    }
  }
});

test('role tiers by group size', () => {
  assert.equal(assignRoles(make(1)).friend, null);
  assert.ok(assignRoles(make(2)).friend);
  assert.equal(assignRoles(make(2)).guide, null);
  assert.ok(assignRoles(make(4)).trickster);
  assert.equal(assignRoles(make(7)).teams.length, 0);
  assert.equal(teamCount(8), 2);
  assert.equal(teamCount(26), 4);
  assert.equal(assignRoles(make(30)).teams.length, 4);
});

test('parts follow what the child drew', () => {
  const kids = [
    { id: 'a', name: 'Flower', profile: 'sway' },
    { id: 'b', name: 'Bird', profile: 'fly' },
    { id: 'c', name: 'Cat', profile: 'wander' },
    { id: 'd', name: 'Bunny', profile: 'hop' },
  ];
  for (let s = 1; s < 20; s++) {
    const cast = assignRoles(kids, { rand: seeded(s) });
    assert.equal(cast.guide.name, 'Flower');
    assert.equal(cast.trickster.name, 'Bird');
    assert.ok(['Cat', 'Bunny'].includes(cast.hero.name));
  }
  assert.equal(kindOfProfile('swim'), 'air');
  assert.equal(kindOfProfile('sway'), 'still');
  assert.equal(kindOfProfile('hop'), 'ground');
});

test('unnamed drawings get unique friendly names; names are cleaned', () => {
  const cast = assignRoles([...make(12).map((c) => ({ ...c, name: null })), { id: 'x', name: '  <b>Sara</b>  ' }], { lang: 'ar' });
  const names = cast.all.map((m) => m.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.includes('bSara/b'));
  assert.ok(names.every((n) => n && !/[<>{}]/.test(n)));
});

test('joinNames in both languages', () => {
  assert.equal(joinNames(['A', 'B', 'C'], 'en'), 'A, B and C');
  assert.equal(joinNames(['سارة', 'علي'], 'ar'), 'سارة وعلي');
  assert.match(joinNames(['A', 'B', 'C', 'D', 'E', 'F'], 'en', 4), /and 3 more friends$/);
});

test('stories: every scene has text in both languages and valid placeholders', () => {
  const allowed = new Set(['hero', 'friend', 'guide', 'trickster', 'helpersCall', 'everyoneCall', 'count']);
  for (const id of STORY_IDS) {
    const st = STORIES[id];
    assert.ok(st.title.ar && st.title.en);
    for (const sc of st.scenes) {
      for (const line of sc.say || []) {
        assert.ok(line.ar && line.en, `${id}: missing language`);
        for (const lang of ['ar', 'en']) {
          for (const [, k] of line[lang].matchAll(/\{(\w+)\}/g)) assert.ok(allowed.has(k), `${id}: unknown {${k}}`);
          assert.ok(line[lang].length < 190, `${id}: line too long for the narrator`);
        }
        // A line may only name a part the scene guarantees.
        for (const role of ['friend', 'guide', 'trickster']) {
          if (line.en.includes(`{${role}}`)) assert.ok((sc.requires || []).includes(role), `${id}: {${role}} without requires`);
        }
      }
    }
  }
});

test('stories play for any group size with no empty placeholders', () => {
  for (const id of STORY_IDS) {
    for (const n of [1, 2, 3, 4, 5, 9, 17, 30]) {
      const cast = assignRoles(make(n), { lang: 'ar', rand: seeded(n) });
      const vars = { hero: cast.hero?.name, friend: cast.friend?.name, guide: cast.guide?.name, trickster: cast.trickster?.name, helpersCall: 'x', everyoneCall: 'y', count: n };
      const scenes = STORIES[id].scenes.filter((s) => s.cast || sceneApplies(s, cast));
      assert.ok(scenes.length >= 6, `${id} with ${n}: too few scenes`);
      for (const s of scenes) for (const l of s.say || []) assert.ok(!/\{\w+\}/.test(fillText(l.ar, vars)), `${id}/${n}: ${l.ar}`);
    }
  }
});

test('story chosen by world: panel → world.json → story.worlds → type', () => {
  const list = STORY_IDS.map((id) => ({ id, worlds: STORIES[id].worlds }));
  assert.equal(storyForWorld(list, { id: 'underwater-adventure', environment: { builder: 'underwater' } }), 'coral-treasure');
  assert.equal(storyForWorld(list, { id: 'outer-space', environment: { builder: 'space' } }), 'moon-trip');
  assert.equal(storyForWorld(list, { id: 'magical-garden', environment: { builder: 'garden' } }), 'lost-star');
  assert.equal(storyForWorld(list, { id: 'uno-cafe' }), 'cafe-party');
  assert.equal(storyForWorld(list, { id: 'x', story: 'moon-trip' }), 'moon-trip');
  assert.equal(storyForWorld(list, { id: 'magical-garden' }, 'coral-treasure'), 'coral-treasure');
  assert.equal(storyForWorld(list, { id: 'brand-new-world' }), 'lost-star');
});

test('every story folder passes the checker (npm run check-stories)', () => {
  const worldIds = JSON.parse(readFileSync(new URL('../app/worlds/index.json', import.meta.url), 'utf8')).worlds;
  for (const id of STORY_IDS) {
    const st = validateStage(STAGES[id]);
    const sr = validateStory(STORIES[id], STAGES[id], { worldIds });
    assert.deepEqual([...st.errors, ...sr.errors], [], id);
  }
});

test('checker catches common mistakes with a clear message', () => {
  const stage = { type: 'builtin', builtin: 'starry-valley', marks: { front: { x: 0, z: 0 } } };
  const story = { title: { ar: 'أ', en: 'A' }, scenes: [
    { say: [{ ar: 'مرحبا {friend}', en: 'Hi {frend}' }], start: [{ do: 'move', who: 'hero', to: 'nowhere' }, { do: 'effect', name: 'boom' }, { do: 'object', name: 'castle' }] },
  ] };
  const { errors } = validateStory(story, stage);
  const all = errors.join('\n');
  assert.match(all, /requires/);
  assert.match(all, /\{frend\}/);
  assert.match(all, /nowhere/);
  assert.match(all, /boom/);
  assert.match(all, /castle/);
  assert.ok(validateStage({ type: 'html' }).errors.length);
});

test('prettyJson round-trips and keeps short things on one line', () => {
  for (const id of STORY_IDS) {
    const txt = prettyJson(STORIES[id]);
    assert.deepEqual(JSON.parse(txt), STORIES[id]);
  }
  assert.equal(prettyJson({ a: [1, 2], b: 'x' }), '{ "a": [1, 2], "b": "x" }\n');
});

test('custom roles: a story can define its own parts', async () => {
  const roles = [
    { id: 'king', title: { ar: 'الملك', en: 'The King' }, prefer: 'still', minDrawings: 1 },
    { id: 'princess', title: { ar: 'الأميرة', en: 'The Princess' }, prefer: 'ground', minDrawings: 2 },
    { id: 'dragon', title: { ar: 'التنين', en: 'The Dragon' }, prefer: 'air', minDrawings: 3 },
    { id: 'knight', title: { ar: 'الفارس', en: 'The Knight' }, prefer: 'ground', minDrawings: 6 },
  ];
  const helpers = { title: { ar: 'أهل المملكة', en: 'Villager' }, teams: [{ ar: 'الفرسان', en: 'Knights' }, { ar: 'الحرّاس', en: 'Guards' }] };
  const kids = [
    { id: 'a', name: 'Flower', profile: 'sway' }, { id: 'b', name: 'Bird', profile: 'fly' },
    { id: 'c', name: 'Cat', profile: 'wander' }, { id: 'd', name: 'Bunny', profile: 'hop' }, { id: 'e', name: 'Dog', profile: 'wander' },
  ];
  const c3 = assignRoles(kids.slice(0, 3), { roles, helpers, lang: 'ar' });
  assert.equal(c3.king.name, 'Flower');
  assert.equal(c3.dragon.name, 'Bird');
  assert.equal(c3.princess.name, 'Cat');
  assert.equal(c3.hero, undefined);
  assert.equal(c3.king.title, 'الملك');
  const c5 = assignRoles(kids, { roles, helpers, lang: 'ar' });
  assert.equal(c5.knight, null);               // needs 6 drawings
  assert.equal(c5.helpers.length, 2);
  assert.equal(c5.helpers[0].title, 'أهل المملكة');
  const c20 = assignRoles(make(20), { roles, helpers, lang: 'en' });
  assert.ok(c20.knight);
  assert.deepEqual(c20.teams.map((t) => t.name).slice(0, 2), ['Knights', 'Guards']);

  const stage = { type: 'builtin', builtin: 'starry-valley', marks: { front: { x: 0, z: 0 } } };
  const ok = { title: { ar: 'أ', en: 'A' }, roles, helpers, scenes: [
    { say: [{ ar: 'عاش {king} في قصر', en: '{king} lived in a castle' }], start: [{ do: 'jump', who: 'king' }] },
    { requires: ['dragon'], say: [{ ar: 'طار {dragon}', en: '{dragon} flew' }], start: [{ do: 'chase', who: 'dragon' }, { do: 'chase', who: ['princess'], target: 'dragon' }] },
  ] };
  assert.deepEqual(validateStory(ok, stage).errors, []);
  const bad = JSON.parse(JSON.stringify(ok));
  bad.roles.push({ id: 'all', title: { ar: 'x', en: 'x' } });
  bad.scenes[0].say[0].ar = 'جاء {dragon} و{hero}';
  bad.scenes[0].start.push({ do: 'jump', who: 'hero' });
  const msgs = validateStory(bad, stage).errors.join('\n');
  assert.match(msgs, /محجوز/);
  assert.match(msgs, /dragon/);     // dragon used without requires
  assert.match(msgs, /\{hero\}/);   // default role not in this story
  assert.match(msgs, /who "hero"/);
});
