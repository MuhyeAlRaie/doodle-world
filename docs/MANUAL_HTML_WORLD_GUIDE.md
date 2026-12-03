# دليل إضافة عالم من ملف HTML يدوياً (بدون أداة)

> Manual guide: adding a world from a stand-alone three.js HTML page, without `npm run new-world`.
> يصلح للعمل من مستكشف الملفات أو من موقع GitHub مباشرة، ولا يحتاج Node.js على جهازك.
> يشمل أيضاً: **صوت مخصص للعالم** و**أنيميشن المجسمات** داخل ملف HTML.

المثال في هذا الدليل: عالم اسمه **`my-park`** من ملف `my-park.html`.

---

## قبل أن تبدأ: هل الملف مناسب؟

افتح ملف HTML في محرر نصوص وتأكد من 4 أشياء:

| الشرط | كيف تتأكد |
|---|---|
| مكتوب بـ three.js نسخة **0.160** | ابحث عن `three@0.160` في الملف |
| كل المشهد داخل `<script type="module">` واحد | ابحث عن `type="module"` |
| لا يستورد مكتبات غير three.js | كل أسطر `import` تحتوي `three` |
| لا يحمّل صوراً أو ملفات 3D خارجية | لا يوجد `.png` أو `.jpg` أو `.glb` أو `TextureLoader` أو `GLTFLoader` |

> ⚠️ الكود في الملف يعمل داخل التطبيق بكامل الصلاحيات، فاستخدم **ملفاتك أنت فقط**، أو ملفات صُنعت لك.

إذا كان الملف يستورد addon غير `OrbitControls` (مثل `RoundedBoxGeometry`)، انسخ ملف الـ addon من three.js r160 (`examples/jsm/...`) إلى `app/vendor/three/addons/` بنفس المسار. المتوفر حالياً `loaders/GLTFLoader.js` و `utils/BufferGeometryUtils.js` فقط، وأي `controls/...` يُعطَّل تلقائياً ولا يحتاج نسخاً.

---

## الخطوة 1: اختر اسماً للعالم (id)

- أحرف إنجليزية **صغيرة** وأرقام و `-` فقط.
- ✅ `my-park` · `uno-cafe` · `city-2`
- ❌ `My Park` · `my_park` · `حديقة`

هذا الاسم يُستخدم **بنفس الشكل حرفياً** في كل الخطوات التالية.

---

## الخطوة 2: أنشئ مجلد العالم

```
app/worlds/my-park/
```

---

## الخطوة 3: ضع ملف HTML في المجلد باسم `scene.html`

```
app/worlds/my-park/scene.html
```

الملف كما هو بدون أي تعديل، فقط غيّر اسمه إلى `scene.html`.
(يُفضّل أن تحتفظ بالنسخة الأصلية أيضاً في `worlds-source/my-park.html`.)

---

## الخطوة 4: أنشئ ملف `world.json`

أسهل طريقة: انسخ `app/worlds/uno-cafe/world.json` إلى `app/worlds/my-park/world.json`، ثم عدّل الحقول التالية.

### 4.1 الحقول التي **يجب** تغييرها

```json
"id": "my-park",
"version": "1.0.0",
"name": {
  "ar": "حديقتي",
  "en": "My Park"
},
"description": {
  "ar": "وصف قصير يظهر على بطاقة العالم.",
  "en": "A short description shown on the world card."
},
```

- `id` = اسم المجلد **بالضبط**.
- `name` و `description` يظهران على بطاقة العالم وعلى هاتف الطفل.

### 4.2 الحقول التي **يجب** أن تبقى هكذا

```json
"environment": {
  "type": "procedural",
  "builder": "html-scene",
  "file": "scene.html",
  "useSceneCamera": true
},
"lighting": {
  "background": "#d9e9f5",
  "fog": null,
  "ambient": false,
  "directional": false
},
```

