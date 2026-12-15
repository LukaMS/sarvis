// Pipeline configuration, validated once at startup so a bad .env fails loudly instead of running
// with wrong settings (adapted from legacy env.ts). Node loads the repo-root .env with
// --env-file-if-exists, so there is no dotenv dependency.
//
// The target is explicit (P6.12, D-165): PIPELINE_TARGET is `local` (the Supabase stack from
// supabase/config.toml) or `dev` (the hosted project; Phase 10 renames it `production`), with no
// default. Each target reads its own variables, and its URL must match it, so a run can only write
// where the target says. Anything else, the legacy project included, is refused.
import { z } from 'zod';

import { ConfigurationError } from './errors.ts';

/** The dev project's ref. The only place it is written (scripts and the checks import it). */
export const DEV_PROJECT_REF = 'smqovgawfjmxernqlxjd';

/** The local stack's API port (`[api] port` in supabase/config.toml; a test keeps the two equal). */
export const LOCAL_API_PORT = 56321;

export const PIPELINE_TARGETS = ['local', 'dev'] as const;
export type PipelineTarget = (typeof PIPELINE_TARGETS)[number];

/** The variables each target reads. A local run never reads the dev key, nor the reverse. */
export const TARGET_VARS = {
  local: {
    url: 'SUPABASE_LOCAL_URL',
    anonKey: 'SUPABASE_LOCAL_ANON_KEY',
    serviceRoleKey: 'SUPABASE_LOCAL_SERVICE_ROLE_KEY',
  },
  dev: {
    url: 'EXPO_PUBLIC_SUPABASE_URL',
    anonKey: 'EXPO_PUBLIC_SUPABASE_ANON_KEY',
    serviceRoleKey: 'SUPABASE_DEV_SERVICE_ROLE_KEY',
  },
} as const satisfies Record<
  PipelineTarget,
  { url: string; anonKey: string; serviceRoleKey: string }
>;

/** The URLs a target accepts: the local stack on its port, or the dev project. */
export function urlMatchesTarget(target: PipelineTarget, url: string): boolean {
  const u = tryUrl(url);
  if (!u || u.pathname !== '/' || u.search !== '' || u.hash !== '') return false;
  if (target === 'local') {
    return (
      u.protocol === 'http:' &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost') &&
      u.port === String(LOCAL_API_PORT)
    );
  }
  return (
    u.protocol === 'https:' && u.hostname === `${DEV_PROJECT_REF}.supabase.co` && u.port === ''
  );
}

const TARGET_URL_ERROR: Record<PipelineTarget, string> = {
  local: `must be the local stack (http://127.0.0.1:${LOCAL_API_PORT}) when PIPELINE_TARGET=local`,
  dev: `must be the dev project (https://${DEV_PROJECT_REF}.supabase.co) when PIPELINE_TARGET=dev`,
};

/** Empty env values (common after copying .env.example) behave like unset. */
export const emptyToUndefined = (v: unknown) =>
  typeof v === 'string' && v.trim() === '' ? undefined : v;

const required = (name: string) => `${name} is not set. Add it to the repo-root .env.`;

const tryUrl = (v: string): URL | undefined => (URL.canParse(v) ? new URL(v) : undefined);

const TargetSchema = z.object({
  PIPELINE_TARGET: z.preprocess(
    emptyToUndefined,
    z.enum(PIPELINE_TARGETS, {
      error: (i) =>
        i.input === undefined
          ? `${required('PIPELINE_TARGET')} It is \`local\` or \`dev\`; there is no default.`
          : 'must be `local` or `dev`',
    }),
  ),
});

const urlSchema = (target: PipelineTarget) => {
  const name = TARGET_VARS[target].url;
  return z.preprocess(
    emptyToUndefined,
    z
      .string({ error: required(name) })
      .refine((v) => URL.canParse(v), { error: 'not a valid URL', abort: true })
      .refine((v) => urlMatchesTarget(target, v), { error: TARGET_URL_ERROR[target] }),
  );
};

const keySchema = (name: string) =>
  z.preprocess(
    emptyToUndefined,
    z
      .string({ error: required(name) })
      .trim()
      .min(20, 'looks too short to be a key'),
  );

const OptionalSchema = z.object({
  // Optional: only sources whose terms ask for a contact email need it (D-015). The driver refuses
  // those sources when it's unset.
  PIPELINE_CONTACT_EMAIL: z.preprocess(
    emptyToUndefined,
    z.email({ error: 'not a valid email address' }).optional(),
  ),
  // Optional: the OpenRouter monthly spend cap in dollars; `budget check` skips that line while unset.
  OPENROUTER_MONTHLY_CAP_USD: z.preprocess(
    emptyToUndefined,
    z.coerce.number({ error: 'not a number' }).positive('must be above 0').optional(),
  ),
  // Optional: raises the ownership stop rule's limit for one run a person has checked (D-157).
  PIPELINE_MAX_ENDED_EDGES: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number({ error: 'not a number' })
      .int('must be a whole number')
      .min(0, 'must be 0 or more')
      .optional(),
  ),
});

