# دليل إضافة عالم جديد (Procedural) — Doodle World v1.2

> Adding procedural worlds with the `recipe` builder. **بدون ملفات 3D وبدون برمجة**:
> العالم كله يُوصف في ملف `world.json` واحد.

## 1. خطوة واحدة لإنشاء عالم

```bash
npm run new-world -- <world-id> --en "English name" --ar "الاسم بالعربي" [--public | --client <client-id>] [--from <world-id>]
```

| الخيار | المعنى |
|---|---|
| `--public` | عالم **جاهز للجميع**: يُضاف للعوالم الجاهزة (`experience.config.json`) وللعرض التجريبي. |
| `--client bloom-cafe` | عالم **خاص** لعميل `private-world` (يُكتب في `clients/bloom-cafe/client.json`). |
| بدون الاثنين | يُنشأ العالم فقط، وتربطه أنت لاحقاً. |
| `--from candy-land` | ابدأ من عالم recipe موجود بدل القالب الافتراضي. |
| `--desc-en` / `--desc-ar` | وصف بطاقة العالم. |

الأداة تنشئ:

```
app/worlds/<world-id>/
  world.json     ← كل شيء هنا
  preview.webp   ← صورة البطاقة (مؤقتة، استبدلها بلقطة شاشة)
  README.md
```

وتسجّل العالم في `app/worlds/index.json`.

**مثال حقيقي موجود الآن:** `app/worlds/candy-land/` (أرض الحلوى) أُنشئ بهذه الأداة:

```bash
npm run new-world -- candy-land --en "Candy Land" --ar "أرض الحلوى" --public
```

## 2. شكل الـ recipe

في `world.json`:

```json
"environment": {
  "type": "procedural",
  "builder": "recipe",
  "recipe": {
    "seed": 2026,
    "ground": { "color": "#ffc8dd", "radius": 16, "pathColor": "#fff6fb", "pathOpacity": 0.35 },
    "scatter": [
      { "kind": "lollipop", "count": 9,  "ring": [10, 13.5] },
      { "kind": "house",    "count": 4,  "ring": [11.5, 14], "colors": ["#c98b5a", "#f4a6c1"] },
      { "kind": "ball",     "count": 16, "ring": [3, 10], "scale": [0.35, 0.6], "animate": "none" },
      { "kind": "cloud",    "count": 6,  "y": [7, 9.5] },
      { "kind": "orb",      "count": 10, "y": [2, 5], "colors": ["#fff3a3", "#ffb3f0"] }
    ]
  }
}
```

### `ground`: الأرض

| الحقل | المعنى |
|---|---|
| `color` | لون الأرض |
| `radius` | نصف قطر الأرض (16 مناسب) |
| `pathColor` / `pathOpacity` | (اختياري) ممر فاتح في المنتصف |

### `scatter`: مجموعات الأشياء (أضف عدداً غير محدود)

| الحقل | المعنى | الافتراضي |
|---|---|---|
| `kind` | نوع الشيء (الجدول التالي) | — |
| `count` | العدد (0–300) | 6 |
| `ring` | `[أقرب, أبعد]` مسافة من مركز العالم. **الأطفال يلعبون تقريباً داخل 8**، فاجعل الديكور الكبير بين 9 و15 حتى لا يغطي الشخصيات. | حسب النوع |
| `y` | `[أدنى, أعلى]` الارتفاع عن الأرض (للأشياء الطائرة) | حسب النوع |
| `scale` | `[أصغر, أكبر]` حجم عشوائي | حسب النوع |
| `colors` | قائمة ألوان، تتوزع بالتناوب | حسب النوع |
| `animate` | الحركة (الجدول التالي) | حسب النوع |
| `speed` | سرعة الحركة (1 = عادي) | 1 |

### الأنواع المتاحة `kind`

| kind | الشكل | ring افتراضي | حركة افتراضية |
|---|---|---|---|
| `tree` | شجرة دائرية | 9–14 | sway |
| `pine` | شجرة صنوبر | 9–14 | none |
| `rock` | صخرة | 3–13 | none |
| `flower` | زهرة صغيرة | 1.5–9 | sway |
| `mushroom` | فطر | 3–11 | none |
| `crystal` | كريستالة مضيئة | 6–13 | twinkle |
| `lollipop` | مصاصة عملاقة | 8–14 | spin |
| `house` | بيت صغير | 10–15 | none |
| `ball` | كرة / حلوى | 3–12 | bob |
| `cloud` | غيمة (دائماً خلف الساحة) | 6–14, y 6.5–9 | drift |
| `star` | نجمة (دائماً خلف الساحة) | 10–22, y 5–14 | twinkle |
| `bubble` | فقاعة شفافة | 1–12, y 0–7 | rise |
| `orb` | ضوء عائم | 2–12, y 1.5–5 | bob |