| الحقل | لماذا |
|---|---|
| `"builder": "html-scene"` | يخبر التطبيق أن العالم ملف HTML |
| `"file": "scene.html"` | اسم الملف داخل المجلد (إذا سمّيته غير ذلك، غيّره هنا) |
| `"useSceneCamera": true` | يستخدم كاميرا ملفك. اجعلها `false` إذا أردت تحديد الكاميرا بنفسك في حقل `camera` |
| `"ambient": false` و `"directional": false` | الإضاءة تأتي من ملفك. بدونهما تصبح الإضاءة مضاعفة والمشهد شديد السطوع |
| `background` | لون احتياطي فقط، وملفك يستبدله بسمائه |

### 4.3 الحقول التي تحدد **أين تمشي الرسومات** (الأهم)

```json
"boundaries": {
  "min": [-9, 0, 6],
  "max": [5, 3.5, 13]
},
"spawnPoints": [
  [-6, 0, 7.5],
  [-2, 0, 7.5],
  [2, 0, 8],
  [-7, 0, 10.5],
  [-3.5, 0, 11],
  [0.5, 0, 10.5],
  [3.5, 0, 11.5]
],
"characterScale": [2.4, 2.4],
```

**فهم الإحداثيات `[x, y, z]`:**

| المحور | المعنى |
|---|---|
| `x` | يمين (+) / يسار (−) |
| `y` | ارتفاع عن الأرض (الأرض = 0) |
| `z` | **باتجاه الكاميرا (+)** / بعيداً عنها (−) |

**كيف تجد الأرقام من ملفك:**

1. ابحث في ملف HTML عن سطر الكاميرا:
   ```js
   camera.position.set(0.4, 3.6, 23.5);   // الكاميرا عند z = 23.5
   controls.target.set(0, 3.3, 1.0);      // تنظر إلى z = 1
   ```
   الرسومات يجب أن تكون **بين** المكان الذي تنظر إليه الكاميرا والكاميرا نفسها.
2. ابحث عن الأرض أو الساحة الفارغة. في `uno-cafe.html` مثلاً:
   ```js
   addPlane(scene, 31, 13.5, M.apron, 1, 0.02, 10.75, ...)
   ```
   أي ساحة عرضها 31 وعمقها 13.5 مركزها `x=1, z=10.75`، فهي تمتد على `z` من 4 إلى 17.5.
3. ابحث عن الأشياء التي يجب **تجنّبها** (طاولات، سيارات، جدران). في UNO Cafe كانت الطاولات والسيارة عند `x > 6`، لذلك جعلنا `max x = 5`.
4. اكتب:
   - `boundaries.min` = `[أقصى اليسار, 0, أقرب نقطة للمبنى]`
   - `boundaries.max` = `[أقصى اليمين, أعلى ارتفاع للطيران, أبعد نقطة باتجاه الكاميرا]`
5. `spawnPoints`: من 5 إلى 8 نقاط **داخل** الحدود، والرقم الأوسط دائماً `0`.

**`characterScale`:** حجم الرسمة. `[1.8, 1.8]` للعوالم الصغيرة، و`[2.4, 2.4]` إذا كان المشهد كبيراً (مثل مبنى من طابقين). إذا بدت الرسومات صغيرة كبّره.

### 4.4 أنواع الشخصيات (اختياري لكن مهم)

في `characterTypes` عدّل نوعين فقط حسب مشهدك:

```json
{ "id": "flyer", ..., "yRange": [2.6, 4.2] },
{ "id": "plant", ..., "zRange": [6, 7] }
```

| النوع | الحقل | المعنى |
|---|---|---|
| `flyer` (يطير) | `yRange` | ارتفاع الطيران. اجعله أقل من `boundaries.max[1]` |
| `plant` (ثابت) | `zRange` | صف الأشياء الثابتة، عادةً الصف الخلفي **قرب** `boundaries.min[2]` |

باقي الحقول (`movement`، `animation`، `audio`، `interactions`، `assets`، `compatibility`) اتركها كما نسختها.

### 4.5 الشكل الكامل

إذا أردت كتابة الملف من الصفر بدل النسخ:

