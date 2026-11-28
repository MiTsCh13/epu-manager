import { afterEach, describe, expect, it, vi } from 'vitest';
import { uid } from '@/lib/uid';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uid', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('liefert eine UUID v4', () => {
    expect(uid()).toMatch(UUID_V4);
  });

  it('funktioniert ohne crypto.randomUUID (http im WLAN, ältere Safari)', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array<ArrayBuffer>) => real.getRandomValues(a) });
    const ids = new Set(Array.from({ length: 50 }, () => uid()));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(UUID_V4);
  });
});
