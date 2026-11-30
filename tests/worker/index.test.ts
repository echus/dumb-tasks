import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The Worker run as is, in Node: requests in, responses out. Google's token endpoint is faked.

type Worker = typeof import('../../worker/index').default;

const APP = 'https://dumbtasks.app';

let worker: Worker;
let assets: ReturnType<typeof vi.fn>;
let sentToGoogle: URLSearchParams[];
let googleReplies: Response;

const env = (secret = 'client-secret') => ({
  ASSETS: { fetch: assets } as unknown as Fetcher,
  GOOGLE_CLIENT_SECRET: secret,
});

/** The Worker, as built with this client id (read once, when it loads). */
async function load(clientId = 'client-id') {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', clientId);
  vi.resetModules();
  worker = (await import('../../worker/index')).default;
}

/** Sends the Worker a request, as Cloudflare would (without what it adds about the visitor). */
function send(request: Request, environment = env()): Promise<Response> {
  return worker.fetch(request as Parameters<Worker['fetch']>[0], environment);
}

/** A POST to /auth/, from the app's own page unless said otherwise. */
function auth(path: string, { body, cookie, origin = APP, app = APP }: Partial<Record<string, string>> = {}) {
  const headers: Record<string, string> = {};
  if (origin) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  return new Request(`${app}/auth/${path}`, { method: 'POST', headers, body });
}

const tokens = (refresh?: string) =>
  Response.json({ access_token: 'access', expires_in: 3599, ...(refresh && { refresh_token: refresh }) });

beforeEach(async () => {
  assets = vi.fn(async () => new Response('the app'));
  sentToGoogle = [];
  googleReplies = tokens();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      sentToGoogle.push(new URLSearchParams(String(init.body)));
      return googleReplies;
    }),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {}); // Google's errors, logged
  await load();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the Worker', () => {
  it('serves everything outside /auth/ from the app', async () => {
    const res = await send(new Request(`${APP}/today`));
    expect(await res.text()).toBe('the app');
  });

  it("refuses /auth/ requests that aren't a POST from the app's own page", async () => {
    for (const request of [
      auth('token', { origin: '' }),
      auth('token', { origin: 'https://elsewhere.example' }),
      new Request(`${APP}/auth/token`, { headers: { Origin: APP } }),
    ]) {
      expect((await send(request)).status).toBe(403);
    }
    expect(sentToGoogle).toEqual([]);
  });

  it('says sync is not set up without a client id or secret', async () => {
    expect((await send(auth('token'), env(''))).status).toBe(501);
    await load('');
    expect((await send(auth('token'))).status).toBe(501);
  });

  it('knows no other /auth/ address', async () => {
    expect((await send(auth('elsewhere'))).status).toBe(404);
  });
});

describe('/auth/exchange', () => {
  const exchange = (code?: string) => auth('exchange', { body: JSON.stringify({ code }) });

  it('swaps the sign-in code for a token, and keeps the refresh token in a cookie', async () => {
    googleReplies = tokens('refresh');
    const res = await send(exchange('code'));
    expect(await res.json()).toEqual({ value: 'access', expiresIn: 3599, remembered: true });
    expect(res.headers.get('Set-Cookie')).toBe(
      '__Host-drive_session=refresh; Path=/; Max-Age=34560000; HttpOnly; SameSite=Strict; Secure',
    );
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(Object.fromEntries(sentToGoogle[0])).toEqual({
      client_id: 'client-id',
      client_secret: 'client-secret',
      grant_type: 'authorization_code',
      code: 'code',
      redirect_uri: 'postmessage',
    });
  });

  it('leaves any cookie as it is when Google sends no refresh token', async () => {
    const res = await send(exchange('code'));
    expect(await res.json()).toMatchObject({ value: 'access', remembered: false });
    expect(res.headers.get('Set-Cookie')).toBeNull();
  });

  it('turns down a missing code without asking Google', async () => {
    expect((await send(exchange())).status).toBe(400);
    expect((await send(auth('exchange', { body: 'not json' }))).status).toBe(400);
    expect(sentToGoogle).toEqual([]);
  });

  it('says whether Google turned down the code, or failed', async () => {
    googleReplies = Response.json({ error: 'invalid_grant' }, { status: 400 });
    expect((await send(exchange('code'))).status).toBe(400);
    googleReplies = new Response(null, { status: 500 });
    expect((await send(exchange('code'))).status).toBe(502);
  });
});

describe('/auth/token', () => {
  it('signs out a device with no cookie, without asking Google', async () => {
    const res = await send(auth('token', { cookie: 'other=1' }));
    expect(res.status).toBe(401);
    expect(sentToGoogle).toEqual([]);
  });

  it('gets a new token with the refresh token, and keeps the cookie going', async () => {
    const res = await send(auth('token', { cookie: 'other=1; __Host-drive_session=refresh' }));
    expect(await res.json()).toEqual({ value: 'access', expiresIn: 3599, remembered: true });
    expect(res.headers.get('Set-Cookie')).toContain('__Host-drive_session=refresh; Path=/; Max-Age=34560000');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(Object.fromEntries(sentToGoogle[0])).toMatchObject({
      grant_type: 'refresh_token',
      refresh_token: 'refresh',
    });
  });

  it('signs out, and clears the cookie, once Google says the sign-in was revoked', async () => {
    googleReplies = Response.json({ error: 'invalid_grant' }, { status: 400 });
    const res = await send(auth('token', { cookie: '__Host-drive_session=refresh' }));
    expect(res.status).toBe(401);
    expect(res.headers.get('Set-Cookie')).toContain('__Host-drive_session=; Path=/; Max-Age=0');
  });

  it("keeps the sign-in when Google fails for another reason, which isn't the user's to fix", async () => {
    googleReplies = Response.json({ error: 'invalid_client' }, { status: 401 });
    const res = await send(auth('token', { cookie: '__Host-drive_session=refresh' }));
    expect(res.status).toBe(502);
    expect(res.headers.get('Set-Cookie')).toBeNull();
  });
});

