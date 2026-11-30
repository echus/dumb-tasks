// Google's sign-in popup and the Worker behind it (src/lib/sync/google-auth.ts), faked: who
// is signed in to Google in this browser, whether the Worker still holds a sign-in to hand
// out new tokens with, and whether the build has Drive at all. A test file puts it in place
// of google-auth.ts and config.ts with
//
//   vi.mock('$lib/sync/google-auth', () => google.module);
//   vi.mock('$lib/config', () => google.config);
//   const google = fakeGoogle();
//
// which works as long as nothing the file imports up front loads either.

export function fakeGoogle() {
  const fresh = () => ({
    clientId: undefined as string | undefined, // undefined: a build without Drive
    account: 'me@example.com',
    quietSignIn: true, // a sign-in with the account named closes on its own
    workerSignedIn: false, // false: the Worker has lost every sign-in
    // The connections the Worker holds a sign-in for, and the account of each. The connection
    // from before several accounts has no id
    sessions: new Map<string | undefined, string>(),
    tokens: new Map<string, { email: string; expiresAt: number }>(), // the ones Drive takes
    issued: 0,
    signIns: [] as (string | undefined)[], // the account named, if any, for each
    refreshes: 0,
    signOuts: 0,
  });
  const google = fresh();

  const token = (email = google.account) => {
    const value = `token${++google.issued}`;
    const expiresAt = Date.now() + 3_600_000;
    google.tokens.set(value, { email, expiresAt });
    return { value, expiresAt, remembered: true };
  };

  const config = {
    get GOOGLE_CLIENT_ID() {
      return google.clientId;
    },
    get DRIVE_AVAILABLE() {
      return Boolean(google.clientId);
    },
  };

  const module = {
    loadGoogle: async () => ({}),
    signIn: async (connection: string | undefined, loginHint?: string) => {
      google.signIns.push(loginHint);
      if (loginHint && !google.quietSignIn) throw new Error('Cannot open the Google sign-in.');
      google.workerSignedIn = true;
      google.sessions.set(connection, google.account);
      return token();
    },
    refreshToken: async (connection: string | undefined) => {
      google.refreshes++;
      const email = google.sessions.get(connection);
      return google.workerSignedIn && email ? token(email) : null;
    },
    signOut: async (connection: string | undefined) => {
      google.signOuts++;
      google.sessions.delete(connection);
    },
  };

  /** Another account's sign-in takes the place of every one the Worker holds. */
  const takeOver = (email: string) => google.sessions.forEach((_, connection) => google.sessions.set(connection, email));

  return Object.assign(google, { module, config, takeOver, reset: () => Object.assign(google, fresh()) });
}
