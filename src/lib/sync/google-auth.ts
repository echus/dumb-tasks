import { GOOGLE_CLIENT_ID } from '../config';

// Google sign-in for Drive sync. Google's popup signs the user in and hands back a one-time
// code; the Worker (worker/index.ts) swaps it for a refresh token, kept in a cookie this page
// can't read. From then on the Worker hands out fresh hour-long access tokens on request, with
// no popup, until the user disconnects or removes the app's access in their Google account.
// `connection` names the cookie: each Drive connection has one, so every account on the device
// can stay signed in. A connection from before several accounts has none, and the cookie's old
// name.

// Only the app's own hidden folder in Drive, never the rest of the user's files.
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

export interface AccessToken {
  value: string;
  expiresAt: number; // ms since epoch
  remembered?: boolean; // the Worker kept a refresh token, so this device stays signed in
}

interface CodeResponse {
  code: string;
  scope: string;
  error?: string;
  error_description?: string;
}

interface Gis {
  accounts: {
    oauth2: {
      initCodeClient(config: {
        client_id: string;
        scope: string;
        ux_mode: 'popup';
        login_hint?: string;
        select_account?: boolean;
        callback: (r: CodeResponse) => void;
        error_callback: (e: { type: string }) => void;
      }): { requestCode(): void };
    };
  };
}

declare global {
  interface Window {
    google?: Gis;
  }
}

let loading: Promise<Gis> | null = null;

/**
 * Loads Google's script. Called ahead of time (e.g. when the sync menu opens) so the popup
 * can open straight from the click; browsers block popups that open too long after one.
 */
export function loadGoogle(): Promise<Gis> {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve(window.google!);
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('Cannot connect to Google.'));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Signs in with Google's popup, so call it from a click. With `loginHint` (an account that
 * already said yes) the popup closes on its own. Without, it asks which account: a browser
 * signed in to one account would else go straight to it.
 */
export async function signIn(connection: string | undefined, loginHint?: string): Promise<AccessToken> {
  const google = await loadGoogle();
  const code = await new Promise<string>((resolve, reject) => {
    const client = google.accounts.oauth2.initCodeClient({
      client_id: GOOGLE_CLIENT_ID!,
      scope: SCOPE,
      ux_mode: 'popup',
      login_hint: loginHint,
      select_account: !loginHint,
      callback: (r) => {
        if (r.error) reject(new Error(r.error_description ?? r.error));
        // The consent screen lets people untick Drive access.
        else if (!r.scope.split(' ').includes(SCOPE)) {
          reject(new Error('Dumb Tasks needs access to Google Drive to sync.'));
        } else resolve(r.code);
      },
      error_callback: (e) =>
        reject(
          new Error(
            e.type === 'popup_closed' ? 'You cancelled the sign-in.' : 'Cannot open the Google sign-in.',
          ),
        ),
    });
    client.requestCode();
  });
  const token = await callWorker('/auth/exchange', { code, connection });
  if (!token) throw new Error('Google did not accept the sign-in.');
  if (!token.remembered) console.warn('No refresh token from Google: this sign-in lasts an hour.');
  return token;
}

/** A fresh access token, no popup needed. Null when the user has to sign in again. */
export function refreshToken(connection: string | undefined): Promise<AccessToken | null> {
  return callWorker('/auth/token', { connection });
}

/** Forgets the connection's sign-in on this device. Other devices stay signed in. */
export async function signOut(connection: string | undefined): Promise<void> {
  await post('/auth/signout', { connection });
}

function post(path: string, body: object): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function callWorker(path: string, body: object): Promise<AccessToken | null> {
  const unreachable = new Error('Cannot connect to Google. The app will try again.');
  const res = await post(path, body).catch(() => {
    throw unreachable;
  });
  if (res.status === 400 || res.status === 401) return null;
  if (res.status === 501) throw new Error('Sync is not fully set up on the server.');
  if (!res.ok) throw unreachable;
  const { value, expiresIn, remembered } = await res.json();
  return { value, expiresAt: Date.now() + expiresIn * 1000, remembered };
}
