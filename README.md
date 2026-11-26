# SmartSpend Web Admin Control Panel

Responsive, zero-build web admin dashboard pre-configured for Firebase project `smart-spend-496ab`. Access it from any phone, tablet, or laptop browser using an authorized Firebase Admin email and password.

See [AUTHENTICATION.md](./AUTHENTICATION.md) for the implementation-level authentication flow, credential handling, and production hardening requirements.

## Deploy Live to `https://smart-spend-496ab.web.app` ($0/month Firebase Hosting)
From the root `SmartSpend/` directory:
```bash
npx firebase-tools login
npx firebase-tools deploy
```
This deploys the files present in this repository. The provided panel source does **not** include the `firebase/firestore.rules` or `firebase/storage.rules` files mentioned in earlier documentation, so add and review those rule files before using Firebase Hosting for production.

## Authorize Your First Super Admin Account
1. In **Firebase Console → Authentication → Users**, create (or sign up with) your personal admin email & password and copy your **User UID**.
2. In **Firebase Console → Firestore Database**, create collection `admins`, add a document whose **Document ID = your User UID**, and add fields:
   - `active` (boolean) = `true`
   - `email` (string) = `"your-admin-email@example.com"`
   - `role` (string) = `"SUPER_ADMIN"`
3. Open `https://smart-spend-496ab.web.app` (or test locally with `cd admin-panel && python -m http.server 8080`) and log in with your email and password!

## Configuration and secrets

`firebase-config.js` contains Firebase web client configuration, which is public application configuration rather than a Firebase Admin credential. It may be committed, but protect the project with Firebase Security Rules, authorized domains, App Check where applicable, and API restrictions.

Do not commit Firebase Admin SDK service-account files, backend `.env` files, `ADMIN_API_KEY` / `X-Admin-Key` values, user passwords, or token exports. The included `.gitignore` blocks common local-secret files, and `firebase.config.template.js` is a non-production example.

## Production checklist

1. Add and test Firestore and Storage Security Rules; the front-end allow-list is not an authorization boundary by itself.
2. Add the deployed domain to Firebase Authentication → Settings → Authorized domains.
3. Replace browser-held FastAPI admin-key access with server-side Firebase ID-token verification and role checks before exposing backend administrative endpoints.
4. Configure the FastAPI service with HTTPS, strict CORS, rate limits, and server-side audit controls.
