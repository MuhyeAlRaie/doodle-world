/**
 * Doodle World — Story Mode: automatic casting.
 *
 * Takes the drawings that are in the world when "Start the story" is pressed
 * (1–30) and gives every one of them a part. Nobody is left out: the main
 * parts go to a few drawings, everyone else becomes a "helper" and, in big
 * groups, helpers are split into named teams so the story can call them.
 *
 *   1        → hero
 *   2        → hero, friend
 *   3        → hero, friend, wise one
 *   4        → hero, friend, wise one, trickster
 *   5+       → … + helpers
 *   9+       → helpers split into 2–4 teams (≈ 4–8 drawings each)
 *
 * Which drawing gets which part depends on what the child said it is:
 *   ground (walks / hops)            → best hero / friend
 *   still  (flower, house, planet)   → best wise one
 *   air    (flies / swims / floats)  → best trickster
 * Ties are broken randomly, so pressing the button again gives a new cast.
 *
 * Pure module (no DOM, no three.js) — unit-tested in tests/storyRoles.test.mjs.
 */

export const ROLE_IDS = ['hero', 'friend', 'guide', 'trickster', 'helper'];

export const ROLE_TITLES = {
  hero: { ar: 'البطل', en: 'The Hero' },
  friend: { ar: 'الصديق الوفي', en: 'The Best Friend' },
  guide: { ar: 'الحكيم', en: 'The Wise One' },
  trickster: { ar: 'المشاكس الظريف', en: 'The Little Trickster' },
  helper: { ar: 'من الأصدقاء الأبطال', en: 'Hero Helper' },
};

const PREFERENCE = {
  hero: ['ground', 'air', 'still'],
  friend: ['ground', 'air', 'still'],
  guide: ['still', 'air', 'ground'],
  trickster: ['air', 'ground', 'still'],
};

export const KINDS = ['ground', 'air', 'still'];

/**
 * The default parts (used when story.json has no "roles").
 * A story can define its own: "roles": [{ id, title:{ar,en}, prefer:"ground"|"air"|"still", minDrawings, cast:{ar,en} }]
 */
export const DEFAULT_ROLES = ['hero', 'friend', 'guide', 'trickster'].map((id, i) => ({
  id, title: ROLE_TITLES[id], prefer: PREFERENCE[id][0], minDrawings: i + 1,
}));

/** Names that cannot be role ids (they are used by the cast object / story keywords). */
export const RESERVED_ROLE_IDS = ['size', 'lang', 'helpers', 'helper', 'teams', 'all', 'main', 'roles', 'everyone', 'team0', 'team1', 'team2', 'team3', 'helpersCall', 'everyoneCall', 'count'];

/** Normalize story.json "roles" (or the defaults). Order = priority. */
export function storyRoles(story) {
  const list = Array.isArray(story?.roles) && story.roles.length ? story.roles : DEFAULT_ROLES;
  return list.map((r, i) => ({
    id: r.id,
    title: r.title || { ar: r.id, en: r.id },
    prefer: KINDS.includes(r.prefer) ? r.prefer : (PREFERENCE[r.id]?.[0] || 'ground'),
    minDrawings: Number.isFinite(r.minDrawings) && r.minDrawings >= 1 ? r.minDrawings : i + 1,
    cast: r.cast || null,
    pick: r.pick === true, // the operator chooses this drawing before the story starts
    askAge: r.pick === true && r.askAge === true, // …and may type its age (birthday stories)
  }));
}

const FALLBACK_NAMES = {
  ar: ['نجمة', 'بندق', 'فقّوعة', 'زيزو', 'لولو', 'توتو', 'ريشة', 'قمّور', 'سكّرة', 'فرفور', 'شمسة', 'بسبوس',
    'لؤلؤة', 'نونو', 'كركور', 'فلّة', 'بطوط', 'ميمي', 'دودو', 'قزحة', 'سنبلة', 'زهرة', 'بوبو', 'غيمة',
    'ياقوتة', 'كوكو', 'شمعة', 'نسمة', 'مشمش', 'بلبل'],
  en: ['Sparky', 'Hazel', 'Bubbles', 'Ziggy', 'Lulu', 'Tutu', 'Feather', 'Moony', 'Sugar', 'Fizz', 'Sunny', 'Pip',
    'Pearl', 'Nono', 'Coco', 'Jazzy', 'Puddle', 'Mimi', 'Dodo', 'Rainbow', 'Clover', 'Daisy', 'Bobo', 'Cloudy',
    'Ruby', 'Kiki', 'Candle', 'Breezy', 'Apricot', 'Robin'],
};

const TEAM_NAMES = {
  ar: ['فريق النجوم', 'فريق قوس قزح', 'فريق الأقمار', 'فريق الشموس'],
  en: ['Team Stars', 'Team Rainbow', 'Team Moons', 'Team Suns'],
};

/** Movement profile (characterTypes) → story "kind". */
export function kindOfProfile(profile) {
  if (profile === 'sway' || profile === 'seat' || profile === 'cheer') return 'still';
  if (profile === 'fly' || profile === 'float' || profile === 'drift' || profile === 'swim') return 'air';
  return 'ground';
}

