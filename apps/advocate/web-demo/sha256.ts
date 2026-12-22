// Browser stand-in for the one Node built-in the engine uses: createHash('sha256').update(s, 'utf8').digest('hex').
// The build aliases 'node:crypto' to this file, so src/core runs unchanged. scripts/web-demo.mjs --check compares it
// with Node's own crypto on fixed and random strings.
const K = new Uint32Array(64);
const H0 = new Uint32Array(8);
{
  // First 32 bits of the fractional parts of the cube roots (K) and square roots (H0) of the first primes.
  let n = 0;
  for (let p = 2; n < 64; p++) {
    let prime = true;
    for (let d = 2; d * d <= p; d++) if (p % d === 0) { prime = false; break; }
    if (!prime) continue;
    if (n < 8) H0[n] = (Math.sqrt(p) % 1) * 0x1_0000_0000;
    K[n++] = (Math.cbrt(p) % 1) * 0x1_0000_0000;
  }
}
const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

export function sha256(text: string): string {
  const msg = new TextEncoder().encode(text);
  const padded = new Uint8Array(((msg.length + 72) >> 6) << 6);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(msg.length / 0x2000_0000));
  view.setUint32(padded.length - 4, (msg.length << 3) >>> 0);
  const h = Uint32Array.from(H0);
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[i] = w[i - 16]! + s0 + w[i - 7]! + s1;
    }
    let [a, b, c, d, e, f, g, x] = h as unknown as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const t1 = (x + s1 + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      x = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, x].forEach((v, i) => { h[i] = h[i]! + v; });
  }
  return [...h].map((v) => v.toString(16).padStart(8, '0')).join('');
}

/** The subset of node:crypto's createHash that src/core/hash.ts calls. */
export function createHash(algorithm: string): { update(s: string, encoding: string): { digest(form: string): string } } {
  if (algorithm !== 'sha256') throw new Error(`createHash: ${algorithm} is not available in the browser demo`);
  return { update: (s) => ({ digest: () => sha256(s) }) };
}