```json
{
  "id": "my-park",
  "version": "1.0.0",
  "name": { "ar": "حديقتي", "en": "My Park" },
  "description": { "ar": "وصف قصير.", "en": "A short description." },
  "preview": "preview.webp",
  "environment": { "type": "procedural", "builder": "html-scene", "file": "scene.html", "useSceneCamera": true },
  "lighting": { "background": "#d9e9f5", "fog": null, "ambient": false, "directional": false },
  "camera": { "position": [0, 4.4, 11.5], "target": [0, 1.3, 0], "fov": 55 },
  "spawnPoints": [[-6, 0, 7.5], [-2, 0, 7.5], [2, 0, 8], [-3.5, 0, 11], [0.5, 0, 10.5]],
  "boundaries": { "min": [-9, 0, 6], "max": [5, 3.5, 13] },
  "characterScale": [2.4, 2.4],
  "movement": { "profile": "wander", "speed": 0.55, "waypointPause": [1, 3], "verticalBob": { "amplitude": 0.05, "frequency": 1.6 } },
  "defaultCharacterType": "walker",
  "characterTypes": [
    { "id": "walker", "icon": "🚶", "name": { "ar": "يمشي على الأرض", "en": "Walks on the ground" }, "hint": { "ar": "إنسان، قطة، كلب، روبوت", "en": "Person, cat, dog, robot" }, "movement": { "profile": "wander", "speed": 0.55 } },
    { "id": "hopper", "icon": "🐰", "name": { "ar": "يقفز", "en": "Hops" }, "hint": { "ar": "أرنب، ضفدع، كنغر", "en": "Bunny, frog, kangaroo" }, "movement": { "profile": "hop", "speed": 0.6, "waypointPause": [0.6, 1.6] } },
    { "id": "flyer", "icon": "🦋", "name": { "ar": "يطير في السماء", "en": "Flies in the sky" }, "hint": { "ar": "فراشة، عصفور، طائرة، نحلة", "en": "Butterfly, bird, plane, bee" }, "movement": { "profile": "fly", "speed": 1.1, "verticalBob": { "amplitude": 0.18, "frequency": 3.4 } }, "yRange": [2.6, 4.2], "scale": 0.8 },
    { "id": "plant", "icon": "🌷", "name": { "ar": "ثابت في مكانه", "en": "Stays in place" }, "hint": { "ar": "زهرة، شجرة، بيت، قلعة", "en": "Flower, tree, house, castle" }, "movement": { "profile": "sway", "tilt": { "amplitude": 4, "frequency": 0.9 }, "verticalBob": { "amplitude": 0, "frequency": 1 } }, "zRange": [6, 7], "scale": 1.15 }
  ],
  "animation": { "profile": "gentle-idle", "tilt": { "amplitude": 3, "frequency": 0.9 } },
  "audio": { "ambient": { "type": "synth", "chord": [261.63, 329.63, 392.0, 493.88], "character": "warm" }, "volume": 0.35, "sfx": true },
  "interactions": { "clickCharacter": "bounce" },
  "assets": [],
  "compatibility": { "minAppVersion": "1.2.0" }
}
```

> حقل `camera` احتياطي فقط ما دام `useSceneCamera = true`.

---

## الخطوة 5: صورة البطاقة `preview.webp`

```
app/worlds/my-park/preview.webp
```

- **مؤقتاً:** انسخ `preview.webp` من أي عالم آخر.
- **النهائية:** افتح العالم في التطبيق، اضغط **Hide QR**، خذ لقطة شاشة، صغّرها إلى 640×400 تقريباً، واحفظها بصيغة WebP (موقع مجاني مثل squoosh.app يكفي).

بدون الصورة يعمل العالم، لكن البطاقة تظهر بلون متدرّج بدل الصورة.

---

## الخطوة 6: سجّل العالم في القائمة العامة

افتح `app/worlds/index.json` وأضف الاسم في آخر القائمة:

```json
{
  "worlds": [
    "magical-garden",
    "underwater-adventure",
    "outer-space",
    "enchanted-forest",
    "candy-land",
    "uno-cafe",
    "my-park"
  ]
}
```

انتبه للفاصلة `,` بعد `"uno-cafe"`، ولا فاصلة بعد آخر عنصر.

---

