/**
 * Doodle World — printable line-art library (coloring pages).
 *
 * Every drawing is an SVG fragment in a 400×400 box: thick black outlines,
 * white fills, no text — ready for children to colour, then photograph and
 * send into the world. Thick, closed outlines also make the phone's
 * background removal work best.
 *
 * Add a drawing: add a key to ART below (400×400, use S() for the style),
 * then reference it from a world's guide.json → suggestedCharacters[].art.
 */

const INK = '#1b1b1b';

/** Open a group with the standard colouring-page outline style. */
const G = (body, extra = '') => `<g fill="#fff" stroke="${INK}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"${extra}>${body}</g>`;

/** Eye (filled pupil with a white highlight). */
const eye = (x, y, r = 10) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}" stroke="none"/><circle cx="${x + r * 0.35}" cy="${y - r * 0.38}" r="${r * 0.34}" fill="#fff" stroke="none"/>`;

/** Smile centred at x, y. */
const smile = (x, y, w = 28) => `<path d="M${x - w / 2} ${y} Q${x} ${y + w * 0.62} ${x + w / 2} ${y}" fill="none"/>`;

/** Simple face: two eyes + smile. */
const face = (x, y, gap = 40, r = 10, mouth = 28, mouthDy = 26) =>
  eye(x - gap / 2, y, r) + eye(x + gap / 2, y, r) + smile(x, y + mouthDy, mouth);

/** Outlined "tube" (arms, tentacles…): dark wide stroke + white narrower stroke on top. */
const tube = (d, w = 34) =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>` +
  `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w - 14}" stroke-linecap="round" stroke-linejoin="round"/>`;

