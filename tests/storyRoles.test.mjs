import test from 'node:test';
import assert from 'node:assert/strict';
import { assignRoles, joinNames, teamCount, kindOfProfile } from '../app/src/story/roles.js';
import { STORIES, STORY_IDS, sceneApplies, fillText, storyForWorld } from '../app/src/story/scripts.js';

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

test('story chosen by world', () => {
  assert.equal(storyForWorld({ environment: { builder: 'underwater' } }), 'coral-treasure');
  assert.equal(storyForWorld({ environment: { builder: 'space' } }), 'moon-trip');
  assert.equal(storyForWorld({ environment: { builder: 'garden' } }), 'lost-star');
  assert.equal(storyForWorld({ story: 'moon-trip', environment: { builder: 'garden' } }), 'moon-trip');
  assert.equal(storyForWorld({ environment: { builder: 'garden' } }, 'coral-treasure'), 'coral-treasure');
});
