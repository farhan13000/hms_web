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

No `.env` is needed: the app calls `/api/v1/...` on its own origin and Vite forwards `/api` to
`http://localhost:4000` (see `vite.config.ts`), so the API's refresh cookie is first-party in dev.

## Run

```sh
pnpm dev          # http://localhost:5173 (start hms-api too, or use `pnpm dev` in the workspace root for both)
```

The placeholder page shows the app name, an English / हिन्दी toggle and the API status
("API connected, database OK" when hms-api and its database answer).

## Scripts

| Script           | What it does                                                                      |
| ---------------- | --------------------------------------------------------------------------------- |
| `pnpm dev`       | Vite dev server on 5173 with the `/api` proxy                                     |
| `pnpm build`     | type-check, then production build to `dist/`                                      |
| `pnpm preview`   | serve the build on 4173                                                           |
| `pnpm lint`      | ESLint, no warnings allowed                                                       |
| `pnpm typecheck` | TypeScript, strict                                                                |
| `pnpm test`      | Vitest + React Testing Library (jsdom)                                            |
| `pnpm e2e`       | Playwright smoke test against the production build                                |
| `pnpm api:gen`   | orval: typed TanStack Query hooks from the API's openapi.json (works from A02 on) |
| `pnpm format`    | Prettier                                                                          |

## Where things go

- `src/app/` router, providers, query client · `src/features/<module>/` pages, components, hooks
- `src/components/ui/` shadcn/ui (add more with `pnpm dlx shadcn@latest add <name>`) · `src/components/hms/` HMS components
- `src/api/http.ts` the axios instance · `src/api/generated/` orval output (never edit by hand, not committed)
- `src/i18n/en.json`, `hi.json`: every visible text; a test checks both files have the same keys
- Domain colours as Tailwind classes: `access`, `clinical`, `pharmacy`, `billing`, `admin`, `reports`
  (e.g. `bg-access`, `text-billing`); the primary colour is access teal.
