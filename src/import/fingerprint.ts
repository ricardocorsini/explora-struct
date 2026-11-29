export async function modelFingerprint(bytes: ArrayBuffer) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = await subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  // FNV-1a de 64 bits para WebViews sem SubtleCrypto.
  let high = 0xcbf29ce4, low = 0x84222325;
  for (const byte of new Uint8Array(bytes)) {
    const xor = (low ^ byte) >>> 0;
    const product = xor * 0x1b3;
    high = (Math.imul(high, 0x1b3) + (xor << 8) + Math.floor(product / 0x100000000)) >>> 0;
    low = product >>> 0;
  }
  return high.toString(16).padStart(8, '0') + low.toString(16).padStart(8, '0');
}
