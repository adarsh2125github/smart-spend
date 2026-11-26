# Deploy SmartSpend Admin Panel to Vercel (30 Seconds)

## Option 1: One-Command CLI Deploy (Fastest)
Open a terminal inside this folder and run:
```bash
npx vercel --prod
```
*(Or test instantly without signing in first using `npx vercel deploy --temporary` — Vercel prints a live URL and a claim link.)*

## Option 2: Deploy via GitHub + Vercel Dashboard
1. Push this folder to a GitHub repository.
2. Go to https://vercel.com/new -> Import your GitHub repository -> leave Build Command empty (static site) -> click **Deploy**.

## Required 1-Minute Firebase Authorization Step
Once Vercel gives you your live URL (e.g., `https://smartspend-admin.vercel.app`):
1. Open **Firebase Console -> Authentication -> Settings -> Authorized domains** and click **Add domain** -> paste your `.vercel.app` domain.
2. Under **Firestore Database**, ensure you have published `firebase/firestore.rules` and created `admins/{YOUR_FIREBASE_UID}` with `active: true` (boolean).
