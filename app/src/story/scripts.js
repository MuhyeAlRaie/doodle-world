/**
 * Doodle World — Story Mode: the stories (data only, Arabic + English).
 *
 * A story = a stage (environment, see stages.js) + a list of scenes.
 * Each scene:
 *   requires: ['friend', 'helpers', …]  skip the scene if that part has nobody (small groups)
 *   when:     'solo' | 'group'           only for 1 drawing / for 2+ drawings
 *   mood:     'day' | 'dusk' | 'night' | 'dark' | 'bright'  stage lighting
 *   act:      1 | 2                       stage part (moon story: launch planet → moon)
 *   camera:   { shot: 'wide' } | { shot: 'focus', on: ['hero', …] }
 *   start:    actions that start with the narration
 *   say:      narration lines, read one after another (keep each line short)
 *   end:      actions after the narration
 *   hold:     extra pause (ms) at the end of the scene
 *   cast:     true → the automatic "cast reveal" (every child hears their name)
 *
 * Actions: { do, who, to, name, target, ms }
 *   do:  gather | move | jump | celebrate | wiggle | spin | hide | show | chase | effect | sfx | wait
 *   who: hero | friend | guide | trickster | main | helpers | team0…team3 | all  (or a list)
 *   to:  a stage mark (stages.js → marks)
 *
 * Text placeholders: {hero} {friend} {guide} {trickster} {helpersCall} {everyoneCall} {count}
 *
 * Arabic lines use the masculine generic (البطل، صديق) — the phone does not ask
 * for boy/girl yet.
 */

export const STORY_COMMON = {
  subtitle: {
    ar: 'قصة من بطولة {count} من الرسّامين الصغار',
    en: 'A story starring {count} little artists',
  },
  subtitleSolo: { ar: 'قصة من بطولة {hero}', en: 'A story starring {hero}' },
  castIntro: { ar: 'والآن… تعرّفوا على أبطال قصتنا!', en: 'And now… meet the stars of our story!' },
  cast: {
    hero: { ar: 'في دور البطل… {name}!', en: 'Starring as the hero… {name}!' },
    friend: { ar: 'وفي دور الصديق الوفي… {name}!', en: 'As the best friend… {name}!' },
    guide: { ar: 'وفي دور الحكيم… {name}!', en: 'As the wise one… {name}!' },
    trickster: { ar: 'وفي دور المشاكس الظريف… {name}!', en: 'And as the little trickster… {name}!' },
    helpers: { ar: 'ومعهم الأصدقاء الأبطال: {names}!', en: 'With their hero friends: {names}!' },
    team: { ar: '{team}: {names}!', en: '{team}: {names}!' },
  },
  credits: { ar: 'بطولة', en: 'Starring' },
  theEnd: { ar: 'النهاية', en: 'The End' },
  clap: { ar: 'صفّقوا لأبطالنا!', en: 'Give our heroes a big clap!' },
};

