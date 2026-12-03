/**
 * Doodle World — configuration system.
 * Loads every config file, validates it, applies sector presets and ENFORCES the
 * locked 30-character capacity product rule in both editions (spec §9, §13).
 *
 * Config files (all under app/config/):
 *   product.config.json      — product identity + active edition
 *   branding.config.json     — business name, logo, colors, typography, screens
 *   language.config.json     — supported languages and default
 *   experience.config.json   — worlds, messages, audio, session behavior
 *   remote.config.json       — Supabase connection (phone → screen drawings)
 *   capacity.config.json     — LOCKED commercial rule (30 characters, FIFO)
 *   worlds.config.json       — world package root + validation policy
 *
 * Per-client overrides come from app/clients/<id>/client.json (see core/license.js):
 * branding + experience are merged on top, the plan decides the worlds, capacity stays locked.
 */

import { emit } from './events.js';
import { withRemoteDefaults } from '../remote/remote.js';

const CONFIG_FILES = {
  product: 'config/product.config.json',
  branding: 'config/branding.config.json',
  language: 'config/language.config.json',
  experience: 'config/experience.config.json',
  remote: 'config/remote.config.json',
  capacity: 'config/capacity.config.json',
  worlds: 'config/worlds.config.json',
  presets: 'config/sectors/presets.json',
};

export const CAPACITY_LIMIT = 30; // Absolute product rule — never configurable above this.

let CONFIG = null;

async function fetchJson(url) {
  const res = await fetch(url, { cache: 'force-cache' });
  if (!res.ok) throw new Error(`Config fetch failed: ${url} (${res.status})`);
  return res.json();
}

function assert(condition, message) {
  if (!condition) throw new Error(`Config validation: ${message}`);
}

function validate(raw) {
  const c = raw.capacity;
  assert(c, 'capacity.config.json missing');
  assert(c.maxActiveCharacters === CAPACITY_LIMIT,
    `maxActiveCharacters must be exactly ${CAPACITY_LIMIT} in both editions (got ${c.maxActiveCharacters})`);
  assert(c.fifoReplacement === true, 'fifoReplacement must be enabled (product rule)');
  assert(c.locked === true, 'capacity.config.json must remain locked');
  assert(c.replacementPolicy === 'successful-addition-order', 'replacementPolicy must be successful-addition-order');

  assert(raw.product, 'product.config.json missing');
  assert(['standard', 'custom-branded'].includes(raw.product.edition), 'product.edition must be standard or custom-branded');
  assert(raw.branding, 'branding.config.json missing');
  assert(raw.branding.colors, 'branding.colors missing');
  assert(raw.language && ['ar', 'en'].includes(raw.language.default), 'language.default must be ar or en');
  assert(raw.experience, 'experience.config.json missing');
  assert(raw.remote && typeof raw.remote === 'object', 'remote.config.json missing');
  assert(raw.worlds, 'worlds.config.json missing');
  return raw;
}

/**
 * Sector presets seed experience defaults only — they can never touch capacity.
 */
function applyPreset(exp, preset) {
  if (!preset) return exp;
  const seeded = JSON.parse(JSON.stringify(exp));
  if (preset.welcome) seeded.welcomeMessages = { ...seeded.welcomeMessages, ...preset.welcome };
  if (preset.recommendedWorld) {
    seeded.defaultWorld = seeded.enabledWorlds.includes(preset.recommendedWorld)
      ? preset.recommendedWorld
      : seeded.defaultWorld;
  }
  if (preset.soundProfile?.volume != null) {
    seeded.audio.masterVolume = Math.min(1, Math.max(0, preset.soundProfile.volume));
    seeded.audio.sfxEnabled = !!preset.soundProfile.sfx;
  }
  seeded.sectorPreset = preset.id;
  seeded.presetStyle = {
    colors: preset.colors || null,
    visualStyle: preset.visualStyle || null,
    interactionStyle: preset.interactionStyle || null,
  };
  return seeded;
}

export async function loadConfigs({ settingsOverrides = null, client = null } = {}) {
  const keys = Object.keys(CONFIG_FILES);
  const values = await Promise.all(keys.map((k) => fetchJson(CONFIG_FILES[k])));
  const raw = Object.fromEntries(keys.map((k, i) => [k, values[i]]));
  validate(raw);

  // Client overrides (app/clients/<id>/client.json → branding / experience). Never capacity.
  if (client?.branding) raw.branding = deepMerge(raw.branding, client.branding);
  if (client?.experience) raw.experience = deepMerge(raw.experience, client.experience);

  let experience = raw.experience;
  if (experience.sectorPreset && raw.presets?.presets) {
    const preset = raw.presets.presets.find((p) => p.id === experience.sectorPreset);
    experience = applyPreset(experience, preset);
  }

  // Operator runtime overrides (Settings screen) apply to experience only.
  if (settingsOverrides?.experience) {
    experience = deepMerge(experience, settingsOverrides.experience);
  }

  // The client's plan decides which worlds exist on this screen (applied last — nothing overrides it).
  if (client) experience = applyClientWorlds(experience, client);

  CONFIG = {
    product: raw.product,
    branding: raw.branding,
    language: raw.language,
    experience,
    remote: withRemoteDefaults(raw.remote),
    capacity: raw.capacity,
    worlds: raw.worlds,
    presets: raw.presets,
    license: client ? {
      clientId: client.id,
      plan: client.plan,
      demo: client.demo,
      subscription: client.subscription,
      contactUrl: client.contactUrl,
      displayName: client.displayName,
      requiresLogin: !!client.auth,
    } : { clientId: null, plan: 'standard', demo: null, subscription: null, requiresLogin: false },
  };
  emit('config:loaded', CONFIG);
  return CONFIG;
}

/** Restrict worlds to the client's list (private-world = exactly one). */
export function applyClientWorlds(experience, client) {
  const exp = { ...experience };
  if (Array.isArray(client.worlds) && client.worlds.length) exp.enabledWorlds = [...client.worlds];
  const wanted = client.defaultWorld || exp.defaultWorld;
  exp.defaultWorld = exp.enabledWorlds.includes(wanted) ? wanted : exp.enabledWorlds[0];
  return exp;
}

export function getConfig() {
  if (!CONFIG) throw new Error('Configs not loaded yet — call loadConfigs() first');
  return CONFIG;
}

export function deepMerge(base, patch) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  if (!patch || typeof patch !== 'object') return out;
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && base?.[key] && typeof base[key] === 'object' && !Array.isArray(base[key])) {
      out[key] = deepMerge(base[key], value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}
