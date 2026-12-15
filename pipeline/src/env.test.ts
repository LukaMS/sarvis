import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  DEV_PROJECT_REF,
  LOCAL_API_PORT,
  PIPELINE_TARGETS,
  TARGET_VARS,
  emptyToUndefined,
  parseContactEmail,
  parseEnv,
  parseTarget,
  requireTarget,
  urlMatchesTarget,
} from './env.ts';
import { ConfigurationError } from './errors.ts';

const DEV_URL = `https://${DEV_PROJECT_REF}.supabase.co`;
const LOCAL_URL = `http://127.0.0.1:${LOCAL_API_PORT}`;
const KEY = 'test-service-role-key-0123456789';
const ANON = 'test-anon-key-0123456789-abcdef';

const devEnv = {
  PIPELINE_TARGET: 'dev',
  EXPO_PUBLIC_SUPABASE_URL: DEV_URL,
  SUPABASE_DEV_SERVICE_ROLE_KEY: KEY,
};
const localEnv = {
  PIPELINE_TARGET: 'local',
  SUPABASE_LOCAL_URL: LOCAL_URL,
  SUPABASE_LOCAL_SERVICE_ROLE_KEY: KEY,
};

function messageOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigurationError);
    return (e as Error).message;
  }
  throw new Error('expected a ConfigurationError');
}

describe('PIPELINE_TARGET', () => {
  it('is required, with no default', () => {
    const { PIPELINE_TARGET: _, ...noTarget } = devEnv;
    expect(messageOf(() => parseEnv(noTarget))).toMatch(
      /PIPELINE_TARGET: PIPELINE_TARGET is not set.*there is no default/,
    );
    expect(messageOf(() => parseTarget({ PIPELINE_TARGET: ' ' }))).toMatch(/is not set/);
  });

  it('is local or dev, nothing else', () => {
    for (const t of ['production', 'legacy', 'DEV', 'prod']) {
      const message = messageOf(() => parseEnv({ ...devEnv, PIPELINE_TARGET: t }));
      expect(message).toMatch(/PIPELINE_TARGET: must be `local` or `dev`/);
      expect(message).not.toContain(t);
    }
    expect(PIPELINE_TARGETS).toEqual(['local', 'dev']);
  });

  it('keeps the local port equal to supabase/config.toml', () => {
    const config = readFileSync(new URL('../../supabase/config.toml', import.meta.url), 'utf8');
    const api = /^\[api\][\s\S]*?^port = (\d+)$/m.exec(config);
    expect(Number(api?.[1])).toBe(LOCAL_API_PORT);
  });
});

describe('urlMatchesTarget: every target and URL pair', () => {
  const cases: [url: string, local: boolean, dev: boolean][] = [
    [LOCAL_URL, true, false],
    [`${LOCAL_URL}/`, true, false],
    [`http://localhost:${LOCAL_API_PORT}`, true, false],
    [DEV_URL, false, true],
    [`${DEV_URL}/`, false, true],
    // The wrong port, scheme, host, or a path: refused by both.
    ['http://127.0.0.1:54321', false, false],
    [`https://127.0.0.1:${LOCAL_API_PORT}`, false, false],
    [`http://192.168.1.5:${LOCAL_API_PORT}`, false, false],
    [`${LOCAL_URL}/rest/v1`, false, false],
    [`http://${DEV_PROJECT_REF}.supabase.co`, false, false],
    [`${DEV_URL}:8443`, false, false],
    [`${DEV_URL}/rest/v1`, false, false],
    [`${DEV_URL}?x=1`, false, false],
    ['https://otherproject.supabase.co', false, false],
    [`https://${DEV_PROJECT_REF}.supabase.co.evil.test`, false, false],
    ['not a url', false, false],
  ];
  it.each(cases)('%s: local %s, dev %s', (url, local, dev) => {
    expect(urlMatchesTarget('local', url)).toBe(local);
    expect(urlMatchesTarget('dev', url)).toBe(dev);
  });
});