export const STORIES = {
  // ───────────────────────────────────────────── 1. The Lost Star
  'lost-star': {
    id: 'lost-star',
    stage: 'starry-valley',
    title: { ar: 'النجمة الضائعة', en: 'The Lost Star' },
    music: { chord: [261.63, 329.63, 392.0, 523.25], tempo: 0.42 },
    scenes: [
      {
        mood: 'dusk', camera: { shot: 'wide' },
        start: [{ do: 'gather', who: 'helpers', to: 'village' }],
        say: [{ ar: 'كان يا ما كان، في وادٍ سحريٍّ بعيد، عاش أصدقاءٌ رسمتهم أيادٍ صغيرة.', en: 'Once upon a time, in a faraway magic valley, lived friends drawn by little hands.' }],
      },
      { cast: true },
      {
        mood: 'dusk', camera: { shot: 'wide' },
        start: [{ do: 'gather', who: 'main', to: 'front' }, { do: 'celebrate', who: 'all' }],
        say: [{ ar: 'كانوا يلعبون معاً كل يوم، ويضحكون تحت سماءٍ مليئةٍ بالنجوم.', en: 'They played together every day and laughed under a sky full of stars.' }],
      },
      {
        mood: 'night', camera: { shot: 'wide' },
        start: [{ do: 'effect', name: 'starFall' }, { do: 'sfx', name: 'whoosh' }],
        say: [{ ar: 'وفي ليلةٍ هادئة… سقطت نجمةٌ صغيرة من السماء، وانطفأ نورها!', en: 'One quiet night… a little star fell from the sky, and its light went out!' }],
        end: [{ do: 'wiggle', who: 'all' }],
      },
      {
        mood: 'night', camera: { shot: 'focus', on: ['hero'] },
        start: [{ do: 'move', who: 'hero', to: 'starSpot' }],
        say: [{ ar: 'ركض {hero} نحو النجمة وقال: لا تحزني يا نجمة، سنعيدك إلى السماء!', en: '{hero} ran to the star and said: Don’t be sad, little star, we will take you home!' }],
        end: [{ do: 'jump', who: 'hero' }],
      },
      {
        requires: ['friend'], mood: 'night', camera: { shot: 'focus', on: ['hero', 'friend'] },
        start: [{ do: 'move', who: 'friend', to: 'besideStar' }],
        say: [{ ar: 'وجاء {friend} مسرعاً وقال: وأنا معك يا {hero}! هيا نبحث عن طريقة!', en: '{friend} hurried over: I’m with you, {hero}! Let’s find a way!' }],
        end: [{ do: 'jump', who: 'friend' }],
      },
      {
        requires: ['guide'], mood: 'night', camera: { shot: 'focus', on: ['guide', 'hero', 'friend'] },
        start: [{ do: 'move', who: 'guide', to: 'guideSpot' }, { do: 'effect', name: 'glow', target: 'guide' }],
        say: [
          { ar: 'ذهب الصديقان إلى {guide} الحكيم، فقال بهدوء:', en: 'The two friends went to {guide}, the wise one, who said softly:' },
          { ar: 'النجمة تعود إلى السماء… إذا ضحك كل الأصدقاء معاً!', en: 'The star goes back to the sky… when all the friends laugh together!' },
        ],
      },
      {
        when: 'solo', mood: 'night', camera: { shot: 'focus', on: ['hero'] },
        say: [{ ar: 'فكّر {hero} قليلاً، ثم تذكّر أن النجوم تحب الضحك!', en: '{hero} thought for a moment… and remembered that stars love laughter!' }],
      },
      {
        requires: ['trickster'], mood: 'night', camera: { shot: 'wide' },
        start: [{ do: 'effect', name: 'starGrab', target: 'trickster' }, { do: 'chase', who: 'trickster' }, { do: 'sfx', name: 'giggle' }],
        say: [{ ar: 'لكنّ {trickster} المشاكس خطف النجمة وطار بها وهو يضحك: امسكوني إن استطعتم!', en: 'But {trickster} the trickster grabbed the star and zoomed away, giggling: Catch me if you can!' }],
        end: [{ do: 'chase', who: ['hero', 'friend'], target: 'trickster' }],
      },
      {
        requires: ['trickster'], mood: 'night', camera: { shot: 'focus', on: ['trickster', 'hero'] },
        start: [{ do: 'move', who: 'trickster', to: 'starSpot' }, { do: 'move', who: ['hero', 'friend'], to: 'besideStar' }, { do: 'effect', name: 'starDrop' }],
        say: [{ ar: 'ثم توقّف {trickster} وقال: كنتُ أمزح! خذوا النجمة… أريد أن أضحك معكم!', en: 'Then {trickster} stopped: I was only joking! Here’s the star… I want to laugh with you!' }],
        end: [{ do: 'spin', who: 'trickster' }],
      },
      {
        requires: ['helpers'], mood: 'night', camera: { shot: 'wide' },
        start: [{ do: 'gather', who: 'helpers', to: 'front2' }, { do: 'sfx', name: 'pop' }],
        say: [{ ar: 'ونادى {hero} كلَّ الأصدقاء: {helpersCall}… تعالوا نضحك معاً!', en: '{hero} called everyone: {helpersCall}… come and laugh with us!' }],
        end: [{ do: 'jump', who: 'helpers' }],
      },
      {
        mood: 'night', camera: { shot: 'wide' },
        say: [{ ar: 'هيا يا أصدقاء… اضحكوا معنا بصوتٍ عالٍ: ها ها ها!', en: 'Come on, everyone… laugh out loud with us: ha ha ha!' }],
        start: [{ do: 'celebrate', who: 'all' }, { do: 'sfx', name: 'giggle' }],
      },
      {
        mood: 'bright', camera: { shot: 'wide' },
        start: [{ do: 'effect', name: 'starRise' }, { do: 'sfx', name: 'sparkle' }, { do: 'celebrate', who: 'all' }],
        say: [{ ar: 'فارتفعت النجمة عالياً… عالياً… وأضاءت السماء من جديد!', en: 'And the star rose up… up… and lit the whole sky again!' }],
      },
      {
        mood: 'bright', camera: { shot: 'wide' },
        start: [{ do: 'sfx', name: 'fanfare' }],
        say: [{ ar: 'ومنذ ذلك اليوم، كلما لمعت نجمة، تذكّر الجميع أن الأصدقاء معاً أقوى.', en: 'Since that day, whenever a star twinkles, everyone remembers: friends are stronger together.' }],
        hold: 600,
      },
    ],
  },

  // ───────────────────────────────────────────── 2. The Coral Treasure
  'coral-treasure': {
    id: 'coral-treasure',
    stage: 'coral-reef',
    title: { ar: 'كنز الشعاب المرجانية', en: 'The Coral Treasure' },
    music: { chord: [220.0, 277.18, 329.63, 440.0], tempo: 0.5 },
    scenes: [
      {
        mood: 'day', camera: { shot: 'wide' },
        start: [{ do: 'gather', who: 'helpers', to: 'village' }],
        say: [{ ar: 'في أعماق البحر الأزرق، بين الشعاب المرجانية الملوّنة، عاش أصدقاءٌ رائعون.', en: 'Deep in the blue sea, among colorful coral reefs, lived some wonderful friends.' }],
      },
      { cast: true },
      {
        mood: 'day', camera: { shot: 'wide' },
        start: [{ do: 'gather', who: 'main', to: 'front' }, { do: 'celebrate', who: 'all' }, { do: 'sfx', name: 'bubbles' }],
        say: [{ ar: 'كانوا يسبحون ويلعبون بين الفقاعات كل يوم.', en: 'Every day they swam and played among the bubbles.' }],
      },
      {
        mood: 'day', camera: { shot: 'focus', on: ['hero'] },
        start: [{ do: 'move', who: 'hero', to: 'bottleSpot' }, { do: 'effect', name: 'bottle' }, { do: 'sfx', name: 'whoosh' }],
        say: [{ ar: 'وفي يومٍ من الأيام، وجد {hero} زجاجةً قديمة… وفي داخلها خريطةُ كنز!', en: 'One day, {hero} found an old bottle… and inside it was a treasure map!' }],
        end: [{ do: 'jump', who: 'hero' }],
      },
      {
        requires: ['friend'], mood: 'day', camera: { shot: 'focus', on: ['hero', 'friend'] },
        start: [{ do: 'move', who: 'friend', to: 'besideBottle' }],
        say: [{ ar: 'صاح {friend}: يا لها من مغامرة! هيا نبحث عن الكنز معاً!', en: '{friend} shouted: What an adventure! Let’s find the treasure together!' }],
        end: [{ do: 'spin', who: 'friend' }],
      },
      {
        requires: ['guide'], mood: 'day', camera: { shot: 'focus', on: ['guide', 'hero'] },
        start: [{ do: 'move', who: 'guide', to: 'guideSpot' }, { do: 'effect', name: 'glow', target: 'guide' }],
        say: [
          { ar: 'سأل الصديقان {guide} الحكيم عن الخريطة، فقال:', en: 'The friends asked {guide}, the wise one, about the map. The answer was:' },
          { ar: 'الكنز خلف الصخرة الكبيرة… ولن يفتحه إلا فريقٌ متعاون!', en: 'The treasure is behind the big rock… and only a team that works together can open it!' },
        ],
      },
      {
        requires: ['trickster'], mood: 'dark', camera: { shot: 'wide' },
        start: [{ do: 'effect', name: 'inkCloud', target: 'trickster' }, { do: 'chase', who: 'trickster' }, { do: 'sfx', name: 'giggle' }],
        say: [{ ar: 'فجأة! نفخ {trickster} المشاكس غيمةً من الحبر… فصار كل شيءٍ مظلماً!', en: 'Suddenly! {trickster} the trickster puffed a cloud of ink… and everything went dark!' }],
        end: [{ do: 'wiggle', who: 'all' }],
      },
      {
        requires: ['trickster'], mood: 'day', camera: { shot: 'focus', on: ['trickster', 'hero'] },
        start: [{ do: 'move', who: 'trickster', to: 'rockSpot' }],
        say: [{ ar: 'ثم ضحك {trickster} وقال: آسف، كانت مزحةً صغيرة! تعالوا، سأدلّكم على الطريق!', en: 'Then {trickster} laughed: Sorry, just a little joke! Come, I’ll show you the way!' }],
        end: [{ do: 'spin', who: 'trickster' }],
      },
      {
        requires: ['helpers'], mood: 'day', camera: { shot: 'wide' },
        start: [{ do: 'gather', who: 'helpers', to: 'chain' }, { do: 'sfx', name: 'pop' }],
        say: [{ ar: 'واصطفّ {helpersCall} في سلسلةٍ طويلة لدفع الصخرة الكبيرة!', en: '{helpersCall} lined up in one long chain to push the big rock!' }],
      },
      {
        mood: 'day', camera: { shot: 'wide' },
        start: [{ do: 'gather', who: 'main', to: 'front2' }],
        say: [{ ar: 'هيا عدّوا معنا بصوتٍ عالٍ: واحد… اثنان… ثلاثة… ادفعوا!', en: 'Count with us out loud: one… two… three… push!' }],
        end: [{ do: 'effect', name: 'rockMove' }, { do: 'sfx', name: 'rumble' }, { do: 'jump', who: 'all' }],
        hold: 900,
      },
      {
        mood: 'bright', camera: { shot: 'wide' },
        start: [{ do: 'effect', name: 'chestOpen' }, { do: 'sfx', name: 'sparkle' }, { do: 'celebrate', who: 'all' }],
        say: [{ ar: 'انفتح الصندوق… وكان في داخله ألوانٌ سحرية! الألوان التي رسمت كل واحدٍ منهم!', en: 'The chest opened… and inside were magic colors! The very colors that drew each one of them!' }],
      },
      {
        mood: 'bright', camera: { shot: 'wide' },
        start: [{ do: 'sfx', name: 'fanfare' }, { do: 'celebrate', who: 'all' }],
        say: [{ ar: 'وعرف الأصدقاء أن أجمل كنزٍ في البحر… هو الخيال، والأصدقاء.', en: 'And the friends learned that the best treasure in the sea… is imagination, and friends.' }],
        hold: 600,
      },
    ],
  },

  // ───────────────────────────────────────────── 3. Trip to the Moon
  'moon-trip': {
    id: 'moon-trip',
    stage: 'moon-base',
    title: { ar: 'رحلة إلى القمر', en: 'Trip to the Moon' },
    music: { chord: [196.0, 246.94, 293.66, 392.0], tempo: 0.46 },
    scenes: [
      {
        act: 1, mood: 'dusk', camera: { shot: 'wide' },
        start: [{ do: 'gather', who: 'helpers', to: 'village' }],
        say: [{ ar: 'على كوكبٍ صغيرٍ ملوّن، عاش أصدقاءٌ يحلمون بزيارة القمر.', en: 'On a tiny colorful planet lived friends who dreamed of visiting the Moon.' }],
      },
      { cast: true },
      {
        act: 1, mood: 'dusk', camera: { shot: 'focus', on: ['hero'] },
        start: [{ do: 'gather', who: 'main', to: 'front' }, { do: 'move', who: 'hero', to: 'rocketSide' }, { do: 'effect', name: 'rocketShine' }],
        say: [{ ar: 'قال {hero}: اليوم… سنطير بالصاروخ إلى القمر!', en: '{hero} said: Today… we fly our rocket to the Moon!' }],
        end: [{ do: 'jump', who: 'hero' }],
      },
      {
        requires: ['friend'], act: 1, mood: 'dusk', camera: { shot: 'focus', on: ['hero', 'friend'] },
        start: [{ do: 'move', who: 'friend', to: 'rocketSide2' }, { do: 'sfx', name: 'pop' }],
        say: [{ ar: 'وأحضر {friend} البراغي والأجنحة، وعمل الصديقان معاً حتى صار الصاروخ جاهزاً!', en: '{friend} brought bolts and wings, and the two friends worked until the rocket was ready!' }],
      },
      {
        requires: ['guide'], act: 1, mood: 'dusk', camera: { shot: 'focus', on: ['guide'] },
        start: [{ do: 'move', who: 'guide', to: 'guideSpot' }, { do: 'effect', name: 'glow', target: 'guide' }],
        say: [{ ar: 'ونصحهم {guide} الحكيم: في الفضاء… تمسّكوا ببعضكم دائماً.', en: '{guide}, the wise one, told them: In space… always stick together.' }],
      },
      {
        act: 1, mood: 'dusk', camera: { shot: 'wide' },
        start: [{ do: 'gather', who: 'all', to: 'rocketDoor' }],
        say: [{ ar: 'وصعد {everyoneCall} إلى الصاروخ!', en: 'And {everyoneCall} climbed into the rocket!' }],
        end: [{ do: 'hide', who: 'all' }, { do: 'sfx', name: 'pop' }],
      },
      {
        act: 1, mood: 'night', camera: { shot: 'wide' },
        say: [{ ar: 'هيا عدّوا معنا بصوتٍ عالٍ: ثلاثة… اثنان… واحد… انطلق!', en: 'Count with us out loud: three… two… one… lift off!' }],
        end: [{ do: 'effect', name: 'launch' }, { do: 'sfx', name: 'rumble' }],
        hold: 2600,
      },
      {
        act: 2, mood: 'night', camera: { shot: 'wide' },
        start: [{ do: 'effect', name: 'warp' }, { do: 'sfx', name: 'whoosh' }],
        say: [{ ar: 'طار الصاروخ بعيداً… بين النجوم والكواكب الملوّنة.', en: 'The rocket flew far away… past stars and colorful planets.' }],
      },
      {
        act: 2, mood: 'night', camera: { shot: 'wide' },
        start: [{ do: 'effect', name: 'land' }, { do: 'gather', who: 'all', to: 'moonCrowd' }, { do: 'show', who: 'all' }],
        say: [{ ar: 'وأخيراً… هبط الصاروخ على القمر!', en: 'And at last… the rocket landed on the Moon!' }],
        end: [{ do: 'celebrate', who: 'all' }],
      },
      {
        requires: ['trickster'], act: 2, mood: 'night', camera: { shot: 'wide' },
        start: [{ do: 'effect', name: 'comet', target: 'trickster' }, { do: 'chase', who: 'trickster' }, { do: 'sfx', name: 'giggle' }],
        say: [{ ar: 'وهناك ظهر {trickster} المشاكس على ذيل مذنّب، يلعب الغمّيضة بين النجوم!', en: 'There, {trickster} the trickster rode a comet’s tail, playing hide-and-seek among the stars!' }],
        end: [{ do: 'move', who: 'trickster', to: 'moonFront' }],
      },
      {
        act: 2, mood: 'bright', camera: { shot: 'wide' },
        start: [{ do: 'celebrate', who: 'all' }, { do: 'sfx', name: 'boing' }],
        say: [{ ar: 'قفز الجميع فرحاً… فالقفز على القمر خفيفٌ جداً! هوب… هوب!', en: 'Everyone jumped for joy… jumping on the Moon is so light! Hop… hop!' }],
      },
      {
        act: 2, mood: 'bright', camera: { shot: 'focus', on: ['hero'] },
        start: [{ do: 'move', who: 'hero', to: 'flagSpot' }, { do: 'effect', name: 'flag' }, { do: 'sfx', name: 'fanfare' }],
        say: [{ ar: 'ورفع {hero} علماً كبيراً… عليه أسماء كل الأبطال!', en: '{hero} raised a big flag… with the names of all the heroes on it!' }],
      },
      {
        act: 2, mood: 'bright', camera: { shot: 'wide' },
        start: [{ do: 'effect', name: 'earthGlow' }],
        say: [{ ar: 'ثم نظروا إلى الأرض من بعيد وقالوا: سنعود… ونرسم مغامرةً جديدة!', en: 'Then they looked at faraway Earth and said: We’ll be back… to draw a new adventure!' }],
        hold: 600,
      },
    ],
  },
};

export const STORY_IDS = Object.keys(STORIES);

/** Which story fits a world: world.json "story" → builder → lost-star. */
export function storyForWorld(manifest, preferred = 'auto') {
  if (preferred && preferred !== 'auto' && STORIES[preferred]) return preferred;
  if (manifest?.story && STORIES[manifest.story]) return manifest.story;
  const builder = manifest?.environment?.builder;
  if (builder === 'underwater') return 'coral-treasure';
  if (builder === 'space') return 'moon-trip';
  return 'lost-star';
}

/** Is this scene played for this cast? */
export function sceneApplies(scene, cast) {
  if (scene.when === 'solo' && cast.size !== 1) return false;
  if (scene.when === 'group' && cast.size < 2) return false;
  for (const role of scene.requires || []) {
    if (role === 'helpers' ? !cast.helpers.length : !cast[role]) return false;
  }
  return true;
}

/** Fill {placeholders} for one language. */
export function fillText(text, vars) {
  return String(text).replace(/\{(\w+)\}/g, (all, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : all));
}
