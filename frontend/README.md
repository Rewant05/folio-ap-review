# Folio · Invoice review

Browser-based accounts payable invoice review application. Serve the contents of `dist/` on a static HTTPS host (such as Netlify via the root `netlify.toml`), or run `python -m http.server 8000 --directory dist` from `frontend/` and open `http://127.0.0.1:8000`. All dependencies, sample PDFs, and OCR assets ship inside `dist/` with no build step required.

## Local testing & hosting

- **Static preview:** From `frontend/`, run `python -m http.server 8000 --directory dist` (or serve the repository root to also access `/benchmark/`).
- **Netlify static hosting:** The root `netlify.toml` publishes `frontend/dist` and configures `Content-Type` headers for `.wasm` (`application/wasm`) and `.mjs` (`application/javascript`).
- **Policy & workflow tests (Node 22+):** Always run from inside `frontend/` (`cd frontend`) so fixture paths resolve properly: `node --test tests/decision.test.mjs tests/workflow.test.mjs`.
- **Full PDF regression suite:** `tests/documents.test.mjs` uses the bundled PDF.js and `@napi-rs/canvas` and expects `dist/samples/` and `tests/fixtures/` relative to `frontend/`. With Node 22+ and `@napi-rs/canvas` installed, run `cd frontend` followed by `node --test tests/*.test.mjs`. The PDFs in this suite are constructed examples, not a sample of production accuracy.

## Workflow

Upload a PDF or select a sample. PDF.js reads embedded text and supplies evidence coordinates. Pages with very little selectable text or raster item tables use Tesseract.js and an English model running locally in the browser. Extracted fields reference the original page and region.

The local desk saves source PDFs, purchase orders, and decision snapshots in IndexedDB. The workspace menu also supports an optional **Shared workspace** with a 64-character bearer access key backed by the Cloudflare Worker + R2 service in `../workspace-sync` (configured in `../workspace-sync/wrangler.toml` and `dist/shared.mjs`). Its Worker stores PDFs by SHA-256 content hash and checks ledger revisions before accepting concurrent writes. Export individual decisions as JSON. A fresh browser profile gives a reviewer an independent local workspace.

## Decision policy

The register contains approved orders and opening commitments. A ready invoice needs an identifiable vendor, invoice number, valid invoice date, supported currency, positive total, and a matching order. A missing PO can be inferred only when a single open order matches the vendor and currency. Amounts use integer minor units. The overage tolerance is zero. Invoice numbers are compared within the same vendor across ready runs and known opening invoices. A read-write transaction rechecks current balances and duplicates before saving the original file and decision. Ready invoices reserve funds once. Human payment approval happens outside this app.

## Sample inputs

- Standard invoice NS-1048 is ₹18,500 against PO-2201.
- Split invoice OR-7791 is ₹42,000 against ₹35,000 available. Two downloadable booked invoices account for ₹65,000 of opening commitments.
- A reformatted NS-1048 links back to its original accepted run. The sample runs the original first when needed.
- An invoice without a PO lists both possible Northline orders. Its sample vendor reply identifies PO-2203. An analyst records the rationale and triggers a fresh balance and duplicate check. The linked follow-up keeps the original hold and source fields available.
- The image-only NS-1110 is read using English OCR.

The sample picker offers a pause between real processing stages for walkthroughs. Purchase orders accepts CSV files and pasted spreadsheet rows. Imports validate all rows and preview updates before saving. The register supports INR, USD, EUR and GBP. Text extraction uses identifiable field labels and single-invoice documents. The intake limit is 12 MB, 15 processed pages, and up to three OCR pages. Incomplete or unreadable inputs produce a manual review reason. The item template imports agreed unit prices and remaining quantities. Billing beyond those terms, an inconsistent payable total, an unreadable item or a changed invoice amount requires review. Reviewers can close holds and release reservations with a recorded reason. Analytics provides three currency-filtered views with selectable records and exact-value tables. Payment execution remains with the AP team.

## Invoice review controls

- Each new decision records the basic checker result and Folio's operational decision from the same extracted fields and ledger snapshot. The comparison appears on the run detail page.
- On an open hold, use **Correct extracted field** to transcribe the value from a cited source page. The next decision keeps the previous run, reviewer name, reason, and source quotation.
- **Purchase orders → Import receipts** accepts receipt references and item quantities. A receipt reference and item pair can be imported again with the same quantity. Use net receipts after any external billings. Folio subtracts its own active reservations and bookings. Enable receipt matching per purchase order and leave it optional for services.
- **Partial delivery** uses ten packs invoiced and six received. The receipt template adds the remaining four packs on a fresh demo order. Each reprocessed invoice goes into run history.
- **Edit matching policy** can allow up to ₹10 for a payable total rounding discrepancy after the other arithmetic checks pass. The run keeps the applied policy and amount. GSTIN checks report format and checksum evidence only.