describe('parseEnv', () => {
  it('reads the dev variables for dev', () => {
    expect(parseEnv(devEnv)).toEqual({
      target: 'dev',
      supabaseUrl: DEV_URL,
      serviceRoleKey: KEY,
      anonKey: null,
      contactEmail: null,
    });
    expect(parseEnv({ ...devEnv, EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON }).anonKey).toBe(ANON);
  });

  it('reads the local variables for local', () => {
    expect(parseEnv({ ...localEnv, SUPABASE_LOCAL_ANON_KEY: ANON })).toEqual({
      target: 'local',
      supabaseUrl: LOCAL_URL,
      serviceRoleKey: KEY,
      anonKey: ANON,
      contactEmail: null,
    });
  });

  it("never reads the other target's variables", () => {
    // Local with only the dev variables set: refused, the dev key is not used.
    const message = messageOf(() => parseEnv({ ...devEnv, PIPELINE_TARGET: 'local' }));
    expect(message).toContain('SUPABASE_LOCAL_URL: SUPABASE_LOCAL_URL is not set');
    expect(message).toContain('SUPABASE_LOCAL_SERVICE_ROLE_KEY: SUPABASE_LOCAL_SERVICE_ROLE_KEY');
    // Both sets present: each target takes its own.
    const both = { ...devEnv, ...localEnv, SUPABASE_LOCAL_SERVICE_ROLE_KEY: `${KEY}-local` };
    expect(parseEnv({ ...both, PIPELINE_TARGET: 'dev' })).toMatchObject({
      supabaseUrl: DEV_URL,
      serviceRoleKey: KEY,
    });
    expect(parseEnv({ ...both, PIPELINE_TARGET: 'local' })).toMatchObject({
      supabaseUrl: LOCAL_URL,
      serviceRoleKey: `${KEY}-local`,
    });
  });

  it('refuses a URL that does not match the target, by name and without the value', () => {
    const hosted = 'https://otherproject.supabase.co';
    const local = messageOf(() => parseEnv({ ...localEnv, SUPABASE_LOCAL_URL: DEV_URL }));
    expect(local).toMatch(/SUPABASE_LOCAL_URL: must be the local stack .* PIPELINE_TARGET=local/);
    expect(local).not.toContain('supabase.co');
    const dev = messageOf(() => parseEnv({ ...devEnv, EXPO_PUBLIC_SUPABASE_URL: LOCAL_URL }));
    expect(dev).toMatch(/EXPO_PUBLIC_SUPABASE_URL: must be the dev project .* PIPELINE_TARGET=dev/);
    expect(dev).not.toContain('127.0.0.1');
    const other = messageOf(() => parseEnv({ ...devEnv, EXPO_PUBLIC_SUPABASE_URL: hosted }));
    expect(other).not.toContain('otherproject');
    expect(messageOf(() => parseEnv({ ...devEnv, EXPO_PUBLIC_SUPABASE_URL: 'not a url' }))).toMatch(
      /EXPO_PUBLIC_SUPABASE_URL: not a valid URL$/m,
    );
  });

  it('reads an optional contact email', () => {
    expect(parseEnv({ ...devEnv, PIPELINE_CONTACT_EMAIL: 'owner@example.com' }).contactEmail).toBe(
      'owner@example.com',
    );
    expect(parseEnv({ ...devEnv, PIPELINE_CONTACT_EMAIL: ' ' }).contactEmail).toBeNull();
  });

  it('treats empty values as unset and names every missing variable', () => {
    for (const target of PIPELINE_TARGETS) {
      const vars = TARGET_VARS[target];
      const message = messageOf(() =>
        parseEnv({ PIPELINE_TARGET: target, [vars.url]: '  ', [vars.serviceRoleKey]: '' }),
      );
      expect(message).toContain(`${vars.url}: ${vars.url} is not set`);
      expect(message).toContain(`${vars.serviceRoleKey}: ${vars.serviceRoleKey} is not set`);
    }
  });

  it('never puts a value in the error message', () => {
    const secret = 'short-secret';
    const message = messageOf(() => parseEnv({ ...devEnv, SUPABASE_DEV_SERVICE_ROLE_KEY: secret }));
    expect(message).toMatch(/SUPABASE_DEV_SERVICE_ROLE_KEY: looks too short/);
    expect(message).not.toContain(secret);
  });
});

describe('requireTarget', () => {
  it('passes the named target and refuses the other by name', () => {
    expect(() => requireTarget({ target: 'local' }, 'local', 'check:writers')).not.toThrow();
    expect(messageOf(() => requireTarget({ target: 'dev' }, 'local', 'check:writers'))).toMatch(
      /check:writers runs only with PIPELINE_TARGET=local; .* PIPELINE_TARGET=dev\. Refusing/,
    );
  });
});

describe('parseContactEmail', () => {
  it('needs none of the database variables', () => {
    expect(parseContactEmail({ PIPELINE_CONTACT_EMAIL: 'owner@example.com' })).toBe(
      'owner@example.com',
    );
    expect(parseContactEmail({})).toBeNull();
    expect(parseContactEmail({ PIPELINE_CONTACT_EMAIL: '' })).toBeNull();
  });

  it('rejects a value that is not an email, naming the variable but not the value', () => {
    const value = 'not-an-email-at-all';
    expect(() => parseContactEmail({ PIPELINE_CONTACT_EMAIL: value })).toThrow(
      /PIPELINE_CONTACT_EMAIL: not a valid email address/,
    );
    try {
      parseContactEmail({ PIPELINE_CONTACT_EMAIL: value });
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigurationError);
      expect((e as Error).message).not.toContain(value);
    }
  });
});

describe('emptyToUndefined', () => {
  it('maps blank strings to undefined and leaves the rest', () => {
    expect(emptyToUndefined(' ')).toBeUndefined();
    expect(emptyToUndefined('x')).toBe('x');
    expect(emptyToUndefined(3)).toBe(3);
  });
});
