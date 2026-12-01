/** Tiny JSON Schema helpers for the subset used by the workflows. */

/** OpenAI strict mode: every object needs additionalProperties:false and all properties required. */
export function assertStrictSchema(schema, path = '$') {
  if (schema.type === 'object') {
    if (schema.additionalProperties !== false) throw new Error(`${path}: strict schemas need additionalProperties:false`);
    const keys = Object.keys(schema.properties || {});
    const required = new Set(schema.required || []);
    for (const k of keys) if (!required.has(k)) throw new Error(`${path}.${k}: strict schemas must list every property in required`);
    for (const k of keys) assertStrictSchema(schema.properties[k], `${path}.${k}`);
  } else if (schema.type === 'array') {
    if (!schema.items) throw new Error(`${path}: array without items`);
    assertStrictSchema(schema.items, `${path}[]`);
  } else if (!['string', 'integer', 'number', 'boolean'].includes(schema.type)) {
    throw new Error(`${path}: unsupported type ${schema.type}`);
  }
}

/** Validate data against the schema; returns a list of problems. */
export function validate(schema, data, path = '$', problems = []) {
  const t = schema.type;
  if (t === 'object') {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return problems.push(`${path}: expected object`), problems;
    for (const k of schema.required || []) if (!(k in data)) problems.push(`${path}.${k}: missing`);
    for (const k of Object.keys(data)) {
      if (!schema.properties[k]) problems.push(`${path}.${k}: not allowed`);
      else validate(schema.properties[k], data[k], `${path}.${k}`, problems);
    }
  } else if (t === 'array') {
    if (!Array.isArray(data)) problems.push(`${path}: expected array`);
    else data.forEach((d, i) => validate(schema.items, d, `${path}[${i}]`, problems));
  } else if (t === 'string') {
    if (typeof data !== 'string') problems.push(`${path}: expected string`);
  } else if (t === 'integer') {
    if (!Number.isInteger(data)) problems.push(`${path}: expected integer`);
  } else if (t === 'number') {
    if (typeof data !== 'number') problems.push(`${path}: expected number`);
  } else if (t === 'boolean') {
    if (typeof data !== 'boolean') problems.push(`${path}: expected boolean`);
  }
  return problems;
}
