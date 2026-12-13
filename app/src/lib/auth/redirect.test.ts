import { describe, expect, it } from 'vitest';

import { parseAuthRedirect } from './redirect';

const CODE = '34e770dd-9ff9-416c-87fa-43b31d7ef225';
const FLOW = '0123456789abcdef0123456789abcdef';

describe('parseAuthRedirect', () => {
  it('reads a PKCE link on web, in Expo Go and with the app scheme', () => {
    expect(parseAuthRedirect(`http://localhost:8081/?sb_flow_id=${FLOW}&code=${CODE}`)).toEqual({
      kind: 'code',
      code: CODE,
      flowId: FLOW,
    });
    expect(parseAuthRedirect(`exp://127.0.0.1:8081/--/?code=${CODE}`)).toEqual({
      kind: 'code',
      code: CODE,
      flowId: null,
    });
    expect(parseAuthRedirect(`sarvis://?code=${CODE}&sb_flow_id=${FLOW}`)).toMatchObject({
      kind: 'code',
      code: CODE,
    });
  });

  it('reports an expired or used link, from the query (PKCE) or the fragment', () => {
    expect(
      parseAuthRedirect(
        'http://localhost:8081/?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
      ),
    ).toEqual({ kind: 'error', errorDescription: 'Email link is invalid or has expired' });
    expect(
      parseAuthRedirect('http://localhost:8081/#error=access_denied&error_code=otp_expired'),
    ).toEqual({ kind: 'error', errorDescription: 'access_denied' });
  });

  it('ignores a bare `error=` that an app route carries itself', () => {
    expect(parseAuthRedirect('http://localhost:8081/search?error=1')).toBeNull();
    expect(parseAuthRedirect('http://localhost:8081/?error_code=otp_expired')).toEqual({
      kind: 'error',
      errorDescription: 'otp_expired',
    });
  });

  it('flags implicit-flow tokens, which the app refuses', () => {
    expect(
      parseAuthRedirect(
        'http://localhost:8081/#access_token=at&expires_in=3600&refresh_token=rt&token_type=bearer&type=recovery',
      ),
    ).toEqual({ kind: 'tokens' });
    expect(parseAuthRedirect('sarvis://?access_token=a&refresh_token=r')).toEqual({
      kind: 'tokens',
    });
    expect(parseAuthRedirect('http://localhost:8081/#access_token=a')).toEqual({ kind: 'tokens' });
  });

  it('ignores ordinary URLs', () => {
    expect(parseAuthRedirect(null)).toBeNull();
    expect(parseAuthRedirect('http://localhost:8081/product/42?tab=brands')).toBeNull();
    expect(parseAuthRedirect('exp://127.0.0.1:8081/--/settings')).toBeNull();
    // A route's own `code` (a barcode, say) isn't an auth code.
    expect(parseAuthRedirect('http://localhost:8081/scan?code=0068700011016')).toBeNull();
    // A `?` inside the fragment doesn't start a query.
    expect(parseAuthRedirect(`http://localhost:8081/#x?code=${CODE}`)).toBeNull();
  });
});
