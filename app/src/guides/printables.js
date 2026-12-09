/**
 * Doodle World — printable A4 coloring sheets (browser).
 *
 * Three kinds of sheet per world:
 *   character  a suggested character to colour (line art from art.js)
 *   free       an empty frame — "draw from your imagination"
 *   role       an empty frame for one story role (hero, friend, …)
 *
 * Each sheet is one SVG (1240×1754 = A4 portrait at 150 dpi). Download saves
 * a 300-dpi PNG (fonts and logo are embedded so the text renders correctly);
 * Print opens the browser print dialog (also "Save as PDF").
 */

import { artSvg, motifSvg } from './art.js';
import { wrapText, escapeXml } from './guideFormat.js';
import { t, bi, currentLang } from '../core/i18n.js';

const W = 1240;
const H = 1754;
const INK = '#1b1b1b';
const ROOT = new URL('../../', import.meta.url);
const FONTS = [
  { family: 'Baloo 2', file: 'assets/fonts/baloo2-latin-var.woff2', range: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+2074, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
  { family: 'Baloo Bhaijaan 2', file: 'assets/fonts/baloo-bhaijaan2-arabic-var.woff2', range: 'U+0600-06FF, U+0750-077F, U+0870-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC' },
];
const FONT_STACK = `'Baloo 2', 'Baloo Bhaijaan 2', 'Segoe UI', Tahoma, sans-serif`;

/** All sheets for one world, in the current language. */
export function sheetsForWorld({ manifest, guide, story, logoUrl }) {
  const sheets = [];
  if (!guide) return sheets;
  const worldName = bi(manifest.name);
  const typeName = (id) => bi((manifest.characterTypes || []).find((c) => c.id === id)?.name) || '';
  for (const c of guide.suggestedCharacters || []) {
    sheets.push({
      id: `char-${c.art}`,
      kind: 'character',
      label: bi(c.name),
      file: `${manifest.id}-${c.art}`,
      build: (opts) => buildSheet({
        art: c.art,
        title: t('guide.sheet.colorTitle', { name: bi(c.name) }),
        subtitle: t('guide.sheet.worldLine', { world: worldName }),
        tip: [c.type && typeName(c.type) ? t('guide.sheet.chooseType', { type: typeName(c.type) }) : null, t('guide.sheet.sendTip')],
        motif: guide.motif, logoUrl, footer: worldName, ...opts,
      }),
    });
  }
  sheets.push({
    id: 'free',
    kind: 'free',
    label: t('guide.sheet.freeTitle'),
    file: `${manifest.id}-free-drawing`,
    build: (opts) => buildSheet({
      prompt: bi(guide.freeDraw) || t('guide.sheet.freeDefault'),
      title: t('guide.sheet.freeTitle'),
      subtitle: t('guide.sheet.worldLine', { world: worldName }),
      tip: [t('guide.sheet.drawTip'), t('guide.sheet.sendTip')],
      motif: guide.motif, logoUrl, footer: worldName, ...opts,
    }),
  });
  for (const r of story?.guide?.drawRoles || []) {
    sheets.push({
      id: `role-${r.id}`,
      kind: 'role',
      label: bi(r.title),
      file: `${manifest.id}-${story.id}-${r.id}`,
      build: (opts) => buildSheet({
        prompt: bi(r.prompt),
        title: t('guide.sheet.roleTitle', { role: bi(r.title) }),
        subtitle: t('guide.sheet.storyLine', { story: bi(story.title) }),
        tip: [t('guide.sheet.drawTip'), t('guide.sheet.storyTip')],
        motif: guide.motif, logoUrl, footer: `${worldName} · ${bi(story.title)}`, ...opts,
      }),
    });
  }
  return sheets;
}

function textEl(str, x, y, { size = 32, weight = 600, fill = INK, anchor = 'middle' } = {}) {
  const rtl = currentLang() === 'ar';
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${rtl ? ' direction="rtl"' : ''}>${escapeXml(str)}</text>`;
}

function textBlock(str, x, y, width, { size = 30, lineGap = 1.35, ...rest } = {}) {
  const perChar = currentLang() === 'ar' ? 0.5 : 0.52;
  const lines = wrapText(str, Math.max(8, Math.floor(width / (size * perChar))));
  return { svg: lines.map((l, i) => textEl(l, x, y + i * size * lineGap, { size, ...rest })).join(''), height: lines.length * size * lineGap };
}

function border(motif) {
  const m = motifSvg(motif);
  const at = (x, y, rot = 0, s = 1.5) => `<g transform="translate(${x} ${y}) rotate(${rot} 20 20) scale(${s})" fill="#fff" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">${m}</g>`;
  const out = [];
  out.push(`<rect x="34" y="34" width="${W - 68}" height="${H - 68}" rx="46" fill="none" stroke="${INK}" stroke-width="5"/>`);
  out.push(`<rect x="52" y="52" width="${W - 104}" height="${H - 104}" rx="34" fill="none" stroke="${INK}" stroke-width="2.5" stroke-dasharray="1 16" stroke-linecap="round"/>`);
  for (const [x, y, r] of [[70, 70, -12], [W - 130, 70, 12], [70, H - 130, 8], [W - 130, H - 130, -8]]) out.push(at(x, y, r, 1.5));
  for (let y = 300; y < H - 220; y += 210) { out.push(at(58, y, (y % 3) * 10 - 10, 1.05)); out.push(at(W - 100, y + 100, 10 - (y % 3) * 10, 1.05)); }
  return out.join('');
}

/**
 * Build one sheet's SVG string.
 * opts.embed: { fontCss, logoData } — data URIs for standalone files (PNG export).
 */
export function buildSheet({ art = null, prompt = null, title, subtitle, tip = [], motif = 'star', logoUrl = null, footer = '', embed = null }) {
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  parts.push(`<style>${embed?.fontCss || ''} text{font-family:${FONT_STACK};}</style>`);
  parts.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);
  parts.push(border(motif));

  const logo = embed?.logoData || logoUrl;
  let y = 96;
  if (logo) { parts.push(`<image href="${escapeXml(logo)}" xlink:href="${escapeXml(logo)}" x="${W / 2 - 150}" y="${y}" width="300" height="140" preserveAspectRatio="xMidYMid meet"/>`); y += 232; }
  else y += 120;

  const titleBlock = textBlock(title, W / 2, y, 980, { size: 62, weight: 800 });
  parts.push(titleBlock.svg);
  y += titleBlock.height - 8;
  if (subtitle) { parts.push(textEl(subtitle, W / 2, y + 4, { size: 34, weight: 600, fill: '#555' })); y += 64; }
  parts.push(textEl(`${t('guide.sheet.name')}: ${'.'.repeat(46)}`, W / 2, y + 14, { size: 34, weight: 600 }));
  y += 52;

  const boxTop = Math.max(y, 470);
  const boxH = 1420 - boxTop;
  const boxW = Math.min(980, boxH + 40);
  const boxX = (W - boxW) / 2;
  parts.push(`<rect x="${boxX}" y="${boxTop}" width="${boxW}" height="${boxH}" rx="38" fill="none" stroke="#b9b9b9" stroke-width="3" stroke-dasharray="16 12"/>`);
  if (art) {
    const size = Math.min(boxW, boxH) - 40;
    const scale = size / 400;
    parts.push(`<g transform="translate(${W / 2 - size / 2} ${boxTop + (boxH - size) / 2}) scale(${scale.toFixed(4)})">${artSvg(art) || ''}</g>`);
  } else if (prompt) {
    parts.push(textBlock(prompt, W / 2, boxTop + 64, boxW - 120, { size: 32, weight: 600, fill: '#a3a3a3' }).svg);
  }

  const tips = tip.filter(Boolean);
  if (tips.length) {
    const tipY = 1452;
    parts.push(`<rect x="130" y="${tipY}" width="${W - 260}" height="${tips.length > 1 ? 150 : 100}" rx="28" fill="#fff" stroke="${INK}" stroke-width="3"/>`);
    tips.slice(0, 2).forEach((line, i) => parts.push(textEl(line, W / 2, tipY + 60 + i * 50, { size: 29, weight: i === 0 ? 700 : 600 })));
  }
  parts.push(textEl(`Doodle World · ${footer}`, W / 2, H - 82, { size: 24, weight: 600, fill: '#8a8a8a' }));
  parts.push('</svg>');
  return parts.join('');
}

