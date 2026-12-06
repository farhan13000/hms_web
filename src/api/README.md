# src/api

- `http.ts`: the one axios instance (base URL `/api/v1`, refresh cookie, access token, 401 → refresh once → retry).
- `generated/`: written by orval (`pnpm api:gen`) from http://localhost:4000/api/v1/openapi.json. Never edit by
  hand; it is git-ignored and orval wipes the whole folder on every run (so nothing else may live in it).
  `api:gen` needs hms-api running (`pnpm dev` at the workspace root).
