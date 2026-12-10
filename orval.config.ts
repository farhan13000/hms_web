import { defineConfig } from 'orval';

// pnpm api:gen: reads the API's OpenAPI spec and writes typed TanStack Query hooks to src/api/generated.
// Needs hms-api running (pnpm -C ../hms-api dev) and serving openapi.json, which arrives in A02.
export default defineConfig({
  hms: {
    input: { target: 'http://localhost:4000/api/v1/openapi.json' },
    output: {
      mode: 'tags-split',
      target: 'src/api/generated/endpoints.ts',
      schemas: 'src/api/generated/model',
      client: 'react-query',
      httpClient: 'axios',
      // header parameters (Idempotency-Key on POST /patients, bills, payments) become typed hook arguments
      headers: true,
      clean: true, // orval empties the whole src/api/generated folder anyway; keep nothing else in it
      override: {
        // every generated hook goes through our axios instance (src/api/http.ts)
        mutator: { path: 'src/api/http.ts', name: 'customInstance' },
        // orval's defaults: GET → useQuery hooks, POST / PUT / PATCH / DELETE → useMutation hooks.
        // (`useMutation: true` here would also turn every GET into a mutation.)
      },
    },
  },
});
