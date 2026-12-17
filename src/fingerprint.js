function bytes(value) {
  const view = value instanceof ArrayBuffer
    ? new Uint8Array(value)
    : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return Array.from(view, byte => byte.toString(16).padStart(2, '0')).join('');
}

function encode(value, ancestors = new WeakSet()) {
  if (value === null) return ['null'];
  const type = typeof value;
  if (type === 'number') return [type, Object.is(value, -0) ? '-0' : String(value)];
  if (type === 'string' || type === 'boolean') return [type, value];
  if (type === 'bigint') return [type, String(value)];
  if (type === 'undefined') return [type];
  if (type !== 'object') throw new TypeError('Cannot fingerprint this value');
  if (ancestors.has(value)) throw new TypeError('Cannot fingerprint cyclic values');
  ancestors.add(value);
  try {
    if (value instanceof Date) return ['date', String(value.getTime())];
    if (value instanceof RegExp) return ['regexp', value.source, value.flags];
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return ['binary', value.constructor.name, bytes(value)];
    if (Array.isArray(value)) {
      return ['array', Array.from({ length: value.length }, (_, index) =>
        Object.hasOwn(value, index) ? encode(value[index], ancestors) : ['hole'])];
    }
    if (value instanceof Map) return ['map', [...value].map(([key, item]) => [encode(key, ancestors), encode(item, ancestors)])];
    if (value instanceof Set) return ['set', [...value].map(item => encode(item, ancestors))];
    if (![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
      throw new TypeError('Cannot fingerprint this object type; select supported fields');
    }
    return ['object', Object.keys(value).sort().map(key => [key, encode(value[key], ancestors)])];
  } finally { ancestors.delete(value); }
}

function fieldValue(row, path) {
  let value = row;
  for (const part of path.split('.')) {
    if (value == null || !Object.hasOwn(Object(value), part)) return ['missing'];
    value = value[part];
  }
  return ['value', encode(value)];
}

export function createFingerprint(fields) {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto is required for record fingerprints');
  const encoder = new TextEncoder();
  let digest = new Uint8Array(32);
  return {
    async update(keys, rows) {
      const records = rows.map((row, index) => [
        encode(keys[index]),
        fields === undefined ? encode(row) : fields.map(field => fieldValue(row, field))
      ]);
      const data = encoder.encode(JSON.stringify(records));
      const input = new Uint8Array(digest.length + data.length);
      input.set(digest);
      input.set(data, digest.length);
      digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
    },
    value() { return bytes(digest.buffer); }
  };
}
