# Folio — Accounts Payable Invoice Review Workspace

Folio is a browser-based accounts payable (AP) invoice review workspace with embedded PDF text extraction, on-device English OCR, purchase-order balance and item reconciliation, currency-filtered analytics, an optional Cloudflare Workers + R2 shared-workspace backend, and a 24-case evaluation benchmark runner.

- **Production frontend (Netlify):** `https://folio-ap-review.netlify.app` (published directly from `frontend/dist`)
- **Shared workspace API (Cloudflare Worker + R2):** `https://folio-workspace-sync.folio-rewant.workers.dev` (health check at `/health`)

---

## Architecture & Repository Layout

| Path | Role |
| :--- | :--- |
| [frontend/dist/](frontend/dist/) | Self-contained static ES-module web app (no build step required) |
| [frontend/dist/app.mjs](frontend/dist/app.mjs) | Hash-routed UI (`#overview`, `#history`, `#orders`, `#analytics`, `#samples`, `#run/:id`) and interactive PDF evidence overlay |
| [frontend/dist/pdf.mjs](frontend/dist/pdf.mjs) | PDF.js text/coordinate extractor, Tesseract.js English OCR engine, hybrid vector+OCR deduplication (`mergeOCR`), and targeted high-res header-band OCR |
| [frontend/dist/engine.mjs](frontend/dist/engine.mjs) | Field extraction (`extract`), identifier hyphen normalization, decision engine (`decide`), and CSV order/item parsers (`parseOrders`, `parseTerms`) |
| [frontend/dist/reconcile.mjs](frontend/dist/reconcile.mjs) | Line-item table parser (`reconcile`), multi-line description assembly, sequential index stripping, subtotal/tax/discount verification, and PO item term checks |
| [frontend/dist/policy.mjs](frontend/dist/policy.mjs) | Goods-receipt shortfall validation (`receiptShortfalls`) and advisory Indian GSTIN format/checksum validator (`validGSTIN`, `inspectGST`) |
| [frontend/dist/baseline.mjs](frontend/dist/baseline.mjs) | Basic checker baseline for side-by-side decision comparison |
| [frontend/dist/db.mjs](frontend/dist/db.mjs) | IndexedDB storage engine (`folio-review-v1`) and transactional wrapper delegating to `shared.mjs` when Shared Workspace is active |
| [frontend/dist/shared.mjs](frontend/dist/shared.mjs) | Client for the optional Cloudflare Worker + R2 Shared Workspace API |
| [frontend/dist/analytics.mjs](frontend/dist/analytics.mjs) | Currency-filtered analytics (`Purchase order balances`, `Invoice exposure`, `Vendor activity`) powered by [chart.mjs](frontend/dist/chart.mjs) |
| [frontend/tests/](frontend/tests/) | Node.js 22+ automated test suites (`decision.test.mjs`, `workflow.test.mjs`, `documents.test.mjs`) and PDF fixtures |
| [benchmark/](benchmark/) | Browser-based 24-PDF evaluation harness (`index.html`, `runner.mjs`) with 3×3 confusion matrix reporting |
| [workspace-sync/](workspace-sync/) | Optional Cloudflare Worker (`worker/index.js`) + R2 configuration (`wrangler.toml`) |
| [netlify.toml](netlify.toml) | Netlify static publishing config for `frontend/dist` with `.wasm` and `.mjs` MIME headers |

---

## How the Processing & Decision Engines Work

Every uploaded or sample PDF runs through a 5-stage browser pipeline:

