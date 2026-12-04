import { describe, expect, it } from 'vitest';
import { canonicalJson, normHash, sha256Hex } from '../../src/core/hash';

describe('sha256Hex', () => {
  it('matches the published SHA-256 test vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('hashes the UTF-8 bytes of non-ASCII text', () => {
    // sha256 of the two UTF-8 bytes c3 a9 ("é"), not of the single Latin-1 byte e9.
    expect(sha256Hex('é')).toBe('4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c');
    expect(sha256Hex('é')).not.toBe('de2e331d891ae267a7009cb45b4e8830f170e0c937288ea2731a1941c7a53b0d');
  });
});

describe('canonicalJson', () => {
  it('sorts object keys recursively and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1, 2], c: 'x' } })).toBe('{"a":{"c":"x","d":[3,1,2]},"b":1}');
  });

  it('gives the same string whatever the key insertion order', () => {
    const x = { termsKey: 'k', clauses: [{ ref: '1', ord: 1 }], editionId: 'E1' };
    const y = { editionId: 'E1', clauses: [{ ord: 1, ref: '1' }], termsKey: 'k' };
    expect(canonicalJson(x)).toBe(canonicalJson(y));
  });

  it('drops undefined members but turns an undefined array element into null', () => {
    expect(canonicalJson({ a: undefined, b: null, c: [undefined, 1] })).toBe('{"b":null,"c":[null,1]}');
  });

  it('escapes strings like JSON and keeps booleans and numbers', () => {
    expect(canonicalJson({ s: 'a"b\n', t: true, n: -2.5 })).toBe('{"n":-2.5,"s":"a\\"b\\n","t":true}');
  });

  it('throws on values JSON cannot represent faithfully', () => {
    expect(() => canonicalJson({ n: Number.NaN })).toThrow(TypeError);
    expect(() => canonicalJson({ n: Number.POSITIVE_INFINITY })).toThrow(TypeError);
    expect(() => canonicalJson({ b: 1n })).toThrow(TypeError);
    expect(() => canonicalJson({ f: () => 1 })).toThrow(TypeError);
    expect(() => canonicalJson(undefined)).toThrow(TypeError);
  });
});

describe('normHash', () => {
  it('is the hash of the normalised text, so spacing, case and punctuation do not change it', () => {
    expect(normHash('We do not cover gradual leakage.')).toBe(sha256Hex('we do not cover gradual leakage'));
    expect(normHash('We  do NOT cover\n\ngradual leakage')).toBe(normHash('we do not cover gradual leakage'));
  });

  it('changes when a word changes', () => {
    expect(normHash('we cover gradual leakage')).not.toBe(normHash('we do not cover gradual leakage'));
  });
});
