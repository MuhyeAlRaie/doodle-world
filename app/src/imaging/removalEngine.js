/**
 * Doodle World — background-removal engine selector.
 *
 *   1. Neural model (IMG.LY isnet_quint8, vendored, offline) when available.
 *   2. Otherwise — or when the model's result fails the quality gate — the
 *      local CIELAB flood-fill engine (backgroundRemoval.js).
 *
 * The experience never depends on the model being present: a missing/failed
 * model only changes which engine produces the cut-out.
 */

import { removeBackground, DEFAULT_BR_OPTS } from './backgroundRemoval.js';
import { removeBackgroundML, ML_DEFAULTS } from './mlRemoval.js';
import { logDiagnostic } from '../core/errors.js';

/**
 * @param {{data,width,height}} paper perspective-corrected, upright paper
 * @param {{br?:object, ml?:object}} cfg
 * @returns {Promise<{result:object, engine:'ml'|'lab', fallbackReason:string|null}>}
 */
export async function runRemoval(paper, { br = {}, ml = {} } = {}) {
  const mlCfg = { ...ML_DEFAULTS, ...ml };
  const minFg = br.minForegroundRatio ?? DEFAULT_BR_OPTS.minForegroundRatio;
  const maxFg = br.maxForegroundRatio ?? DEFAULT_BR_OPTS.maxForegroundRatio;
  const passes = (r) => r.metrics.foregroundRatio >= minFg && r.metrics.foregroundRatio <= maxFg;

  let fallbackReason = null;
  if (mlCfg.engine !== 'lab') {
    try {
      const res = await removeBackgroundML(paper, mlCfg);
      if (passes(res)) return { result: res, engine: 'ml', fallbackReason: null };
      fallbackReason = 'ml-quality';
      logDiagnostic('warn', 'ml-removal', 'Neural result failed the quality gate — trying flood-fill', {
        fgRatio: Number(res.metrics.foregroundRatio.toFixed(4)),
      });
    } catch (err) {
      fallbackReason = 'ml-unavailable';
      logDiagnostic('info', 'ml-removal', 'Neural engine not used', { error: String(err?.message || err) });
    }
  } else {
    fallbackReason = 'engine-lab';
  }

  const lab = removeBackground(paper, br);
  lab.metrics.engine = 'lab';
  return { result: lab, engine: 'lab', fallbackReason };
}
