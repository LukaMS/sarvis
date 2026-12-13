import { describe, expect, it } from 'vitest';

import { addressBucket, callerKey, clientAddress, jwtSubject } from './caller.ts';

describe('clientAddress (P5B.10)', () => {
  it("reads the gateway's headers and ignores x-forwarded-for", () => {
    const h = new Headers({
      'x-forwarded-for': '203.0.113.7',
      'x-real-ip': '198.51.100.2',
      'cf-connecting-ip': '198.51.100.1',
    });
    expect(clientAddress(h)).toBe('198.51.100.1');
    expect(clientAddress(new Headers({ 'x-real-ip': '198.51.100.2' }))).toBe('198.51.100.2');
    expect(clientAddress(new Headers({ 'x-forwarded-for': '203.0.113.7' }))).toBeNull();
    expect(clientAddress(new Headers({ 'cf-connecting-ip': 'not an address' }))).toBeNull();
  });
});

describe('addressBucket', () => {
  it('keeps IPv4 whole and IPv6 by its /64', () => {
    expect(addressBucket('198.51.100.1')).toBe('198.51.100.1');
    expect(addressBucket('2001:db8:85a3:12::8a2e:370:7334')).toBe('2001:db8:85a3:12::/64');
    expect(addressBucket('2001:DB8:85A3:0012:0:8a2e:370:7334')).toBe('2001:db8:85a3:12::/64');
    expect(addressBucket('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(addressBucket('::1')).toBe('0:0:0:0::/64');
    expect(addressBucket('::ffff:198.51.100.1')).toBe('198.51.100.1');
  });

  it('puts two addresses of one /64 in one bucket', () => {
    expect(addressBucket('2001:db8:1:2:aaaa::1')).toBe(addressBucket('2001:db8:1:2:bbbb::9'));
    expect(addressBucket('2001:db8:1:2::1')).not.toBe(addressBucket('2001:db8:1:3::1'));
  });
});

describe('callerKey', () => {
  it('is a keyed hash that the claim accepts, and holds no address', async () => {
    const k = await callerKey('ip', '198.51.100.1', 'secret');
    expect(k).toMatch(/^ip:[0-9a-f]{32}$/);
    expect(k).not.toContain('198');
    expect(await callerKey('ip', '198.51.100.1', 'secret')).toBe(k);
    expect(await callerKey('ip', '198.51.100.1', 'other')).not.toBe(k);
    expect(await callerKey('user', '198.51.100.1', 'secret')).toMatch(/^user:[0-9a-f]{32}$/);
  });
});

describe('jwtSubject', () => {
  const jwt = (payload: object) =>
    `x.${btoa(JSON.stringify(payload)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.y`;

  it("reads a user token's sub, and nothing from the public key", () => {
    expect(
      jwtSubject(jwt({ sub: 'b1f0c1de-0000-4000-8000-000000000001', role: 'authenticated' })),
    ).toBe('b1f0c1de-0000-4000-8000-000000000001');
    expect(jwtSubject(jwt({ role: 'anon', iss: 'supabase' }))).toBeNull();
    expect(jwtSubject('sb_publishable_abc')).toBeNull();
    expect(jwtSubject('a.%%%.b')).toBeNull();
  });
});
