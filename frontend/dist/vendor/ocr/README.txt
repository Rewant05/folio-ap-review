Tesseract.js 7.0.0 browser OCR assets

Serve this directory at /vendor/ocr/ from the same origin as the application.
Load tesseract.min.js as a classic script when scanned pages need recognition.
The WebAssembly and worker files belong in the same directory.
Configure the server to serve .wasm as application/wasm.

const base = new URL('/vendor/ocr/', window.location.origin).href;
const worker = await Tesseract.createWorker('eng', 1, {
  workerPath: base + 'worker.min.js',
  corePath: base + 'tesseract-core-lstm.js',
  langPath: base.slice(0, -1),
  workerBlobURL: false,
  gzip: true
});
try {
  const result = await worker.recognize(canvas, {}, {text: true, blocks: true});
  // Inspect result.data.text, result.data.confidence and result.data.blocks.
} finally {
  await worker.terminate();
}

The English LSTM model is the Debian tessdata_fast English model.
The single portable non-SIMD LSTM core minimizes the shipped file set.
