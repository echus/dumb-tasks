// The app's only server code: keeps people signed in to Google Drive. Google gives a browser
// only hour-long tokens; a refresh token, which lasts until it's revoked, needs the client
// secret, which can't live in the page. So the page sends the one-time code from Google's
// sign-in popup here, the refresh token goes into a cookie the page can't read, and the page
// asks here for a new access token whenever its last one runs out. No tasks pass through.
// Each Drive connection has a cookie of its own, so a browser can stay signed in to several
// accounts.
// Everything outside /auth/ is the static app, served straight from the assets.

interface Env {
  ASSETS: Fetcher;
  GOOGLE_CLIENT_SECRET: string;
}

interface GoogleTokens {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
}

interface GoogleError {
  error: string;
  error_description?: string;
}

const CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const COOKIE = '__Host-drive_session';
const PLAIN_COOKIE = 'drive_session'; // over http (see cookie)
const COOKIE_DAYS = 400; // the longest browsers keep a cookie; Google drops unused tokens sooner
// A connection's id, made by the page (see DriveSettings), which ends its cookie's name
const CONNECTION = /^[0-9a-z]{26}$/;

interface Call {
  code?: string;
  connection?: string; // none: a connection from before several accounts, whose cookie has the bare name
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/auth/')) return env.ASSETS.fetch(request);
    // Only the app's own pages may call these. Hosts, not origins: through a tunnel to a local
    // preview the page is https but the Worker sees http.
    const origin = request.headers.get('Origin');
    if (request.method !== 'POST' || !origin || new URL(origin).host !== url.host) {
      return new Response('Forbidden', { status: 403 });
    }
    const res = await auth(request, env, url);
    // Tokens: never to be kept by the browser or anything on the way
    res.headers.set('Cache-Control', 'no-store');
    res.headers.set('Pragma', 'no-cache');
    return res;
  },
} satisfies ExportedHandler<Env>;

async function auth(request: Request, env: Env, url: URL): Promise<Response> {
  if (!CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return new Response('Sync is not set up', { status: 501 });
  // No body at all from a page still on a version from before several accounts
  const { code, connection }: Call = (await request.json<Call | null>().catch(() => null)) ?? {};
  if (connection !== undefined && !(typeof connection === 'string' && CONNECTION.test(connection))) {
    return new Response('Bad connection', { status: 400 });
  }
  const jar = cookieJar(request, url, connection);
  switch (url.pathname) {
    case '/auth/exchange':
      return exchange(code, env, jar);
    case '/auth/token':
      return refresh(env, jar);
    case '/auth/signout':
      return new Response(null, { status: 204, headers: jar.set('', 0) });
  }
  return new Response('Not found', { status: 404 });
}

/** After the sign-in popup: swaps its code for tokens and remembers the refresh token. */
async function exchange(code: string | undefined, env: Env, jar: CookieJar): Promise<Response> {
  if (!code || typeof code !== 'string') return new Response('Missing code', { status: 400 });
  const res = await google(env, { grant_type: 'authorization_code', code, redirect_uri: 'postmessage' });
  if (!res.ok) {
    await logError('exchange', res);
    return new Response("Google didn't accept the sign-in.", { status: res.status === 400 ? 400 : 502 });
  }
  const tokens = await res.json<GoogleTokens>();
  // Google may send a refresh token only the first time an account says yes. Without one the
  // access token still works for its hour, and any cookie from before stays as it is.
  const headers = tokens.refresh_token ? jar.set(tokens.refresh_token, COOKIE_DAYS) : undefined;
  return accessToken(tokens, headers);
}

/** A fresh access token from the remembered refresh token. 401: sign in again. */
async function refresh(env: Env, jar: CookieJar): Promise<Response> {
  const refreshToken = jar.session();
  if (!refreshToken) return new Response('Signed out', { status: 401 });
  const res = await google(env, { grant_type: 'refresh_token', refresh_token: refreshToken });
  if (!res.ok) {
    // invalid_grant: revoked, or expired (after a week while the app is in Google's testing
    // mode). Anything else, like a wrong client secret, isn't the user's to fix by signing in.
    if ((await logError('refresh', res))?.error === 'invalid_grant') {
      return new Response('Signed out', { status: 401, headers: jar.set('', 0) });
    }
    return new Response("Couldn't reach Google.", { status: 502 });
  }
  // Set again to restart the cookie's clock, so it lasts as long as the app is used.
  return accessToken(await res.json<GoogleTokens>(), jar.set(refreshToken, COOKIE_DAYS));
}

function google(env: Env, params: Record<string, string>): Promise<Response> {
  return fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }),
  });
}

/** Shows in the Worker's logs (`wrangler tail`), e.g. a wrong secret or redirect URI. */
async function logError(step: string, res: Response): Promise<GoogleError | undefined> {
  const body = await res.json<GoogleError>().catch(() => undefined);
  console.error(`Google ${step} failed: ${res.status}`, body?.error, body?.error_description);
  return body;
}

function accessToken(tokens: GoogleTokens, headers?: Headers): Response {
  const remembered = Boolean(headers);
  return Response.json({ value: tokens.access_token, expiresIn: tokens.expires_in, remembered }, { headers });
}

type CookieJar = ReturnType<typeof cookieJar>;

/**
 * One connection's sign-in cookie in this request. It holds the refresh token as is: it's
 * useless without the client secret, which only this Worker has, and HttpOnly keeps it out
 * of reach of the page's scripts. Over https it's a __Host- cookie: a page on another
 * subdomain can't set one by that name, so it can't put a sign-in of its own in place of this
 * one. That needs Secure and Path=/, and Safari won't keep a Secure cookie from
 * http://localhost, so there it's a plain one.
 */
function cookieJar(request: Request, url: URL, connection?: string) {
  const secure = url.protocol === 'https:';
  const suffix = connection ? `_${connection}` : '';
  const name = (secure ? COOKIE : PLAIN_COOKIE) + suffix;
  const rest = (days: number) => `Max-Age=${days * 86400}; HttpOnly; SameSite=Strict`;
  return {
    /** The refresh token. */
    session: () => readCookie(request, name),
    /**
     * Sets the cookie (to clear it: no value, 0 days). Over https, also clears a plain one
     * from before __Host-, which no longer counts: that device signs in again, and this drops
     * the old token.
     */
    set(value: string, days: number): Headers {
      const headers = new Headers({
        'Set-Cookie': secure
          ? `${name}=${value}; Path=/; ${rest(days)}; Secure`
          : `${name}=${value}; Path=/auth/; ${rest(days)}`,
      });
      if (secure && readCookie(request, PLAIN_COOKIE) !== undefined) {
        headers.append('Set-Cookie', `${PLAIN_COOKIE}=; Path=/auth/; ${rest(0)}; Secure`);
      }
      return headers;
    },
  };
}

function readCookie(request: Request, cookie: string): string | undefined {
  for (const part of request.headers.get('Cookie')?.split(';') ?? []) {
    const [name, ...value] = part.trim().split('=');
    if (name === cookie) return value.join('=') || undefined;
  }
}