/** Fisher–Yates with an injectable RNG. */
function shuffle(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function cleanName(name, maxLen = 24) {
  if (typeof name !== 'string') return '';
  return name.replace(/[\u0000-\u001f<>{}]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/** How many teams for this many helpers (0 = no teams). */
export function teamCount(helpers) {
  if (helpers < 8) return 0;
  if (helpers < 14) return 2;
  if (helpers < 20) return 3;
  return 4;
}

/**
 * Build the cast.
 * @param {Array<{id:string, name?:string|null, profile?:string}>} characters drawings in the world
 * @param {{lang?:'ar'|'en', rand?:() => number}} opts
 * @returns {{
 *   size:number, lang:string,
 *   hero:object|null, friend:object|null, guide:object|null, trickster:object|null,
 *   helpers:object[], teams:Array<{name:string, members:object[]}>, all:object[]
 * }}
 */
export function assignRoles(characters, { lang = 'ar', rand = Math.random, roles = null, helpers: helpersCfg = null, picks = null } = {}) {
  const roleList = storyRoles({ roles });
  const L = lang === 'en' ? 'en' : 'ar';
  const list = (Array.isArray(characters) ? characters : []).filter((c) => c && c.id);
  const seen = new Set();
  const unique = list.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));

  // Display names: the child's first name, else a fun unique nickname.
  const usedNames = new Set();
  const spare = shuffle(FALLBACK_NAMES[L], rand);
  const members = shuffle(unique, rand).map((c) => {
    let name = cleanName(c.name);
    const named = !!name;
    if (!name) {
      name = spare.find((n) => !usedNames.has(n)) || `${L === 'ar' ? 'رسّام' : 'Artist'} ${usedNames.size + 1}`;
    }
    usedNames.add(name);
    return { id: c.id, name, named, kind: kindOfProfile(c.profile), profile: c.profile || 'wander', role: 'helper' };
  });

  const pool = members.slice();
  const take = (role, prefer) => {
    if (!pool.length) return null;
    const order = [prefer, ...KINDS.filter((k) => k !== prefer)];
    for (const kind of order) {
      const i = pool.findIndex((m) => m.kind === kind);
      if (i >= 0) {
        const [m] = pool.splice(i, 1);
        m.role = role;
        return m;
      }
    }
    return null;
  };

  const size = members.length;
  // Parts in order of priority; a part is given only when there are enough drawings for it.
  const byRole = {};
  const mainMembers = [];
  // Parts the operator picked (e.g. the birthday child) are taken first, whatever their kind.
  const picked = {};
  for (const r of roleList) {
    const wanted = picks?.[r.id];
    const i = wanted ? pool.findIndex((m) => m.id === wanted) : -1;
    if (i >= 0) { const [m] = pool.splice(i, 1); m.role = r.id; picked[r.id] = m; }
  }
  for (const r of roleList) {
    const m = picked[r.id] || (size >= r.minDrawings ? take(r.id, r.prefer) : null);
    byRole[r.id] = m;
    if (m) { m.title = r.title[L] || r.title.en || r.id; mainMembers.push(m); }
  }
  const helpers = pool.map((m) => Object.assign(m, { role: 'helper' }));

  // Teams: round-robin so every team gets a mix of walkers / flyers / still ones.
  const n = teamCount(helpers.length);
  const teams = [];
  const teamNames = Array.isArray(helpersCfg?.teams) && helpersCfg.teams.length ? helpersCfg.teams : null;
  for (let i = 0; i < n; i++) {
    const custom = teamNames?.[i % teamNames.length];
    teams.push({ name: custom ? (custom[L] || custom.en || custom.ar) : TEAM_NAMES[L][i], members: [] });
  }
  if (n) {
    const byKind = ['ground', 'air', 'still'].flatMap((k) => helpers.filter((h) => h.kind === k));
    byKind.forEach((h, i) => {
      teams[i % n].members.push(h);
      h.team = i % n;
    });
  }

  const helperTitle = helpersCfg?.title?.[L] || ROLE_TITLES.helper[L];
  for (const m of helpers) m.title = helperTitle;
  const ordered = mainMembers.concat(helpers);
  return { size, lang: L, ...byRole, roles: roleList, helpers, teams, all: ordered };
}

/** "A, B and C" / "أ وب وج" — long lists are shortened to "A, B and 7 more friends". */
export function joinNames(names, lang = 'ar', max = 4) {
  const L = lang === 'en' ? 'en' : 'ar';
  const list = names.filter(Boolean);
  if (!list.length) return '';
  if (list.length > max) {
    const rest = list.length - (max - 1);
    const head = list.slice(0, max - 1);
    return L === 'ar'
      ? `${head.join(' و')} و${rest} أصدقاء آخرين`
      : `${head.join(', ')} and ${rest} more friends`;
  }
  if (list.length === 1) return list[0];
  return L === 'ar'
    ? list.join(' و')
    : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}