1. **Read invoice PDF (`pdf.mjs`):**
   - Extracts selectable vector text and normalized bounding boxes via bundled PDF.js (`frontend/dist/vendor/pdfjs/`).
   - Triggers on-device English OCR via bundled Tesseract.js (`frontend/dist/vendor/ocr/`) when a page has `< 24` non-whitespace characters or embeds raster imagery without complete table quantities/totals (`needsImageOCR`).
   - On hybrid PDFs, `mergeOCR` suppresses OCR tokens overlapping vector text by area (`> 40%` width and `> 35%` height) or whose center falls within a vector box padded by `(dx: 0.008, dy: 0.005)`.
   - On full-page scans (`< 24` vector characters on page 1) where the initial pass misses or reads with `< 65` confidence the top supplier banner or invoice date (`y < 0.26`), runs a targeted crop OCR pass at up to `3.5x` scale strictly over `y: 0..0.26` without altering item-table segmentation below `0.26`.
2. **Extract invoice fields (`engine.mjs` & `reconcile.mjs`):**
   - Extracts `vendor`, `invoice`, `date`, `po`, `total`, and `currency` using inline, right-adjacent, and column-below matching, plus header supplier matching (stopping before `Bill to` / `Consignee` / `Buyer`).
   - Normalizes accidental OCR spacing around hyphens on `invoice` and `po` identifiers (e.g., `DPF - 2601` → `DPF-2601`, `PO - 4101` → `PO-4101`) without backfilling `vendor` from the PO.
   - Reconciles item-table lines, wrapped descriptions, tax bases, discounts, shipping, and round-off adjustments in integer minor units (`paise` / `cents`) and quantities in thousandths of a unit. Strips explicit or sequential row numbers (`1, 2, ...`) while preserving meaningful leading product numbers (such as `12 Port Switch`).
3. **Match purchase order (`engine.mjs`):**
   - Matches explicit `PO` references against the order register (`INR`, `USD`, `EUR`, `GBP`) or infers an unlabelled order only when a single open order matches both vendor and currency.
   - Ambiguous multi-PO matches enter `Needs review` and can be resolved by an analyst (`reviewOrder`), preserving the original hold and re-running live balance and duplicate checks.
4. **Verify items, arithmetic & balance (`engine.mjs`, `reconcile.mjs`, `policy.mjs`):**
   - Enforces zero overage tolerance against `limit - committed - reserved`.
   - Checks agreed item descriptions, unit prices, remaining quantities, optional goods-receipt coverage (`requireReceipt`), and optional INR payable rounding tolerance (`roundingPaise`, up to ₹10).
   - Flags duplicate vendor + invoice number matches against active reservations and opening commitments, and surfaces material item/date/PO/tax or total changes on revised copies.
5. **Save decision (`db.mjs` / `shared.mjs`):**
   - Atomically persists the decision, processing trace, extracted evidence coordinates, and source PDF blob in IndexedDB (Local workspace) or content-addressed R2 storage with optimistic ETag concurrency checks (Shared workspace).

---

## Seeded Purchase Orders & Sample Library

### Default Purchase Orders

| PO ID | Vendor | Currency | Approved Limit | Prior Committed | Notes |
| :--- | :--- | :--- | ---: | ---: | :--- |
| `PO-2201` | Northline Studio | `INR` | ₹85,000 | ₹20,000 | Design & illustration services |
| `PO-2202` | Orbis Supply Co | `INR` | ₹1,00,000 | ₹65,000 | Opening invoices `OR-7532` (₹40,000), `OR-7624` (₹25,000) |
| `PO-2203` | Northline Studio | `INR` | ₹60,000 | ₹10,000 | Open second Northline PO |
| `PO-2204` | Atlas Paperworks | `INR` | ₹48,000 | ₹0 | `requireReceipt: true`, seeded receipt `GRN-2204-01` (6 packs) |

### Built-In Sample PDFs (`frontend/dist/samples/`)

