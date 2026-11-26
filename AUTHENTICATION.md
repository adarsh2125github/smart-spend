# Authentication architecture

## Components

- **Login UI (`index.html`)** — accepts an admin email and password through `#loginForm`, offers a Firebase password-reset flow, and imports `app.js` as an ES module.
- **Firebase web SDK (`app.js`)** — initializes Firebase from `firebase-config.js`, creates the Firebase Auth and Firestore clients, and uses Firebase SDK modules loaded from Firebase's CDN.
- **Firebase Authentication** — `signInWithEmailAndPassword`, `onAuthStateChanged`, `sendPasswordResetEmail`, and `signOut` provide the email/password session lifecycle.
- **Admin allow-list (`admins/{uid}`)** — after Firebase Auth reports a signed-in user, the app reads `admins/{user.uid}`. It admits the user only when that document exists and its `active` field is exactly `true`.
- **Firestore control plane** — authorized UI code reads and changes `users`, `app_config/global`, `app_config/pricing`, `admins`, and `admin_audit_logs`.
- **Optional FastAPI service** — the panel can call a separately hosted FastAPI backend for health, stats, logs, and categorization tests.

## Request and authorization flow

1. The administrator submits email and password to the login form.
2. `app.js` calls Firebase `signInWithEmailAndPassword(auth, email, password)`. Password verification is performed by Firebase Authentication; the static app does not store the password.
3. `onAuthStateChanged` receives the Firebase user and reads `admins/{uid}` from Firestore.
4. A missing document or `active !== true` causes an immediate Firebase `signOut`; the admin shell is not entered.
5. A verified admin enters the shell and `loadAllLiveData()` reads the control-plane collections. Subsequent UI actions write configuration, user-plan/suspension changes, admin records, and audit records through the Firestore SDK.
6. Firebase's browser SDK manages its own signed-in session and refreshes Firebase service credentials. This app does not call `getIdToken`, configure persistence explicitly, or place a Firebase token in local or session storage. Its only application `localStorage` value is the display-theme preference.

## Credentials and tokens

### Firebase web configuration

`firebase-config.js` contains a Firebase **web client configuration** object: API key, auth domain, project ID, storage bucket, messaging sender ID, and web app ID. These values identify the public web app; they are not Firebase Admin SDK credentials and cannot bypass Firebase Authentication or Firestore Security Rules. The file is intentionally retained as client configuration and is labelled accordingly. Protect the project with reviewed Security Rules, Firebase Authentication authorized-domain settings, App Check where appropriate, and API restrictions.

### Firebase session

The login password is read from the form and passed directly to Firebase Authentication. The source neither logs nor persists the password. Sign-out calls Firebase `signOut(auth)`. Password resets are delegated to Firebase with `sendPasswordResetEmail`.

### FastAPI keys and tokens

The source contains no embedded FastAPI admin key. The `X-Admin-Key` value is manually typed into `#backendAdminKeyInput`, read only when a backend diagnostic action runs, and is sent in the request header to `/admin/stats` or `/admin/audit-logs`. It is not written to storage or source code.

For the categorization test, the browser posts `{ user_id }` to `/auth/token`, receives an `access_token`, and immediately sends it as `Authorization: Bearer ...` to `/transactions/categorize`. That token is not stored, but the request currently does **not** present a Firebase ID token to the FastAPI service.

## Required security controls

Firestore Security Rules are the actual authorization boundary. They must independently ensure that only active administrators can read or write shared control-plane documents, and that administrator access does not accidentally expose users' private financial ledgers. The supplied seven-file panel does not include its referenced Firestore or Storage rules, so production deployment must not rely on the front-end allow-list alone.

The FastAPI integration needs hardening before production use:

- Do not rely on a browser-held `X-Admin-Key` for privileged operations. A static site cannot keep that secret confidential. Prefer a server-side proxy or Firebase ID-token verification plus server-side role checks.
- Do not allow `/auth/token` to mint a token for an arbitrary `user_id`. Bind backend tokens to a verified Firebase identity and enforce authorization server-side.
- Restrict CORS to the deployed admin origin, use HTTPS, apply rate limits, and avoid returning sensitive operational logs to browser clients.
- Treat Firestore client audit records as mutable unless rules or a trusted server make them append-only. “Immutable” is not guaranteed by client code alone.

## Repository safeguards

- The repository excludes `.env` files, Firebase Admin service-account JSON, private keys, and local Firebase output.
- Never commit `ADMIN_API_KEY`, `X-Admin-Key` values, Firebase Admin SDK credentials, user passwords, exported ID tokens, or production session cookies.
- Add every production domain to Firebase Authentication's authorized-domain list before deployment.
- Test Firestore rules with non-admin, inactive-admin, active-admin, and normal-user cases before production.