## الخطوة 7: حدّد من يرى العالم

اختر **حالة واحدة**.

### أ) عالم للجميع (الديمو + العوالم الجاهزة)

أضف `"my-park"` في 3 أماكن:

| الملف | الحقل |
|---|---|
| `app/config/experience.config.json` | `"enabledWorlds": [ ..., "my-park" ]` |
| `app/clients/demo/client.json` | `"worlds": [ ..., "my-park" ]` |
| `app/clients/<كل-عميل-standard>/client.json` | `"worlds": [ ..., "my-park" ]` (للعملاء الموجودين الذين تريدهم أن يروه) |

(اختياري) أضفه أيضاً في `app/clients/_template-standard/client.json` حتى يأخذه كل عميل جديد.

### ب) عالم خاص لعميل واحد

في `app/clients/<client-id>/client.json` فقط:

```json
"plan": "private-world",
"worlds": ["my-park"],
```

ولا تضفه إلى الديمو أو `experience.config.json` أو أي عميل آخر.

### ج) لا أحد بعد

اكتفِ بالخطوة 6. العالم موجود لكنه لا يظهر لأحد حتى تضيفه.

---

## الخطوة 8: ارفع

**بـ git:**
```bash
git add -A
git commit -m "Add world my-park"
git push
```

**من موقع GitHub:** ادخل إلى `app/worlds/`، ثم **Add file → Upload files**، واسحب مجلد `my-park` كاملاً. بعدها عدّل ملفات JSON من الخطوتين 6 و7 مباشرة على الموقع (أيقونة القلم ✏️) واضغط **Commit changes**.

---

## الخطوة 9: تأكد أن النشر نجح

1. في GitHub افتح تبويب **Actions**.
2. انتظر أن يصبح آخر تشغيل ✅ أخضر (1–3 دقائق).
3. افتح `https://dw-app.vortigate.com/?client=demo` (أو رابط العميل) وأعد تحميل الصفحة. إذا لم يظهر العالم، أعد التحميل مرة ثانية، لأن المتصفح قد يحتفظ بالنسخة القديمة لزيارة واحدة.
4. شغّل العالم وأرسل رسمة من الهاتف، وتأكد أنها تمشي في المكان الصحيح.

**إذا صار ❌ أحمر:** اضغط عليه ثم على **Run tests** وستجد السبب مكتوباً، مثلاً:

| الرسالة | الحل |
|---|---|
| `id mismatch (my_park ≠ my-park)` | `id` في world.json لا يطابق اسم المجلد |
| `Unexpected token` / `JSON` | فاصلة ناقصة أو زائدة في أحد ملفات JSON |
| `unknown world my-park` | نسيت الخطوة 6 |
| `missing .../scene.html` | اسم الملف ليس `scene.html` أو لا يطابق `"file"` |
| `lighting.ambient must be false` | الخطوة 4.2 |
| `import from "..." is not supported` | الملف يستورد مكتبة غير three.js |

حتى لو فشل النشر، **النسخة القديمة تبقى شغالة** عند كل العملاء.

---

## إضافة: صوت مخصص للعالم 🎵

كل عالم يمكن أن يكون له **موسيقى خلفية** و**صوت عند وصول رسمة** من ملفاتك أنت. بدونها يستخدم التطبيق الصوت المُولّد تلقائياً.

### 1. ضع ملفات الصوت في مجلد العالم

```
app/worlds/my-park/
  scene.html
  world.json
  preview.webp
  music.mp3       ← موسيقى الخلفية (تتكرر بلا توقف)
  join.mp3        ← صوت قصير عند دخول رسمة جديدة
  oops.mp3        ← (اختياري) صوت عند فشل رسمة
```

**الصيغ المقبولة:** `mp3` (الأفضل)، `ogg`، `wav`، `m4a`.

**نصائح للملفات:**
- الموسيقى: 1–3 دقائق تكفي لأنها تتكرر. اجعل نهايتها تتصل ببدايتها بسلاسة. حجمها أقل من 2 MB (mp3 بجودة 128 kbps).
- صوت الدخول: قصير جداً (0.5–2 ثانية) وفرح.
- استخدم أصواتاً **مرخّصة** للاستخدام التجاري، أو من صنعك.
- أسماء الملفات بأحرف إنجليزية وبدون مسافات.