// ———————————————————————— export: PNG + print ————————————————————————

let embedPromise = null;

async function toDataUrl(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} (HTTP ${res.status})`);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Fonts + logo as data URIs, so a standalone SVG → PNG keeps them. */
function embedAssets(logoUrl) {
  if (!embedPromise) {
    embedPromise = (async () => {
      const fontCss = (await Promise.all(FONTS.map(async (f) => {
        try {
          const data = await toDataUrl(new URL(f.file, ROOT));
          return `@font-face{font-family:'${f.family}';src:url(${data}) format('woff2');font-weight:400 800;unicode-range:${f.range};}`;
        } catch { return ''; }
      }))).join('');
      let logoData = null;
      if (logoUrl) { try { logoData = await toDataUrl(new URL(logoUrl, ROOT)); } catch { /* no logo */ } }
      return { fontCss, logoData };
    })().catch((err) => { embedPromise = null; throw err; });
  }
  return embedPromise;
}

/** Download one sheet as a 300-dpi PNG (2480×3508). */
export async function downloadSheetPng(sheet, { logoUrl = null } = {}) {
  const embed = await embedAssets(logoUrl);
  const svg = sheet.build({ embed });
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('sheet render failed')); img.src = url; });
    if (img.decode) await img.decode().catch(() => {});
    const canvas = document.createElement('canvas');
    canvas.width = W * 2; canvas.height = H * 2;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `doodle-world-${sheet.file}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Open the print dialog for one or more sheets (one A4 page each). */
export async function printSheets(sheets, { logoUrl = null, title = 'Doodle World' } = {}) {
  const embed = await embedAssets(logoUrl);
  const fontCss = embed.fontCss;
  const pages = sheets.map((s) => `<div class="page">${s.build({ embed: { fontCss: '', logoData: embed.logoData } })}</div>`).join('');
  const html = `<!doctype html><html lang="${currentLang()}"><head><meta charset="utf-8"><title>${escapeXml(title)}</title>
<style>${fontCss}
@page { size: A4 portrait; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.page { width: 210mm; height: 297mm; page-break-after: always; break-after: page; overflow: hidden; }
.page:last-child { page-break-after: auto; break-after: auto; }
.page svg { width: 100%; height: 100%; display: block; }
</style></head><body>${pages}</body></html>`;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;inset-inline-end:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open(); doc.write(html); doc.close();
  try { await doc.fonts?.ready; } catch { /* ignore */ }
  await new Promise((r) => setTimeout(r, 250));
  frame.contentWindow.focus();
  frame.contentWindow.print();
  setTimeout(() => frame.remove(), 60000);
}
