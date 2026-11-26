# Third-party notices

Lecture Notes bundles these libraries in `vendor/`, unchanged from their published npm packages. Each folder keeps the library's own license file.

| Library | Version | Used for | License | Source |
|---|---|---|---|---|
| Transformers.js (`@huggingface/transformers`) | 4.3.2 | Running Whisper speech recognition in the browser | Apache-2.0 | https://github.com/huggingface/transformers.js |
| ONNX Runtime Web (`onnxruntime-web`) | 1.31.0-dev.20260914-8d85527a0 | The engine Transformers.js runs the model on (WebAssembly build) | MIT | https://github.com/microsoft/onnxruntime |
| PDF.js (`pdfjs-dist`) | 6.4.299 | Reading the text of attached slides | Apache-2.0 | https://github.com/mozilla/pdf.js |

Transformers.js's bundle also includes ONNX Runtime's JavaScript, and its own dependencies `@huggingface/jinja` and `@huggingface/tokenizers` (see their repositories for their licenses).

Whisper models (`onnx-community/whisper-tiny`, `-base`, `-small`) are not bundled. They download from Hugging Face the first time they're used and are released under the MIT license by OpenAI.

## Updating a library

Download the exact version with `npm pack <name>@<version>`, copy the same files into a new folder named with the new version (for example `vendor/pdfjs-6.5.0/`), update the paths in `app.js` / `whisper-worker.js`, and delete the old folder. The version in the folder name lets the launcher tell browsers they can keep these files cached.