### 2. اربطها في `world.json`

استبدل قسم `audio` بهذا:

```json
"audio": {
  "ambient": { "type": "file", "file": "music.mp3" },
  "volume": 0.35,
  "sfx": true,
  "sfxFiles": {
    "success": "join.mp3",
    "error": "oops.mp3"
  }
},
```

| الحقل | المعنى |
|---|---|
| `ambient.type: "file"` | استخدم ملف موسيقى بدل الصوت المُولّد |
| `ambient.file` | اسم ملف الموسيقى داخل مجلد العالم |
| `ambient.loop` | (اختياري) `false` إذا أردت أن تُعزف مرة واحدة فقط. الافتراضي تكرار |
| `volume` | مستوى الموسيقى من 0 إلى 1 (0.3–0.4 مناسب حتى لا تكون مزعجة) |
| `sfx` | `true` = شغّل أصوات الأحداث |
| `sfxFiles.success` | صوت دخول رسمة جديدة |
| `sfxFiles.error` | صوت فشل رسمة (اختياري) |

- تقدر تستخدم موسيقى فقط بدون `sfxFiles`، أو أصوات أحداث فقط مع إبقاء `"ambient": { "type": "synth", ... }`.
- إذا كان ملف مفقوداً أو تالفاً، **لا يتعطّل العالم**، بل يرجع للصوت المُولّد تلقائياً.
- الموسيقى تبدأ بهدوء (تدرّج 2.5 ثانية) عند فتح العالم وتتوقف عند إنهاء الجلسة.
- المشغّل يقدر يخفض الصوت أو يطفئه من **الإعدادات** في لوحة التحكم.
- الملفات تُحفظ في الجهاز للعمل بدون إنترنت مثل باقي العالم.

> ⚠️ لا تضع الصوت داخل ملف HTML نفسه (`new Audio(...)` أو `<audio>`). ضعه بالطريقة أعلاه حتى يتحكم به التطبيق: مستوى الصوت، والإطفاء، والإيقاف عند نهاية الجلسة.

---

## إضافة: أنيميشن للمجسمات داخل ملف HTML 🎡

**نعم، مدعوم.** أي حركة تكتبها في دالة `animate()` في ملف HTML تعمل داخل العالم كما هي: دوران، طفو، أبواب تُفتح، سيارات تتحرك، أضواء تومض... (تم اختباره: مروحة تدور وكرة تقفز.)

### الشكل المطلوب في ملفك

```js
const clock = new THREE.Clock();

// 1) احفظ المجسم في متغيّر عند إنشائه
const fan = new THREE.Mesh(new THREE.BoxGeometry(4, 0.4, 0.2), material);
fan.position.set(-4, 4, -3);
scene.add(fan);

const ball = new THREE.Mesh(new THREE.SphereGeometry(0.6), material2);
scene.add(ball);

// 2) حرّكه داخل animate()
function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();          // الوقت بالثواني

  fan.rotation.z = t * 1.5;                   // دوران مستمر
  ball.position.y = 1 + Math.abs(Math.sin(t * 3)) * 2;   // قفز
  lamp.material.emissiveIntensity = 0.5 + Math.sin(t * 4) * 0.5;  // وميض

  renderer.render(scene, camera);
}
animate();
```

مثال حقيقي: في `uno-cafe.html` الكرة اللامعة تدور بهذا السطر:
```js
danOuter.rotation.y = t * 0.2;
```

### وصفات جاهزة