describe('/auth/signout', () => {
  it('clears the cookie', async () => {
    const res = await send(auth('signout', { cookie: '__Host-drive_session=refresh' }));
    expect(res.status).toBe(204);
    expect(res.headers.get('Set-Cookie')).toContain('__Host-drive_session=; Path=/; Max-Age=0');
  });
});

describe('a connection', () => {
  const ID = '01jdy3n8w2k5q7r9t0v4x6z8ab';
  const OTHER = '01jdy3n8w2k5q7r9t0v4x6z8cd';
  const call = (path: string, connection: string, more: Record<string, string> = {}) =>
    auth(path, { ...more, body: JSON.stringify({ connection, code: 'code' }) });

  it('has a cookie of its own', async () => {
    googleReplies = tokens('refresh');
    const res = await send(call('exchange', ID));
    expect(res.headers.get('Set-Cookie')).toBe(
      `__Host-drive_session_${ID}=refresh; Path=/; Max-Age=34560000; HttpOnly; SameSite=Strict; Secure`,
    );
  });

  it('gets its token with its own cookie, among those of other connections', async () => {
    const cookie = `__Host-drive_session=old; __Host-drive_session_${OTHER}=theirs; __Host-drive_session_${ID}=mine`;
    const res = await send(call('token', ID, { cookie }));
    expect(res.status).toBe(200);
    expect(sentToGoogle[0].get('refresh_token')).toBe('mine');
    expect(res.headers.get('Set-Cookie')).toContain(`__Host-drive_session_${ID}=mine;`);
  });

  it('is signed out without a cookie of its own, whatever others there are', async () => {
    const cookie = `__Host-drive_session=old; __Host-drive_session_${OTHER}=theirs`;
    expect((await send(call('token', ID, { cookie }))).status).toBe(401);
    expect(sentToGoogle).toEqual([]);
  });

  it('signs out alone', async () => {
    const res = await send(call('signout', ID));
    expect(res.headers.getSetCookie()).toEqual([
      `__Host-drive_session_${ID}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict; Secure`,
    ]);
  });

  it('is turned down when its id could not be one the app made', async () => {
    for (const id of ['', 'a', `${ID}; Domain=example.com`, ID.toUpperCase()]) {
      expect((await send(call('token', id))).status).toBe(400);
    }
    const notText = auth('token', { body: JSON.stringify({ connection: 1 }) });
    expect((await send(notText)).status).toBe(400);
    expect(sentToGoogle).toEqual([]);
  });

  it('from before lists keeps the cookie with the bare name', async () => {
    const cookie = `__Host-drive_session=old; __Host-drive_session_${ID}=mine`;
    await send(auth('token', { cookie })); // as a page on an older version asks
    googleReplies = tokens();
    await send(auth('token', { cookie, body: '{}' }));
    expect(sentToGoogle.map((sent) => sent.get('refresh_token'))).toEqual(['old', 'old']);
  });
});

describe('the cookie', () => {
  it('is Secure only over https, as Safari drops Secure cookies from http://localhost', async () => {
    googleReplies = tokens('refresh');
    const local = 'http://localhost:5173';
    const res = await send(auth('exchange', { body: '{"code":"c"}', origin: local, app: local }));
    expect(res.headers.get('Set-Cookie')).toBe('drive_session=refresh; Path=/auth/; Max-Age=34560000; HttpOnly; SameSite=Strict');
    googleReplies = tokens();
    const again = await send(auth('token', { cookie: 'drive_session=refresh', origin: local, app: local }));
    expect(again.status).toBe(200);
  });

  it("can't be stood in for by one another subdomain set", async () => {
    // Sent first: a cookie for the whole domain, with a more specific path
    await send(auth('token', { cookie: 'drive_session=planted; __Host-drive_session=refresh' }));
    expect(sentToGoogle[0].get('refresh_token')).toBe('refresh');
  });

  it("doesn't count a plain one from before over https, and clears it on signing in again", async () => {
    const old = await send(auth('token', { cookie: 'drive_session=refresh' }));
    expect(old.status).toBe(401);
    expect(sentToGoogle).toEqual([]);

    googleReplies = tokens('new');
    const res = await send(auth('exchange', { body: '{"code":"c"}', cookie: 'drive_session=refresh' }));
    expect(res.headers.getSetCookie()).toEqual([
      '__Host-drive_session=new; Path=/; Max-Age=34560000; HttpOnly; SameSite=Strict; Secure',
      'drive_session=; Path=/auth/; Max-Age=0; HttpOnly; SameSite=Strict; Secure',
    ]);
  });

  it('is never cached, nor any other /auth/ answer', async () => {
    googleReplies = Response.json({ error: 'invalid_grant' }, { status: 400 });
    for (const request of [auth('token'), auth('signout'), auth('elsewhere')]) {
      const res = await send(request);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(res.headers.get('Pragma')).toBe('no-cache');
    }
  });
});
