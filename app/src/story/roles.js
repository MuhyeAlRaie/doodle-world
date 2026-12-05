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
  if (profile === 'sway') return 'still';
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
export function assignRoles(characters, { lang = 'ar', rand = Math.random } = {}) {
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
  const take = (role) => {
    if (!pool.length) return null;
    for (const kind of PREFERENCE[role]) {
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
  const hero = size >= 1 ? take('hero') : null;
  const friend = size >= 2 ? take('friend') : null;
  const guide = size >= 3 ? take('guide') : null;
  const trickster = size >= 4 ? take('trickster') : null;
  const helpers = pool.map((m) => Object.assign(m, { role: 'helper' }));

  // Teams: round-robin so every team gets a mix of walkers / flyers / still ones.
  const n = teamCount(helpers.length);
  const teams = [];
  for (let i = 0; i < n; i++) teams.push({ name: TEAM_NAMES[L][i], members: [] });
  if (n) {
    const byKind = ['ground', 'air', 'still'].flatMap((k) => helpers.filter((h) => h.kind === k));
    byKind.forEach((h, i) => {
      teams[i % n].members.push(h);
      h.team = i % n;
    });
  }

  for (const m of members) m.title = ROLE_TITLES[m.role][L];
  const ordered = [hero, friend, guide, trickster].filter(Boolean).concat(helpers);
  return { size, lang: L, hero, friend, guide, trickster, helpers, teams, all: ordered };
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
