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
      clean: ['src/api/generated/endpoints', 'src/api/generated/model'],
      override: {
        // every generated hook goes through our axios instance (src/api/http.ts)
        mutator: { path: 'src/api/http.ts', name: 'customInstance' },
        query: { useQuery: true, useMutation: true },
      },
    },
  },
});
