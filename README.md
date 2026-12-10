# hms-web

Staff web app of the HMS (Hospital Management Software): React 19, Vite, TypeScript, Tailwind CSS + shadcn/ui,
TanStack Query, React Router 7, react-i18next (English + हिन्दी). It talks to [hms-api](../hms-api) only over HTTP.
Rules for AI agents: [CLAUDE.md](CLAUDE.md).

## What you need

- Node.js 22.12 or newer (`.nvmrc` says 22) and pnpm (`corepack enable` or `npm i -g pnpm`) — see the hms-api README
  for Windows / macOS / Linux install steps.
- hms-api next to this folder (`../hms-api`) and running for anything that needs data.

## Set up

```sh
git clone https://github.com/farhan13000/hms_web.git hms-web
cd hms-web
pnpm install
pnpm exec playwright install chromium   # once, for pnpm e2e (~150 MB)
```

The app calls `/api/v1/...` on its own origin and Vite forwards `/api` to `http://localhost:4000` (see
`vite.config.ts`), so the API's refresh cookie is first-party in dev. The hospital name on the login page and in the
top bar comes from Admin > Hospital profile (`GET /api/v1/hospital/public`).

The typed API client (`src/api/generated/`) is not committed. With hms-api running, generate it once after cloning
and again whenever the API changes; typecheck, tests and build need it:

```sh
pnpm api:gen
```

`pnpm dev` at the workspace root does the first generation for you: when `src/api/generated/` is missing it waits
for the API, runs `api:gen`, then starts the web app.

## Run

```sh
pnpm dev          # http://localhost:5173 (start hms-api too, or use `pnpm dev` in the workspace root for both)
```

Sign in with the dev admin (`ADMIN_USERNAME` / `ADMIN_PASSWORD` in hms-api's `.env`, created by
`pnpm -C ../hms-api db:seed`). New users get a temporary password and must change it at first sign-in.
After 15 minutes without activity the screen locks and asks for the password again.

To see the silent token refresh, start hms-api with `ACCESS_TOKEN_TTL_SECONDS=60` (dev only): API calls keep working
after the minute is up.

## Scripts

| Script           | What it does                                                                    |
| ---------------- | ------------------------------------------------------------------------------- |
| `pnpm dev`       | Vite dev server on 5173 with the `/api` proxy                                   |
| `pnpm build`     | type-check, then production build to `dist/`                                    |
| `pnpm preview`   | serve the build on 4173                                                         |
| `pnpm lint`      | ESLint, no warnings allowed                                                     |
| `pnpm typecheck` | TypeScript, strict                                                              |
| `pnpm test`      | Vitest + React Testing Library (jsdom)                                          |
| `pnpm e2e`       | Playwright against the production build (see below)                             |
| `pnpm api:gen`   | orval: typed TanStack Query hooks from the API's openapi.json (hms-api running) |
| `pnpm format`    | Prettier                                                                        |

## End-to-end tests (Playwright)

`pnpm e2e` builds, starts `vite preview` on 4173 (it forwards `/api` to hms-api like the dev server) and runs `e2e/`.

- `smoke.spec.ts` needs nothing else.
- `auth.spec.ts` needs hms-api running and the dev admin in `E2E_ADMIN_USERNAME` / `E2E_ADMIN_PASSWORD`; it keeps a
  user `e2e.reception` (RECEPTIONIST) on the **dev** branch and resets its password on every run. Skipped otherwise.
- `masters.spec.ts` (same admin variables) sets up masters on dev and deactivates what it created.
- `patients.spec.ts` (same admin variables) registers one patient on dev per run with a unique "Etoe…" surname;
  patients can never be deleted, so these stay (harmless). Printing is checked without opening a print dialog.
- `token-refresh.spec.ts` also needs `E2E_SHORT_TOKEN=1` and hms-api started with `ACCESS_TOKEN_TTL_SECONDS=60`
  (takes about 75 s).

## Where things go

- `src/app/` router, providers, query client, `layout/` (AppShell, sidebar menu config in `menu.ts`)
- `src/auth/` auth store (token in memory only), guards, `<Can>`, `usePermission`, idle lock · `src/features/<module>/` pages, components, hooks
- `src/components/ui/` shadcn/ui (add more with `pnpm dlx shadcn@latest add <name>`) · `src/components/hms/` HMS components
- `src/api/http.ts` the axios instance (access token, one shared refresh on 401) · `src/api/generated/` orval output
  (never edit by hand, not committed, wiped on every `api:gen`) · `src/lib/format.ts` money (paise) and IST dates
- `src/i18n/en.json`, `hi.json`: every visible text; a test checks both files have the same keys
- Domain colours as Tailwind classes: `access`, `clinical`, `pharmacy`, `billing`, `admin`, `reports`
  (e.g. `bg-access`, `text-billing`); the primary colour is access teal.

## Patient screens (W04)

- `/registration` search (F3 search box, F2 new registration after a search), `/registration/new` (Quick / Full,
  Enter saves, Esc cancels), `/patients/:id` profile (by id: a UHID holds slashes), `/patients/merge` (patient.merge).
- The top-bar search (every page except `/registration`) works with ↑ / ↓ / Enter; a barcode scanner types the UHID.
- Selects in the patient form are plain `<select>` elements (`NativeSelect`): faster with the keyboard at a counter.
- `POST /patients` sends an `Idempotency-Key` made when the form opens (orval `headers: true` gives the hook a
  `headers` argument); the duplicate override resends with the same key.
- Printing: `PrintPatientButton` (react-to-print) with layouts `card` (80 mm), `wristband` (25 mm strip) and `a5`;
  the barcode (JsBarcode, Code 128) holds only the UHID.
