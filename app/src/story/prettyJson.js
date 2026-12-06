/**
 * Readable JSON for hand-edited files (story.json, stage.json):
 * small objects / arrays stay on one line, big ones are indented.
 * Pure — used by the tools (Node) and the stage editor (browser).
 */
function oneLine(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(oneLine).join(', ')}]`;
  const keys = Object.keys(v).filter((k) => v[k] !== undefined);
  return `{ ${keys.map((k) => `${JSON.stringify(k)}: ${oneLine(v[k])}`).join(', ')} }`.replace('{  }', '{}');
}

export function prettyJson(value, width = 110) {
  const fmt = (v, indent) => {
    const flat = oneLine(v);
    if (v === null || typeof v !== 'object' || flat.length + indent.length <= width) return flat;
    const inner = indent + '  ';
    if (Array.isArray(v)) return `[\n${v.map((x) => inner + fmt(x, inner)).join(',\n')}\n${indent}]`;
    const keys = Object.keys(v).filter((k) => v[k] !== undefined);
    return `{\n${keys.map((k) => `${inner}${JSON.stringify(k)}: ${fmt(v[k], inner)}`).join(',\n')}\n${indent}}`;
  };
  return fmt(value, '') + '\n';
}
