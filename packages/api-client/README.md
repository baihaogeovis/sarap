# @sarap/api-client

Typed `/api/v1` client for the web app, plus TypeScript types generated from the platform OpenAPI schema.

`index.ts` is generated. Do not edit it by hand. Runtime helpers live in `http.ts`, `api.ts`, `types.ts`, and the package entry `client.ts`.

The client keeps the `{data,error,meta}` envelope, attaches `Authorization: Bearer` when a token is stored, and raises `ApiError` with the HTTP status so callers can keep 401 / 403 handling.

Regenerate schema types after an HTTP API change, from a machine that can import the API:

```bash
cd apps/api
python -c "import json; from app.main import app; json.dump(app.openapi(), open('/tmp/sarap-openapi.json','w'))"
npx --yes openapi-typescript /tmp/sarap-openapi.json -o ../../packages/api-client/index.ts
```