| Sample Key | Invoice | Focus | Expected Flow |
| :--- | :--- | :--- | :--- |
| `standard` | `NS-1048` | Clean invoice against `PO-2201` (₹18,500) | `Ready for approval` |
| `overage` | `OR-7791` | ₹42,000 billed vs ₹35,000 available on `PO-2202` | `Needs review` (₹7,000 overage) |
| `duplicate` | `NS-1048` | Reformatted copy (auto-runs original `NS-1048` first if needed) | `Duplicate` |
| `ambiguous` | `NS-1080` | Missing PO with two open Northline orders | `Needs review` → analyst links `PO-2203` |
| `scan` | `NS-1110` | Image-only scanned PDF | Processed via local English OCR |
| `changed` | `NS-1048` | Same vendor/number with altered amount & items | `Needs review` (amount variance & item diff) |
| `arithmetic` | `NS-1210` | Printed payable total disagrees with line sum | `Needs review` (arithmetic mismatch) |
| `wrongitems` | `NS-1211` | Furniture billed on design-services `PO-2201` | `Needs review` (item absent from PO) |
| `alternate` | `NS-1212` | Currency declared only in table header | `Ready for approval` |
| `receipt` | `atlas-partial-delivery.pdf` | 10 packs billed vs 6 packs received on `PO-2204` | `Needs review` (receipt shortfall of 4 units) |

---

## Run Locally

Start a static HTTP server from the repository root (Python 3 recommended; do not open `index.html` over `file://` because ES modules, PDF.js workers, and Tesseract WASM require HTTP):

```powershell
py -m http.server 8000 --bind 127.0.0.1
```

- **Main website:** `http://127.0.0.1:8000/frontend/dist/`
- **Benchmark runner:** `http://127.0.0.1:8000/benchmark/`

### Benchmark Runner (`benchmark/runner.mjs`)

1. Open `http://127.0.0.1:8000/benchmark/`.
2. Select an extracted 24-PDF evaluation folder containing `orders.json`, `cases.json`, `gold.json`, and 24 distinct `.pdf` files.
3. The report outputs per-case results alongside top-level counts (`total`, `gold_ready`, `gold_review`, `gold_duplicate`, `material_revisions`, `all_five_fields_exact`) and separate `baseline` vs `folio` metrics (`correct`, `unsafe_ready`, `unnecessary_review`, `revision_as_duplicate`, and a 3×3 `confusion` matrix mapping actual `ready`/`review`/`duplicate` to predicted `ready`/`review`/`duplicate`).

---

## Automated Tests & Verification Results

> **Important:** Run test commands from inside `frontend/` because `tests/documents.test.mjs` resolves `dist/samples/...` and `tests/fixtures/...` relative to `frontend/`. Running `node --test frontend/tests/*.test.mjs` from the repository root will fail with file-not-found errors on fixture paths.

### Running the Suites (Node.js 22+)

```powershell
cd frontend
node --test tests/decision.test.mjs tests/workflow.test.mjs
```

To run the entire suite including `tests/documents.test.mjs` (requires `@napi-rs/canvas` installed for Node graphics/matrix bindings):

```powershell
cd frontend
node --test tests/*.test.mjs
```

### Observed Verification Results