| الحركة | الكود داخل `animate()` |
|---|---|
| دوران حول نفسه | `obj.rotation.y = t * 0.5;` |
| طفو للأعلى والأسفل | `obj.position.y = 2 + Math.sin(t * 2) * 0.3;` |
| تمايل | `obj.rotation.z = Math.sin(t * 1.5) * 0.1;` |
| حركة ذهاب وإياب | `obj.position.x = Math.sin(t * 0.5) * 5;` |
| سيارة تعبر وتعود من البداية | `car.position.x = -20 + (t * 3) % 40;` |
| نبض (يكبر ويصغر) | `obj.scale.setScalar(1 + Math.sin(t * 3) * 0.1);` |
| ضوء يومض | `light.intensity = 2 + Math.sin(t * 6) * 1;` |
| باب يُفتح ويُغلق | `door.rotation.y = (Math.sin(t * 0.5) * 0.5 + 0.5) * 1.4;` |

### قواعد مهمة

| ✅ يعمل | ❌ لا يعمل / تجنّبه |
|---|---|
| تحريك وتدوير وتكبير أي مجسم في المشهد | تحريك **الكاميرا** داخل `animate()`، لأن كاميرا العالم ثابتة أمام الأطفال |
| تغيير ألوان وإضاءة وشفافية | الاعتماد على الماوس أو الكيبورد أو اللمس داخل الملف |
| `clock.getElapsedTime()` أو `performance.now()` للوقت | إنشاء مجسمات جديدة في **كل إطار** (يبطئ الجهاز ويستهلك الذاكرة) |
| مسارات تتكرر بلا نهاية (`%` أو `Math.sin`) | مجسمات تتحرك **داخل منطقة الرسومات** (`boundaries`)، لأنها ستصطدم بصرياً بالشخصيات |
| | حلقات ثقيلة جداً (آلاف المجسمات تتحرك). الشاشة تعمل ساعات متواصلة |

**نصيحة:** جرّب الحركة أولاً بفتح ملف HTML وحده في المتصفح. إذا تحرّك هناك، سيتحرك في العالم.

---

## مشاكل بعد النشر وحلولها

| المشكلة | الحل |
|---|---|
| المشهد شديد السطوع أو الإضاءة مضاعفة | `ambient` و `directional` ليسا `false` |
| الرسومات تمشي داخل المبنى أو فوق الطاولات | صغّر `boundaries` إلى الأرض الفارغة فقط |
| الرسومات غير ظاهرة | `boundaries` خلف الكاميرا أو خلف جدار. راجع قيم `z` |
| الرسومات صغيرة جداً | كبّر `characterScale`، مثلاً `[3, 3]` |
| الأشياء الثابتة تظهر داخل المبنى | عدّل `zRange` لنوع `plant` |
| الطائرات تختفي في السقف | خفّض `yRange` لنوع `flyer` |
| شاشة سوداء أو خطأ عند فتح العالم | افتح ملف HTML الأصلي وحده في المتصفح. إذا لم يعمل وحده، لن يعمل في التطبيق |
| `addon "..." is not in app/vendor/three/addons/` | انسخ الـ addon من three.js r160 (انظر "قبل أن تبدأ") |
| لا تُسمع الموسيقى المخصصة | تأكد من اسم الملف في `ambient.file` (حروف كبيرة/صغيرة)، ومن `"type": "file"`، ومن أن الصوت غير مطفأ في الإعدادات. إذا لم يُقرأ الملف يُستخدم الصوت المُولّد |
| المجسمات لا تتحرك | تأكد أن ملفك يستدعي `animate();` في آخره، وأن `requestAnimationFrame(animate)` داخل الدالة |

---

## قائمة تحقق سريعة ✔

- [ ] المجلد `app/worlds/<id>/` باسم صحيح
- [ ] `scene.html` داخله
- [ ] `world.json`: `id` = اسم المجلد، و`builder` = `html-scene`، و`ambient` و`directional` = `false`
- [ ] `boundaries` و `spawnPoints` على أرض فارغة أمام الكاميرا
- [ ] `preview.webp` داخله
- [ ] (اختياري) ملفات الصوت داخله ومربوطة في `audio`
- [ ] (اختياري) الأنيميشن يعمل عند فتح ملف HTML وحده
- [ ] الاسم مضاف في `app/worlds/index.json`
- [ ] الاسم مضاف حسب الحالة (للجميع / لعميل / لا أحد)
- [ ] Actions ✅ أخضر
- [ ] تمت التجربة برسمة حقيقية من الهاتف
