// Edge function `off-lookup` (P4B.6, D-121): the app calls it when a scanned code isn't in the
// catalog. It asks Open Food Facts' product API once (server-side, with the pipeline's
// User-Agent), stores a hit through the OFF mapping and answers with the product id.
//
//   POST { "code": "0036000291452" }  →  { "status": "found", "productId": "…" } | { "status": "not_found" | "busy" | "invalid" | "error", … }
//
// Each caller has a budget (P5B.10, D-148): a signed-in user by account (the bearer token is checked
// with Auth), anyone else by client address. Both are kept only as an HMAC keyed by the service key.
//
// Deployed with `npm run fn:deploy` (supabase/README.md). The logic is pipeline/src/sources/off/api.ts.
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@sarvis/core';

import { PIPELINE_VERSION, userAgent } from '../../../pipeline/src/index.ts';
import { lookupOffProduct } from '../../../pipeline/src/sources/off/api.ts';
import {
  addressBucket,
  callerKey,
  clientAddress,
  jwtSubject,
} from '../../../pipeline/src/sources/off/caller.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

const url = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const contact = Deno.env.get('PIPELINE_CONTACT_EMAIL');

const db =
  url && serviceKey
    ? createClient<Database>(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

/** The budget key: the account behind a valid user token, else the client address. */
async function callerOf(req: Request, secret: string): Promise<string> {
  const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.trim();
  // The public key carries no `sub`; only a token that does is worth asking Auth about.
  if (db && token && jwtSubject(token)) {
    const { data } = await db.auth.getUser(token);
    if (data.user && !data.user.is_anonymous) return callerKey('user', data.user.id, secret);
  }
  const address = clientAddress(req.headers);
  return callerKey('ip', address ? addressBucket(address) : 'unknown', secret);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ status: 'error', message: 'POST only.' }, 405);
  if (!db || !contact || !serviceKey) {
    console.error(
      'off-lookup: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or PIPELINE_CONTACT_EMAIL is not set',
    );
    return json({ status: 'error', message: 'The lookup is not configured.' }, 500);
  }
  let code: unknown;
  try {
    code = ((await req.json()) as { code?: unknown }).code;
  } catch {
    code = null;
  }
  if (typeof code !== 'string' || code.length > 32) return json({ status: 'invalid' }, 400);
  try {
    const outcome = await lookupOffProduct(code, {
      db,
      fetch,
      userAgent: userAgent(PIPELINE_VERSION, contact, false),
      caller: () => callerOf(req, serviceKey),
    });
    if (outcome.status === 'error') console.error('off-lookup', code, outcome.message);
    return json(outcome);
  } catch (e) {
    console.error('off-lookup failed', code, e instanceof Error ? e.message : e);
    return json({ status: 'error', message: 'The lookup failed.' }, 500);
  }
});
