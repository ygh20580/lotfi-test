# EcoGuard

A citizen-powered environmental reporting platform built with React, TypeScript,
Tailwind CSS, Express, and SQLite (Node's built-in `node:sqlite`).

## Run locally

Requirements: Node.js 22.13+ (Node 26 tested) and npm.

```sh
npm install
npm run dev
```

Open the Vite URL printed in the terminal. Vite proxies `/api` requests to the
Express service on port 3001. The local server creates `ecoguard.sqlite` and
seeds a small Paris dataset for exploration.

Local coordinator demo:

- Email: `admin@ecoguard.local`
- Password: `EcoGuard2026!`

New accounts are citizens. A citizen can submit reports (20 points each), see
their own report history, and follow status updates. Coordinators can review all
reports, add status notes, and see analytics. The public map and leaderboard are
available without signing in.

## Production notes

Set a strong `SESSION_SECRET` and configure the first administrator with
`BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, and optionally
`BOOTSTRAP_ADMIN_NAME`. The bootstrap administrator is added only if the
configured address is not already present. Production mode does not seed demo
credentials or sample reports. Keep secrets in the runtime environment, never
in source control.

Build assets with `npm run build`; run the API and serve the generated client
with `npm start`. Set `DATABASE_PATH` to a persistent writable path if needed.
Do not expose the local demo credentials on a public deployment.

## Checks

```sh
npm test
npm run build
npm audit
```
# lotfi-test
# lotfi-test
# lotfi-test