export interface PipelineEnv {
  /** Where every read and write goes. */
  target: PipelineTarget;
  supabaseUrl: string;
  serviceRoleKey: string;
  /** The target's anon key, for checks that act as a client; null when unset (the CLI needs none). */
  anonKey: string | null;
  /** Sent in the User-Agent for sources with `contact: 'email'`. Never logged or stored. */
  contactEmail: string | null;
}

/**
 * Parses and validates `source`: first PIPELINE_TARGET, then that target's variables. Throws a
 * ConfigurationError that lists every problem by variable name; values are never included, so the
 * message is safe to log.
 */
export function parseEnv(source: Record<string, string | undefined>): PipelineEnv {
  const target = parseTarget(source);
  const vars = TARGET_VARS[target];
  const schema = OptionalSchema.extend({
    [vars.url]: urlSchema(target),
    [vars.serviceRoleKey]: keySchema(vars.serviceRoleKey),
    [vars.anonKey]: keySchema(vars.anonKey).optional(),
  });
  const parsed = schema.safeParse(source);
  if (!parsed.success) throw envError(parsed.error);
  const data = parsed.data as Record<string, unknown> & z.infer<typeof OptionalSchema>;
  return {
    target,
    supabaseUrl: data[vars.url] as string,
    serviceRoleKey: data[vars.serviceRoleKey] as string,
    anonKey: (data[vars.anonKey] as string | undefined) ?? null,
    contactEmail: data.PIPELINE_CONTACT_EMAIL ?? null,
  };
}

/** Just PIPELINE_TARGET. Unset or anything but `local` and `dev` throws, naming the variable. */
export function parseTarget(source: Record<string, string | undefined>): PipelineTarget {
  const parsed = TargetSchema.safeParse(source);
  if (!parsed.success) throw envError(parsed.error);
  return parsed.data.PIPELINE_TARGET;
}

/**
 * Throws unless the environment targets `target`: for checks that write (only `local`). `what`
 * names the caller in the message.
 */
export function requireTarget(
  env: Pick<PipelineEnv, 'target'>,
  target: PipelineTarget,
  what: string,
): void {
  if (env.target !== target) {
    throw new ConfigurationError(
      `${what} runs only with PIPELINE_TARGET=${target}; this environment has PIPELINE_TARGET=${env.target}. Refusing to run.`,
    );
  }
}

/**
 * Just `PIPELINE_CONTACT_EMAIL`, validated, or null when unset, for callers that don't need the
 * database variables. A value that isn't an email throws a ConfigurationError naming the variable,
 * never the value.
 */
export function parseContactEmail(source: Record<string, string | undefined>): string | null {
  const parsed = OptionalSchema.pick({ PIPELINE_CONTACT_EMAIL: true }).safeParse(source);
  if (!parsed.success) throw envError(parsed.error);
  return parsed.data.PIPELINE_CONTACT_EMAIL ?? null;
}

/**
 * Just `PIPELINE_MAX_ENDED_EDGES`, or null when unset (the default limit applies). A bad value
 * throws a ConfigurationError naming the variable.
 */
export function parseMaxEndedEdges(source: Record<string, string | undefined>): number | null {
  const parsed = OptionalSchema.pick({ PIPELINE_MAX_ENDED_EDGES: true }).safeParse(source);
  if (!parsed.success) throw envError(parsed.error);
  return parsed.data.PIPELINE_MAX_ENDED_EDGES ?? null;
}

/** Just `OPENROUTER_MONTHLY_CAP_USD` in dollars, or null while no cap is set. */
export function parseMonthlyCapUsd(source: Record<string, string | undefined>): number | null {
  const parsed = OptionalSchema.pick({ OPENROUTER_MONTHLY_CAP_USD: true }).safeParse(source);
  if (!parsed.success) throw envError(parsed.error);
  return parsed.data.OPENROUTER_MONTHLY_CAP_USD ?? null;
}

function envError(error: z.ZodError): ConfigurationError {
  const issues = error.issues
    .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('\n');
  return new ConfigurationError(`Invalid pipeline environment. Fix your .env:\n${issues}`);
}

let cached: PipelineEnv | undefined;

/** The process environment, parsed once. */
export function loadEnv(): PipelineEnv {
  cached ??= parseEnv(process.env);
  return cached;
}
