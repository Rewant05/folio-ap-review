# Folio

Accounts payable invoice review workspace with local PDF parsing, on-device OCR, purchase-order reconciliation, analytics, an optional shared-workspace API, and a benchmark runner.

## Repository layout

- `frontend/dist/` — Static ES-module web application (bundled PDF.js, Tesseract.js + English OCR model, sample PDFs, and CSV templates; no build step required).
- `frontend/tests/` — Automated Node.js test suite (`decision.test.mjs`, `workflow.test.mjs`, and `documents.test.mjs`).
- `benchmark/` — Local evaluation runner (`http://127.0.0.1:8000/benchmark/`) for 24-PDF benchmark datasets.
- `workspace-sync/` — Optional Cloudflare Worker (`worker/index.js`) backed by R2 (`wrangler.toml`) for cross-device Shared Workspace sync.

## Run and test locally

Start a local static server from the repository root (Node 22+ and Python 3 recommended):

```powershell
py -m http.server 8000 --bind 127.0.0.1
```

- **Main website:** `http://127.0.0.1:8000/frontend/dist/`
- **Benchmark runner:** `http://127.0.0.1:8000/benchmark/` (select an extracted 24-PDF dataset folder containing `orders.json`, `cases.json`, and `gold.json`).

### Automated tests

Run the decision and workflow unit tests with Node 22+:

```powershell
node --test frontend/tests/decision.test.mjs frontend/tests/workflow.test.mjs
```

To run the full test suite including PDF fixture parsing (`frontend/tests/documents.test.mjs`), install `@napi-rs/canvas` and run:

```powershell
node --test frontend/tests/*.test.mjs
```

See [frontend/README.md](frontend/README.md) for detailed review workflows and policy rules.

## Deploy frontend to Netlify

The root [netlify.toml](netlify.toml) publishes `frontend/dist` directly (no build command needed) and sets `Content-Type` headers for `.wasm` (`application/wasm`) and `.mjs` (`application/javascript`).

1. Push this repository to GitHub.
2. Create a new Netlify site connected to the repository—Netlify automatically uses `netlify.toml`.
3. Note your deployed Netlify URL (for example `https://folio-ap-review.netlify.app`).

## Optional shared workspace (Cloudflare Workers + R2)

By default, Folio runs in **Local workspace** mode using browser IndexedDB and requires no backend. To enable **Shared workspace** mode across devices:

1. Create the R2 bucket referenced in [workspace-sync/wrangler.toml](workspace-sync/wrangler.toml):
   ```sh
   npx wrangler r2 bucket create folio-workspace-bucket
   ```
2. Deploy the Worker from `workspace-sync/`:
   ```sh
   cd workspace-sync
   npx wrangler deploy
   ```
3. Configure CORS and frontend API endpoints:
   - In [workspace-sync/worker/index.js](workspace-sync/worker/index.js), `defaultOrigins` permits `https://folio-ap-review.netlify.app`, `http://127.0.0.1:8000`, and `http://localhost:8000`. Add any custom frontend origin via the `ALLOWED_ORIGINS` environment variable (comma-separated) in Cloudflare or `wrangler.toml`.
   - In [frontend/dist/shared.mjs](frontend/dist/shared.mjs), update `const api = ...` to your deployed Cloudflare Worker URL (default placeholder: `https://folio-workspace-sync.workers.dev`).