### الحركات `animate`

| animate | الحركة |
|---|---|
| `none` | ثابت |
| `drift` | ينساب أفقياً ويعود (غيوم) |
| `bob` | يطفو للأعلى والأسفل |
| `spin` | يدور حول نفسه |
| `twinkle` | يكبر ويصغر (يلمع) |
| `rise` | يصعد للأعلى ويعود من الأسفل (فقاعات) |
| `sway` | يتمايل خفيفاً (أشجار، زهور) |

### `seed`

نفس الرقم يعطي نفس التوزيع في كل مرة. غيّره إذا أردت ترتيباً آخر للأشياء.

## 3. باقي `world.json` (ما يجعل العالم مختلفاً)

| القسم | ماذا تغيّر |
|---|---|
| `name` / `description` | الاسم والوصف بالعربي والإنجليزي (يظهران على البطاقة وعلى الهاتف). |
| `lighting.background` | لون السماء. |
| `lighting.fog` | ضباب `{ "color", "near", "far" }` أو `null`. |
| `lighting.ambient` / `hemisphere` / `directional` | الإضاءة. `hemisphere.sky` يلوّن الأشياء من الأعلى و `ground` من الأسفل. |
| `camera` | `position`، `target`، `fov`. القيم الافتراضية مناسبة لأرض نصف قطرها 16. |
| `spawnPoints` / `boundaries` | أين تظهر الشخصيات وحدود حركتها. |
| `characterTypes` | الأنواع التي يختار منها الطفل على الهاتف (يمشي، يقفز، يطير، ثابت...) مع الأيقونة والاسم والحركة (`wander`, `hop`, `swim`, `fly`, `drift`, `float`, `sway`). |
| `audio.ambient.chord` | 4 ترددات للموسيقى الهادئة في الخلفية (غيّرها لمزاج مختلف). |

## 4. جرّب العالم قبل النشر

```bash
npm run serve
```

ثم افتح:

* عالم عام: `http://localhost:8080/?client=demo`
* عالم خاص: `http://localhost:8080/?client=<client-id>` وسجّل الدخول

عدّل `world.json` ثم أعد تحميل الصفحة. إذا كان في الـ recipe خطأ (نوع غير موجود مثلاً)، سيظهر خطأ واضح، ويفشل `npm test` قبل النشر.

## 5. صورة البطاقة `preview.webp`

1. شغّل العالم، اضغط "Hide QR"، وخذ لقطة شاشة.
2. صغّرها إلى 640×400 أو 1280×800 واحفظها WebP (أقل من 100 KB).
3. ضعها مكان `app/worlds/<world-id>/preview.webp`.

## 6. النشر

```bash
npm test
git add -A && git commit -m "Add world <world-id>" && git push
```

## 7. إذا أردت شيئاً لا يوفره الـ recipe

* **شكل جديد** (مثلاً `castle`): أضف دالة في `makeKinds()` داخل `app/src/worlds/recipe.js` وأضف سطراً في `KIND_DEFAULTS`. بعدها يصبح متاحاً لكل العوالم.
* **عالم مبرمج بالكامل:** اكتب builder مثل `app/src/worlds/garden.js`، سجّله في `app/src/worlds/index.js` بـ `registerBuilder('my-builder', fn)`، واكتب `"builder": "my-builder"`.
* **عالم من Blender (GLB):** `"environment": { "type": "glb", "model": "environment.glb" }`. التفاصيل في `docs/WORLD_CREATION_GUIDE.md`.

## 8. قواعد

* `id` بأحرف صغيرة وأرقام و `-` فقط، ويطابق اسم المجلد.
* العالم الخاص بعميل **لا يُضاف** إلى `clients/demo` ولا لعميل آخر (`npm run check-clients` يكشف ذلك ويوقف النشر).
* عدد الأشياء الكلي يُفضّل أن يبقى أقل من ~150 حتى يعمل العالم بسلاسة على أجهزة الكمبيوتر الضعيفة.