function starPoints(cx, cy, outer, inner, n = 5, rot = -90) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = ((rot + (i * 180) / n) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

function spiral(cx, cy, rMax, turns) {
  const pts = [];
  const steps = Math.round(turns * 36);
  for (let i = 0; i <= steps; i++) {
    const th = (i / steps) * turns * 2 * Math.PI;
    const r = (rMax * i) / steps;
    pts.push(`${(cx + r * Math.cos(th)).toFixed(1)},${(cy + r * Math.sin(th)).toFixed(1)}`);
  }
  return `M${pts.join(' L')}`;
}

function hedgehogSpikes() {
  const pts = [];
  const cx = 185, cy = 330, rx = 150, ry = 160;
  const n = 15;
  for (let i = 0; i <= n * 2; i++) {
    const a = Math.PI + (Math.PI * i) / (n * 2);
    const k = i % 2 ? 1.17 : 1;
    pts.push(`${(cx + rx * k * Math.cos(a)).toFixed(1)},${(cy + ry * k * Math.sin(a)).toFixed(1)}`);
  }
  return `M${pts.join(' L')} Z`;
}

export const ART = {
  bunny: () => G(
    `<circle cx="300" cy="318" r="24"/>` +
    `<ellipse cx="158" cy="100" rx="30" ry="74" transform="rotate(-12 158 100)"/>` +
    `<ellipse cx="242" cy="100" rx="30" ry="74" transform="rotate(12 242 100)"/>` +
    `<ellipse cx="158" cy="104" rx="12" ry="46" transform="rotate(-12 158 104)" fill="none"/>` +
    `<ellipse cx="242" cy="104" rx="12" ry="46" transform="rotate(12 242 104)" fill="none"/>` +
    `<ellipse cx="200" cy="298" rx="96" ry="80"/>` +
    `<ellipse cx="200" cy="310" rx="50" ry="44" fill="none"/>` +
    `<ellipse cx="148" cy="372" rx="40" ry="18"/><ellipse cx="252" cy="372" rx="40" ry="18"/>` +
    `<circle cx="200" cy="190" r="76"/>` +
    eye(172, 180) + eye(228, 180) +
    `<path d="M192 202 L208 202 L200 212 Z" fill="${INK}"/>` +
    `<path d="M200 212 Q190 228 178 220 M200 212 Q210 228 222 220" fill="none"/>`
  ),

  butterfly: () => G(
    `<path d="M186 100 Q170 45 135 50" fill="none"/><path d="M214 100 Q230 45 265 50" fill="none"/>` +
    `<circle cx="132" cy="50" r="10"/><circle cx="268" cy="50" r="10"/>` +
    `<ellipse cx="118" cy="160" rx="88" ry="70" transform="rotate(-22 118 160)"/>` +
    `<ellipse cx="282" cy="160" rx="88" ry="70" transform="rotate(22 282 160)"/>` +
    `<ellipse cx="138" cy="282" rx="62" ry="56" transform="rotate(20 138 282)"/>` +
    `<ellipse cx="262" cy="282" rx="62" ry="56" transform="rotate(-20 262 282)"/>` +
    `<circle cx="105" cy="158" r="26" fill="none"/><circle cx="295" cy="158" r="26" fill="none"/>` +
    `<circle cx="132" cy="288" r="18" fill="none"/><circle cx="268" cy="288" r="18" fill="none"/>` +
    `<ellipse cx="200" cy="238" rx="25" ry="98"/>` +
    `<circle cx="200" cy="130" r="40"/>` + face(200, 124, 26, 7, 18, 16)
  ),

  frog: () => G(
    `<ellipse cx="82" cy="318" rx="40" ry="58" transform="rotate(-35 82 318)"/>` +
    `<ellipse cx="318" cy="318" rx="40" ry="58" transform="rotate(35 318 318)"/>` +
    `<ellipse cx="200" cy="285" rx="120" ry="88"/>` +
    `<ellipse cx="200" cy="300" rx="62" ry="48" fill="none"/>` +
    `<ellipse cx="200" cy="205" rx="118" ry="72"/>` +
    `<circle cx="140" cy="148" r="46"/><circle cx="260" cy="148" r="46"/>` +
    `<circle cx="140" cy="148" r="24"/><circle cx="260" cy="148" r="24"/>` +
    eye(142, 150, 12) + eye(258, 150, 12) +
    `<path d="M140 222 Q200 268 260 222" fill="none"/>` +
    `<ellipse cx="148" cy="365" rx="42" ry="18"/><ellipse cx="252" cy="365" rx="42" ry="18"/>`
  ),

  flower: () => G(
    `<path d="M200 250 L200 385" fill="none"/>` +
    `<path d="M200 335 Q140 285 112 330 Q150 362 200 335 Z"/>` +
    `<path d="M200 305 Q262 255 290 300 Q250 332 200 305 Z"/>` +
    `<path d="M120 388 H280" fill="none"/>` +
    Array.from({ length: 8 }, (_, i) => `<ellipse cx="200" cy="90" rx="33" ry="48" transform="rotate(${i * 45} 200 162)"/>`).join('') +
    `<circle cx="200" cy="162" r="54"/>` + face(200, 152, 36, 9, 26, 22)
  ),

  bee: () => G(
    `<path d="M150 160 Q120 110 112 72" fill="none"/><circle cx="110" cy="66" r="10"/>` +
    `<path d="M175 150 Q170 95 180 62" fill="none"/><circle cx="181" cy="56" r="10"/>` +
    `<ellipse cx="190" cy="120" rx="44" ry="66" transform="rotate(-30 190 120)"/>` +
    `<ellipse cx="250" cy="125" rx="44" ry="66" transform="rotate(25 250 125)"/>` +
    `<path d="M318 220 L362 236 L318 252 Z"/>` +
    `<ellipse cx="200" cy="238" rx="125" ry="92"/>` +
    `<path d="M232 152 Q256 238 232 326" fill="none"/>` +
    `<path d="M278 166 Q298 238 278 312" fill="none"/>` +
    face(140, 222, 40, 10, 28, 26)
  ),

  ladybug: () => G(
    `<path d="M178 78 Q165 40 140 32" fill="none"/><circle cx="136" cy="30" r="10"/>` +
    `<path d="M222 78 Q235 40 260 32" fill="none"/><circle cx="264" cy="30" r="10"/>` +
    `<path d="M88 220 L45 200 M84 270 L38 275 M96 320 L58 350 M312 220 L355 200 M316 270 L362 275 M304 320 L342 350" fill="none"/>` +
    `<circle cx="200" cy="125" r="62"/>` +
    face(200, 115, 40, 10, 26, 24) +
    `<circle cx="200" cy="262" r="122"/>` +
    `<path d="M200 140 L200 384" fill="none"/>` +
    `<circle cx="138" cy="225" r="22" fill="none"/><circle cx="262" cy="225" r="22" fill="none"/>` +
    `<circle cx="128" cy="300" r="20" fill="none"/><circle cx="272" cy="300" r="20" fill="none"/>` +
    `<circle cx="166" cy="345" r="16" fill="none"/><circle cx="234" cy="345" r="16" fill="none"/>`
  ),

  snail: () => G(
    `<path d="M325 205 L305 125 M350 202 L368 125" fill="none"/>` +
    `<circle cx="304" cy="118" r="20"/><circle cx="369" cy="118" r="20"/>` +
    eye(306, 120, 9) + eye(367, 120, 9) +
    `<path d="M40 345 Q40 300 110 300 H285 Q290 205 335 195 Q378 190 378 250 Q378 315 340 340 Q325 352 300 352 H60 Q40 352 40 345 Z"/>` +
    smile(348, 258, 30) +
    `<circle cx="175" cy="222" r="108"/>` +
    `<path d="${spiral(175, 222, 92, 2.6)}" fill="none"/>`
  ),

  mushroom: () => G(
    `<path d="M150 232 Q138 372 162 376 H238 Q262 372 250 232 Z"/>` +
    face(200, 292, 40, 10, 28, 26) +
    `<path d="M48 245 Q58 58 200 52 Q342 58 352 245 Q200 278 48 245 Z"/>` +
    `<ellipse cx="128" cy="172" rx="26" ry="22" fill="none"/><circle cx="216" cy="110" r="24" fill="none"/>` +
    `<ellipse cx="292" cy="188" rx="24" ry="22" fill="none"/><circle cx="196" cy="200" r="18" fill="none"/>` +
    `<path d="M95 388 L110 366 L125 388 M275 388 L290 366 L305 388" fill="none"/>`
  ),

  owl: () => G(
    `<path d="M30 348 Q200 326 370 348 L370 376 Q200 354 30 376 Z"/>` +
    `<path d="M112 122 L96 48 L160 96 Q200 86 240 96 L304 48 L288 122 Q332 205 302 292 Q272 352 200 352 Q128 352 98 292 Q68 205 112 122 Z"/>` +
    `<path d="M104 200 Q62 262 112 322" fill="none"/><path d="M296 200 Q338 262 288 322" fill="none"/>` +
    `<ellipse cx="200" cy="282" rx="58" ry="52" fill="none"/>` +
    `<path d="M178 266 q8 9 16 0 M206 266 q8 9 16 0 M192 290 q8 9 16 0" fill="none"/>` +
    `<circle cx="158" cy="160" r="40"/><circle cx="242" cy="160" r="40"/>` +
    eye(160, 162, 17) + eye(240, 162, 17) +
    `<path d="M186 196 L214 196 L200 224 Z"/>` +
    `<path d="M170 346 v14 M182 346 v14 M218 346 v14 M230 346 v14" fill="none"/>`
  ),

  fox: () => G(
    `<path d="M255 335 Q392 312 356 196 Q332 268 262 282 Z"/>` +
    `<path d="M356 196 Q370 240 345 262" fill="none"/>` +
    `<path d="M128 366 Q118 252 200 232 Q282 252 272 366 Z"/>` +
    `<path d="M168 262 Q200 306 232 262" fill="none"/>` +
    `<ellipse cx="165" cy="366" rx="32" ry="16"/><ellipse cx="235" cy="366" rx="32" ry="16"/>` +
    `<path d="M88 140 L136 38 L176 104 Q200 98 224 104 L264 38 L312 140 Q304 232 200 252 Q96 232 88 140 Z"/>` +
    `<path d="M128 78 L150 112 L118 120 Z M272 78 L250 112 L282 120 Z" fill="none"/>` +
    `<path d="M112 172 Q160 176 200 222 Q240 176 288 172" fill="none"/>` +
    eye(158, 152) + eye(242, 152) +
    `<ellipse cx="200" cy="212" rx="13" ry="10" fill="${INK}"/>` +
    `<path d="M200 222 Q192 236 182 230 M200 222 Q208 236 218 230" fill="none"/>`
  ),

  firefly: () => G(
    `<path d="M338 250 L380 250 M325 300 L358 332 M325 200 L358 168 M270 330 L276 375" fill="none"/>` +
    `<ellipse cx="208" cy="110" rx="74" ry="40" transform="rotate(-28 208 110)"/>` +
    `<ellipse cx="250" cy="150" rx="74" ry="38" transform="rotate(-6 250 150)"/>` +
    `<ellipse cx="250" cy="262" rx="86" ry="68"/>` +
    `<path d="M200 212 Q215 262 200 316 M245 196 Q262 262 245 328" fill="none"/>` +
    `<path d="M118 150 Q95 100 70 92 M140 138 Q130 85 112 66" fill="none"/><circle cx="66" cy="90" r="10"/><circle cx="110" cy="62" r="10"/>` +
    `<circle cx="140" cy="215" r="70"/>` + face(140, 206, 40, 10, 28, 26)
  ),

  hedgehog: () => G(
    `<ellipse cx="135" cy="342" rx="34" ry="15"/><ellipse cx="228" cy="342" rx="34" ry="15"/>` +
    `<path d="${hedgehogSpikes()}"/>` +
    `<circle cx="268" cy="250" r="18"/>` +
    `<ellipse cx="300" cy="298" rx="80" ry="56" transform="rotate(-8 300 298)"/>` +
    `<circle cx="376" cy="292" r="13" fill="${INK}"/>` +
    eye(300, 280, 10) + smile(330, 314, 30)
  ),

  fish: () => G(
    `<circle cx="42" cy="96" r="13" fill="none"/><circle cx="24" cy="54" r="8" fill="none"/>` +
    `<path d="M288 200 L372 128 Q350 200 372 272 Z"/>` +
    `<path d="M150 118 Q190 50 255 125 Z"/><path d="M170 282 Q205 340 245 278 Z"/>` +
    `<ellipse cx="190" cy="200" rx="132" ry="96"/>` +
    `<path d="M132 140 Q108 200 132 260" fill="none"/>` +
    `<path d="M178 170 q16 16 32 0 M226 170 q16 16 32 0 M202 205 q16 16 32 0 M178 240 q16 16 32 0 M226 240 q16 16 32 0" fill="none"/>` +
    `<circle cx="88" cy="182" r="24"/>` + eye(90, 184, 12) + smile(76, 236, 30)
  ),

  crab: () => G(
    `<path d="M95 270 L45 255 L28 290 M95 300 L50 312 L40 350 M110 322 L80 355 L84 388 M305 270 L355 255 L372 290 M305 300 L350 312 L360 350 M290 322 L320 355 L316 388" fill="none"/>` +
    tube('M118 230 L80 170', 30) + tube('M282 230 L320 170', 30) +
    `<path d="M78 172 A52 52 0 1 1 112 98 L84 122 Z"/>` +
    `<path d="M322 172 A52 52 0 1 0 288 98 L316 122 Z"/>` +
    `<path d="M170 190 L160 128 M230 190 L240 128" fill="none"/>` +
    `<ellipse cx="200" cy="258" rx="128" ry="82"/>` +
    `<circle cx="160" cy="118" r="24"/><circle cx="240" cy="118" r="24"/>` +
    eye(162, 120, 12) + eye(238, 120, 12) +
    `<path d="M160 268 Q200 302 240 268" fill="none"/>`
  ),

  jellyfish: () => G(
    tube('M120 238 Q100 280 125 320 Q148 355 122 388', 30) +
    tube('M165 245 Q150 290 172 330 Q190 360 170 390', 30) +
    tube('M235 245 Q250 290 228 330 Q210 360 230 390', 30) +
    tube('M280 238 Q300 280 275 320 Q252 355 278 388', 30) +
    `<path d="M78 240 Q78 66 200 66 Q322 66 322 240 Q302 258 282 240 Q262 258 241 240 Q221 258 200 240 Q179 258 159 240 Q138 258 118 240 Q98 258 78 240 Z"/>` +
    face(200, 168, 50, 11, 32, 28) +
    `<circle cx="128" cy="138" r="12" fill="none"/><circle cx="272" cy="130" r="14" fill="none"/><circle cx="246" cy="98" r="9" fill="none"/>`
  ),

  octopus: () => G(
    tube('M130 240 Q60 280 70 340 Q80 372 108 360', 36) +
    tube('M165 262 Q130 320 150 370', 36) +
    tube('M235 262 Q270 320 250 370', 36) +
    tube('M270 240 Q340 280 330 340 Q320 372 292 360', 36) +
    tube('M200 268 Q195 330 205 380', 36) +
    `<ellipse cx="200" cy="165" rx="122" ry="118"/>` +
    face(200, 178, 56, 12, 36, 30) +
    `<circle cx="138" cy="118" r="16" fill="none"/><circle cx="262" cy="112" r="20" fill="none"/><circle cx="215" cy="80" r="11" fill="none"/>`
  ),

  rocket: () => G(
    `<path d="M162 336 Q200 410 238 336 Q218 360 200 344 Q182 360 162 336 Z"/>` +
    `<path d="M142 232 L78 330 L144 306 Z"/><path d="M258 232 L322 330 L256 306 Z"/>` +
    `<path d="M200 28 Q296 122 262 326 H138 Q104 122 200 28 Z"/>` +
    `<path d="M150 84 Q200 102 250 84" fill="none"/>` +
    `<path d="M140 262 Q200 280 260 262" fill="none"/>` +
    `<rect x="160" y="320" width="80" height="22" rx="7"/>` +
    `<circle cx="200" cy="172" r="48"/>` + face(200, 164, 32, 8, 22, 20)
  ),

  alien: () => G(
    `<path d="M160 92 L128 36 M240 92 L272 36" fill="none"/><circle cx="126" cy="32" r="15"/><circle cx="274" cy="32" r="15"/>` +
    tube('M142 282 Q100 270 78 222', 30) + tube('M258 282 Q300 300 322 336', 30) +
    `<path d="M140 238 Q118 362 152 368 H248 Q282 362 260 238 Z"/>` +
    `<circle cx="178" cy="300" r="10" fill="none"/><circle cx="222" cy="322" r="12" fill="none"/>` +
    `<ellipse cx="168" cy="376" rx="34" ry="14"/><ellipse cx="232" cy="376" rx="34" ry="14"/>` +
    `<ellipse cx="200" cy="162" rx="112" ry="92"/>` +
    `<ellipse cx="160" cy="150" rx="27" ry="34"/><ellipse cx="240" cy="150" rx="27" ry="34"/>` +
    eye(162, 154, 14) + eye(238, 154, 14) +
    `<path d="M160 205 Q200 238 240 205" fill="none"/>`
  ),

  astronaut: () => G(
    `<rect x="102" y="196" width="196" height="150" rx="30"/>` +
    tube('M138 240 L84 300', 44) + tube('M262 240 L318 186', 44) +
    `<circle cx="80" cy="306" r="22"/><circle cx="322" cy="180" r="22"/>` +
    `<rect x="138" y="318" width="50" height="62" rx="18"/><rect x="212" y="318" width="50" height="62" rx="18"/>` +
    `<rect x="124" y="206" width="152" height="140" rx="46"/>` +
    `<rect x="170" y="250" width="60" height="42" rx="8"/>` +
    `<circle cx="186" cy="271" r="7" fill="none"/><circle cx="214" cy="271" r="7" fill="none"/>` +
    `<circle cx="200" cy="132" r="96"/>` +
    `<ellipse cx="200" cy="138" rx="70" ry="58"/>` + face(200, 128, 40, 10, 28, 26)
  ),

  planet: () => G(
    `<ellipse cx="200" cy="210" rx="178" ry="52" transform="rotate(-15 200 210)" fill="none"/>` +
    `<circle cx="200" cy="200" r="108"/>` +
    `<path d="M110 150 Q200 175 292 148 M98 240 Q200 262 302 236" fill="none"/>` +
    face(200, 196, 50, 12, 34, 30) +
    `<path d="M28 256 A178 52 -15 0 0 372 164" fill="none"/>` +
    `<path d="${'M58 60 L64 74 L78 78 L64 82 L58 96 L52 82 L38 78 L52 74 Z'}"/>` +
    `<path d="M340 330 L345 342 L357 346 L345 350 L340 362 L335 350 L323 346 L335 342 Z"/>`
  ),

  star: () => G(
    `<polygon points="${starPoints(200, 212, 178, 86)}"/>` + face(200, 210, 50, 12, 34, 30)
  ),

  penguin: () => G(
    `<path d="M95 182 Q30 262 88 318 Q108 282 104 226 Z"/><path d="M305 182 Q370 262 312 318 Q292 282 296 226 Z"/>` +
    `<ellipse cx="160" cy="372" rx="38" ry="16"/><ellipse cx="240" cy="372" rx="38" ry="16"/>` +
    `<ellipse cx="200" cy="215" rx="115" ry="152"/>` +
    `<path d="M200 98 Q120 110 128 210 Q118 330 200 352 Q282 330 272 210 Q280 110 200 98 Z" fill="none"/>` +
    eye(175, 150, 11) + eye(225, 150, 11) +
    `<path d="M182 170 L218 170 L200 194 Z"/>`
  ),

  ufo: () => G(
    `<path d="M150 262 L110 372 M200 270 L200 382 M250 262 L290 372" fill="none" stroke-dasharray="2 22"/>` +
    `<path d="M128 175 Q128 72 200 72 Q272 72 272 175 Z"/>` + face(200, 128, 40, 10, 26, 22) +
    `<ellipse cx="200" cy="238" rx="72" ry="22"/>` +
    `<ellipse cx="200" cy="192" rx="172" ry="56"/>` +
    `<circle cx="88" cy="200" r="13" fill="none"/><circle cx="144" cy="214" r="13" fill="none"/><circle cx="200" cy="218" r="13" fill="none"/>` +
    `<circle cx="256" cy="214" r="13" fill="none"/><circle cx="312" cy="200" r="13" fill="none"/>`
  ),

  snowflake: () => G(
    Array.from({ length: 6 }, (_, i) => {
      const r = (i * 60);
      return `<g transform="rotate(${r} 200 200)">${tube('M200 200 L200 42', 34)}${tube('M200 102 L160 72 M200 102 L240 72', 26)}</g>`;
    }).join('') +
    `<circle cx="200" cy="200" r="66"/>` + face(200, 192, 40, 10, 26, 24)
  ),

  gingerbread: () => G(
    tube('M96 222 L304 222', 74) +
    tube('M168 262 L132 362', 74) + tube('M232 262 L268 362', 74) +
    `<ellipse cx="200" cy="252" rx="72" ry="88"/>` +
    `<path d="M74 205 l10 17 l-10 17 M326 205 l-10 17 l10 17 M110 348 l18 10 l18 -6 M290 348 l-18 10 l-18 -6" fill="none"/>` +
    `<circle cx="200" cy="222" r="11"/><circle cx="200" cy="258" r="11"/><circle cx="200" cy="294" r="11"/>` +
    `<circle cx="200" cy="108" r="68"/>` + face(200, 100, 40, 10, 32, 24)
  ),

  cupcake: () => G(
    `<path d="M112 230 L138 372 H262 L288 230 Z"/>` +
    `<path d="M150 236 L164 368 M200 236 V368 M250 236 L236 368" fill="none"/>` +
    `<path d="M96 238 Q78 190 124 180 Q118 122 176 126 Q200 72 246 122 Q302 116 286 178 Q326 192 304 238 Z"/>` +
    `<path d="M150 160 l12 -6 M220 150 l10 8 M250 200 l12 -4 M180 200 l-10 6" fill="none"/>` +
    `<path d="M226 72 Q232 50 252 42" fill="none"/><circle cx="224" cy="86" r="22"/>` +
    `<rect x="146" y="262" width="108" height="64" rx="20" fill="#fff" stroke="none"/>` +
    face(200, 284, 40, 10, 28, 24)
  ),

  lollipop: () => G(
    `<rect x="188" y="236" width="24" height="150" rx="10"/>` +
    `<path d="M200 262 L150 236 L150 290 Z M200 262 L250 236 L250 290 Z"/><circle cx="200" cy="262" r="12"/>` +
    `<circle cx="200" cy="140" r="118"/>` +
    `<path d="M200 140 m-70 0 a70 70 0 1 1 70 70 M200 140 m-100 -30 a106 106 0 0 1 150 -60" fill="none"/>` +
    `<circle cx="200" cy="140" r="54"/>` + face(200, 132, 36, 9, 24, 22)
  ),

  icecream: () => G(
    `<path d="M136 226 L200 388 L264 226 Z"/>` +
    `<path d="M160 260 L240 260 M172 292 L228 292 M184 324 L216 324 M158 238 L210 350 M242 238 L190 350" fill="none"/>` +
    `<path d="M112 222 A90 90 0 1 1 288 222 Q268 252 246 228 Q224 254 200 230 Q176 254 154 228 Q132 252 112 222 Z"/>` +
    `<path d="M200 52 Q204 30 222 22" fill="none"/><circle cx="198" cy="64" r="20"/>` +
    face(200, 158, 44, 11, 30, 28)
  ),

  snowman: () => G(
    `<path d="M144 186 L72 140 M100 158 L84 128 M300 186 L330 130 M318 152 L344 146" fill="none"/>` +
    `<circle cx="200" cy="306" r="86"/>` +
    `<circle cx="200" cy="196" r="62"/>` +
    `<circle cx="200" cy="232" r="7" fill="${INK}"/><circle cx="200" cy="200" r="7" fill="${INK}"/><circle cx="200" cy="300" r="8" fill="${INK}"/><circle cx="200" cy="336" r="8" fill="${INK}"/>` +
    `<circle cx="200" cy="104" r="52"/>` +
    `<path d="M150 146 Q200 166 250 146 L252 166 Q200 186 148 166 Z"/>` +
    `<path d="M222 166 L232 222 L254 216 L244 162 Z"/>` +
    `<rect x="158" y="18" width="84" height="44" rx="6"/><rect x="136" y="58" width="128" height="14" rx="7"/>` +
    eye(182, 96, 9) + eye(218, 96, 9) +
    `<path d="M200 108 L238 114 L200 122 Z"/>` +
    `<path d="M180 130 Q200 140 220 130" fill="none"/>`
  ),

  gift: () => G(
    `<ellipse cx="236" cy="98" rx="44" ry="26" transform="rotate(-28 236 98)"/>` +
    `<ellipse cx="290" cy="98" rx="44" ry="26" transform="rotate(28 290 98)"/>` +
    `<rect x="80" y="172" width="240" height="200" rx="12"/>` +
    `<rect x="64" y="128" width="272" height="58" rx="12"/>` +
    `<rect x="245" y="128" width="40" height="244"/>` +
    `<circle cx="265" cy="118" r="18"/>` +
    face(162, 262, 46, 11, 32, 30)
  ),

  'christmas-tree': () => G(
    `<rect x="170" y="318" width="60" height="62" rx="6"/>` +
    `<path d="M200 168 L64 326 H336 Z"/>` +
    `<path d="M200 108 L96 236 H304 Z"/>` +
    `<path d="M200 56 L128 152 H272 Z"/>` +
    `<polygon points="${starPoints(200, 50, 34, 15)}"/>` +
    `<circle cx="150" cy="210" r="12" fill="none"/><circle cx="250" cy="206" r="12" fill="none"/><circle cx="110" cy="300" r="12" fill="none"/><circle cx="290" cy="298" r="12" fill="none"/>` +
    face(200, 262, 46, 11, 32, 28)
  ),

  cake: () => G(
    `<ellipse cx="200" cy="364" rx="172" ry="22"/>` +
    `<rect x="70" y="250" width="260" height="112" rx="16"/>` +
    `<path d="M70 272 Q92 296 114 272 Q136 296 158 272 Q180 296 202 272 Q224 296 246 272 Q268 296 290 272 Q312 296 330 272" fill="none"/>` +
    `<rect x="116" y="170" width="168" height="84" rx="14"/>` +
    `<path d="M116 190 Q137 210 158 190 Q179 210 200 190 Q221 210 242 190 Q263 210 284 190" fill="none"/>` +
    `<rect x="148" y="108" width="18" height="64" rx="5"/><rect x="191" y="100" width="18" height="72" rx="5"/><rect x="234" y="108" width="18" height="64" rx="5"/>` +
    `<path d="M157 98 Q144 80 157 60 Q170 80 157 98 Z M200 90 Q187 72 200 52 Q213 72 200 90 Z M243 98 Q230 80 243 60 Q256 80 243 98 Z"/>` +
    face(200, 314, 50, 11, 32, 24)
  ),

  balloon: () => G(
    `<path d="M200 318 Q168 350 200 372 Q232 392 206 398" fill="none"/>` +
    `<path d="M200 300 Q88 282 88 160 Q88 46 200 46 Q312 46 312 160 Q312 282 200 300 Z"/>` +
    `<path d="M188 298 L212 298 L218 318 L182 318 Z"/>` +
    `<path d="M128 126 Q138 90 170 78" fill="none"/>` +
    face(200, 170, 56, 13, 40, 34)
  ),

  // ---- v2.2 worlds: shop, sports, letters, farm, safari, island, Eid, Ramadan ----
  bread: () => G(
    `<path d="M60 250 Q40 150 140 130 Q200 90 260 130 Q360 150 340 250 Q330 300 280 300 H120 Q70 300 60 250 Z"/>` +
    `<path d="M140 150 Q150 180 130 205 M200 135 Q212 170 192 198 M260 150 Q270 180 250 205" fill="none"/>` +
    face(200, 238, 52, 11, 34, 26)
  ),
  apple: () => G(
    `<path d="M200 110 Q206 70 236 52" fill="none"/><path d="M212 84 Q258 44 290 76 Q252 104 212 84 Z"/>` +
    `<path d="M200 118 Q150 86 104 120 Q56 160 74 248 Q96 350 168 360 Q190 362 200 350 Q210 362 232 360 Q304 350 326 248 Q344 160 296 120 Q250 86 200 118 Z"/>` +
    face(200, 220, 60, 12, 40, 34)
  ),
  carrot: () => G(
    `<path d="M170 92 Q150 40 172 24 Q190 54 196 88 M206 88 Q214 40 244 30 Q250 64 222 96 M196 90 Q200 46 204 18 Q222 50 214 92" />` +
    `<path d="M136 120 Q200 80 264 120 Q262 200 218 330 Q200 380 182 330 Q138 200 136 120 Z"/>` +
    `<path d="M160 230 L184 226 M220 270 L242 266 M170 300 L188 298" fill="none"/>` +
    face(200, 170, 50, 11, 32, 26)
  ),
  milk: () => G(
    `<path d="M120 130 L160 70 H240 L280 130 Z"/><rect x="160" y="44" width="80" height="30" rx="6"/>` +
    `<rect x="120" y="128" width="160" height="240" rx="10"/>` +
    `<path d="M120 196 Q160 176 200 196 Q240 216 280 196" fill="none"/>` +
    face(200, 262, 52, 11, 34, 28)
  ),
  'soccer-ball': () => G(
    `<circle cx="200" cy="208" r="150"/>` +
    `<polygon points="200,150 240,180 226,226 174,226 160,180"/>` +
    `<path d="M200 150 L200 60 M240 180 L326 150 M226 226 L280 300 M174 226 L120 300 M160 180 L74 150" fill="none"/>` +
    eye(178, 186, 8) + eye(222, 186, 8) + smile(200, 204, 22)
  ),
  train: () => G(
    `<rect x="70" y="160" width="190" height="150" rx="14"/><rect x="250" y="210" width="90" height="100" rx="12"/>` +
    `<rect x="96" y="96" width="110" height="70" rx="10"/><rect x="288" y="150" width="30" height="62" rx="6"/>` +
    `<path d="M300 146 Q290 110 316 96 Q330 70 356 84" fill="none"/>` +
    `<circle cx="120" cy="330" r="34"/><circle cx="210" cy="330" r="34"/><circle cx="300" cy="330" r="30"/>` +
    face(165, 224, 52, 11, 34, 28)
  ),
  car: () => G(
    `<path d="M40 272 Q36 214 92 206 L132 150 Q146 130 176 130 H262 Q290 130 306 152 L338 204 Q368 210 366 272 Z"/>` +
    `<path d="M146 200 L170 156 H216 V200 Z"/><path d="M234 200 V156 H270 Q282 156 290 168 L312 200 Z"/>` +
    `<circle cx="112" cy="282" r="40"/><circle cx="112" cy="282" r="14"/>` +
    `<circle cx="296" cy="282" r="40"/><circle cx="296" cy="282" r="14"/>` +
    `<path d="M346 236 H366 M40 236 H58" fill="none"/>` + face(200, 238, 46, 9, 26, 18)
  ),
  flyingCar: () => G(
    `<path d="M70 250 Q20 200 70 178 L150 196 Z"/><path d="M330 250 Q380 200 330 178 L250 196 Z"/>` +
    `<path d="M80 262 Q76 206 128 198 L156 150 Q166 134 190 134 H244 Q268 134 280 152 L304 198 Q326 206 322 262 Z"/>` +
    `<path d="M168 196 L184 160 H216 V196 Z"/><path d="M232 196 V160 H258 L276 196 Z"/>` +
    `<path d="M140 300 Q200 340 260 300" fill="none" stroke-dasharray="2 20"/>` +
    `<ellipse cx="200" cy="276" rx="108" ry="18"/>` + face(200, 232, 40, 8, 22, 16)
  ),
  cow: () => G(
    `<path d="M110 130 Q70 110 60 140 Q90 156 120 150 M290 130 Q330 110 340 140 Q310 156 280 150"/>` +
    `<path d="M150 104 Q140 70 160 64 M250 104 Q260 70 240 64" fill="none"/>` +
    `<path d="M120 140 Q120 90 200 90 Q280 90 280 140 L270 250 Q200 270 130 250 Z"/>` +
    `<ellipse cx="200" cy="290" rx="86" ry="62"/><circle cx="176" cy="290" r="9" fill="${INK}"/><circle cx="224" cy="290" r="9" fill="${INK}"/>` +
    `<path d="M150 160 Q170 140 190 170 Q170 196 150 160 Z" fill="${INK}"/>` +
    eye(170, 196, 11) + eye(234, 196, 11)
  ),
  duck: () => G(
    `<path d="M70 250 Q60 340 190 350 Q330 356 340 260 Q300 280 260 270 Q250 200 200 214 Q130 220 70 250 Z"/>` +
    `<circle cx="196" cy="150" r="78"/>` +
    `<path d="M260 150 Q320 140 336 168 Q300 190 258 176 Z"/>` +
    `<path d="M120 270 Q160 250 200 284" fill="none"/>` +
    eye(214, 128, 12)
  ),
  giraffe: () => G(
    `<path d="M160 380 V300 M200 380 V300 M262 380 V300 M300 380 V300" fill="none"/>` +
    `<ellipse cx="230" cy="280" rx="100" ry="56"/>` +
    `<path d="M140 260 L120 110 L170 104 L190 250 Z"/>` +
    `<ellipse cx="140" cy="86" rx="56" ry="38"/><path d="M120 54 L116 30 M156 52 L160 28" fill="none"/><circle cx="116" cy="26" r="8"/><circle cx="160" cy="24" r="8"/>` +
    `<circle cx="150" cy="170" r="12"/><circle cx="210" cy="270" r="16"/><circle cx="262" cy="290" r="14"/><circle cx="246" cy="256" r="10"/>` +
    eye(128, 80, 9) + eye(160, 78, 9) + smile(140, 100, 22)
  ),
  parrot: () => G(
    `<path d="M210 290 Q240 360 220 390 M240 288 Q280 350 270 384" fill="none"/>` +
    `<path d="M150 150 Q140 70 220 64 Q300 66 300 150 Q310 250 240 300 Q160 310 150 230 Z"/>` +
    `<path d="M150 170 Q90 200 110 270 Q150 250 172 220 Z"/>` +
    `<path d="M260 120 Q320 120 320 170 Q300 160 270 166 Z"/>` +
    `<path d="M200 70 Q190 30 214 20 Q220 46 226 66" />` +
    eye(232, 116, 12)
  ),
  'treasure-chest': () => G(
    `<path d="M70 190 Q70 100 200 100 Q330 100 330 190 Z"/>` +
    `<rect x="70" y="190" width="260" height="160" rx="12"/>` +
    `<rect x="70" y="232" width="260" height="22"/><rect x="180" y="214" width="40" height="56" rx="8"/>` +
    `<path d="M100 186 Q110 120 160 112 M300 186 Q290 120 240 112" fill="none"/>` +
    face(200, 304, 70, 10, 34, 20)
  ),
  lantern: () => G(
    `<path d="M200 20 V52" fill="none"/><circle cx="200" cy="58" r="12"/>` +
    `<path d="M150 110 L200 66 L250 110 Z"/>` +
    `<path d="M140 110 H260 L280 290 H120 Z"/>` +
    `<path d="M170 110 L160 290 M230 110 L240 290 M128 200 H272" fill="none"/>` +
    `<path d="M120 290 H280 L250 330 H150 Z"/><path d="M200 330 V370" fill="none"/>` +
    face(200, 160, 44, 10, 28, 22)
  ),
};

/** Small decorative motifs for the printable page border (40×40 box). */
export const MOTIFS = {
  leaf: `<path d="M6 34 Q6 6 34 6 Q34 34 6 34 Z M6 34 L24 16" fill="#fff"/>`,
  flower: `<circle cx="20" cy="9" r="7"/><circle cx="31" cy="20" r="7"/><circle cx="20" cy="31" r="7"/><circle cx="9" cy="20" r="7"/><circle cx="20" cy="20" r="6"/>`,
  star: `<polygon points="${starPoints(20, 21, 18, 8)}"/>`,
  bubble: `<circle cx="16" cy="22" r="12"/><circle cx="32" cy="8" r="6"/>`,
  snowflake: `<path d="M20 2 V38 M4 11 L36 29 M4 29 L36 11" fill="none"/>`,
  candy: `<circle cx="20" cy="20" r="10"/><path d="M10 20 L2 12 L2 28 Z M30 20 L38 12 L38 28 Z"/>`,
  balloon: `<ellipse cx="20" cy="15" rx="11" ry="13"/><path d="M20 28 Q16 34 21 39" fill="none"/>`,
  heart: `<path d="M20 34 Q4 22 6 12 Q9 3 20 11 Q31 3 34 12 Q36 22 20 34 Z"/>`,
  moon: `<path d="M26 4 A16 16 0 1 0 36 28 A13 13 0 1 1 26 4 Z"/>`,
  ball: `<circle cx="20" cy="20" r="15"/><polygon points="20,13 26,18 24,25 16,25 14,18" fill="#fff"/>`,
  letter: `<path d="M10 34 L20 6 L30 34 M14 24 H26" fill="none"/>`,
  apple: `<path d="M20 12 Q10 4 6 16 Q4 34 20 36 Q36 34 34 16 Q30 4 20 12 Z"/>`,
};

export function artIds() { return Object.keys(ART); }

/** The drawing as an SVG fragment (400×400), or null when the id is unknown. */
export function artSvg(id) {
  const fn = ART[id];
  return fn ? fn() : null;
}

/** A standalone <svg> for thumbnails. */
export function artThumb(id) {
  const body = artSvg(id);
  if (!body) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 420 420" role="img">${body}</svg>`;
}

export function motifSvg(name) {
  return MOTIFS[name] || MOTIFS.star;
}