| Check | Command / Scope | Result | Details |
| :--- | :--- | :--- | :--- |
| Decision & policy unit tests | `cd frontend && node --test tests/decision.test.mjs` | **10 / 10 passed** | Covers prior commitments, duplicate & opening-ledger detection, ambiguous PO review, analyst PO linking, currency conflicts, reservation release, tax-rate & rounding reconciliation, CSV validation, and identifier hyphen normalization without vendor backfill |
| Workflow, OCR & reconciliation tests | `cd frontend && node --test tests/workflow.test.mjs` | **8 / 8 passed** | Covers mixed raster tax bases, revision consolidation, booking & reimport guards, horizontal column isolation, leading product numbers vs explicit serials, receipt shortfalls & rounding policy, GSTIN checksums, `mergeOCR` padded center-overlap suppression, and `reconcile` distorted headers / wrapped descriptions / sequential index stripping |
| PDF fixture & sample extraction | `tests/documents.test.mjs` (`7` fixture PDFs in `tests/fixtures/expected.json` + `4` sample PDFs) | **11 / 11 PDFs verified** (with `DOMMatrix` stub); **requires `@napi-rs/canvas`** for direct `node --test tests/*.test.mjs` | Running `node --test tests/*.test.mjs` without `@napi-rs/canvas` installed fails only on loading `@napi-rs/canvas` in `documents.test.mjs`; substituting pure-JS `DOMMatrix`/`ImageData`/`Path2D` stubs in Node passes all 7 fixture PDFs and 4 sample PDFs |
| Worker CORS & endpoint checks | `workspace-sync/worker/index.js` (`worker.fetch`) | **Passed** | Confirmed `204` preflight and `200 {"available":true}` on `/health` for `https://folio-ap-review.netlify.app`, `http://127.0.0.1:8000`, `http://localhost:8000`, and `ALLOWED_ORIGINS`; confirmed `403` rejection for unlisted and trailing-slash origins |
| Local static server & MIME types | `python -m http.server 8000 --bind 127.0.0.1` | **Passed** | `200 OK` with `text/html` (`/frontend/dist/`, `/benchmark/`), `text/javascript` (`.mjs`), and `application/wasm` (`tesseract-core-lstm.wasm`) |

---

## Deployment

### 1. Frontend on Netlify

[netlify.toml](netlify.toml) publishes `frontend/dist` directly (no build command required) and configures MIME headers for `*.wasm` (`application/wasm`) and `*.mjs` (`application/javascript`).

1. Connect the GitHub repository in Netlify (or re-deploy `frontend/dist`).
2. Netlify automatically applies `netlify.toml` and serves the site (e.g., `https://folio-ap-review.netlify.app`).

### 2. Optional Shared Workspace on Cloudflare Workers + R2

By default, Folio stores all PDFs, orders, and runs locally in browser IndexedDB. To enable cross-device **Shared workspace** mode:

1. Create the R2 bucket configured in [workspace-sync/wrangler.toml](workspace-sync/wrangler.toml):
   ```powershell
   npx wrangler r2 bucket create folio-workspace-sync
   ```
2. Authenticate Wrangler and deploy from `workspace-sync/`:
   ```powershell
   cd workspace-sync
   npx wrangler login
   npx wrangler deploy
   ```
   Wrangler outputs your live Worker URL (for example, `https://folio-workspace-sync.folio-rewant.workers.dev`). Verify it at `/health` (`{"available":true}`).
3. Confirm [frontend/dist/shared.mjs](frontend/dist/shared.mjs) points `const api` to your exact Worker URL (no trailing slash), and confirm your Netlify origin (without trailing slash) is listed in `defaultOrigins` in [workspace-sync/worker/index.js](workspace-sync/worker/index.js) or passed via `ALLOWED_ORIGINS`.

#### Shared Workspace Worker API (`workspace-sync/worker/index.js`)

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/health` | `GET` | Returns `{"available":true}` when `env.BUCKET` is bound |
| `/workspace` | `POST` | Initializes a new SHA-256-keyed workspace ledger (requires `Bearer <64-hex-key>`) |
| `/workspace` | `GET` | Fetches `{ orders, runs, revision }` with `ETag` |
| `/workspace` | `PUT` | Optimistically updates ledger checking `revision` / `If-Match` (`409` on conflict) |
| `/files/:sha256` | `PUT` | Stores validated `%PDF-` bytes (`5 B – 12 MB`) addressed by SHA-256 digest |
| `/files/:sha256` | `GET` | Streams stored `application/pdf` source file |

---

## Source Handoff Hygiene

Keep `.git/`, `workspace-sync/.wrangler/`, `node_modules/`, benchmark outputs (`benchmark/folio-benchmark-*.json`), and any nested `dist.zip` archives out of clean source distributions. To generate a clean archive directly from tracked repository files:

```powershell
git archive --format=zip --output=folio-source.zip HEAD
```

See [frontend/README.md](frontend/README.md) for detailed AP review controls and policy documentation.
