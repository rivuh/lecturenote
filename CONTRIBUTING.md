# Contributing

Thanks for helping. Lecture Notes is for students, many of whom aren't technical, so the bar is: it has to work reliably in a lecture hall, and every word on screen has to make sense to someone who has never heard of a "model" or an "API".

## Ground rules

- **No build step.** The app is plain HTML, CSS and JavaScript that runs as-is. Please don't add a bundler, framework or transpiler. The one exception is `frontend/`, a new interface served at `/new/` once it's built, in React and Tailwind that has its own packages, tests and [README](frontend/README.md).
- **No scripts from other websites.** Libraries are bundled in `vendor/` (see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for how to update them). Never add a `<script src="https://...">` or a dynamic `import()` from a CDN.
- **Keep the security policy intact.** No inline `<script>` blocks, no `onclick="..."` attributes, no `eval` or `new Function`, no `blob:` scripts, workers or worklets. Workers and worklets are their own files, and `serve.py` must list every file the page loads.
- **Escape everything you show.** Anything that came from a person, a file or a model goes through `esc()` (or `renderMd()`, which escapes first) before it reaches `innerHTML`.
- **Privacy first.** Nothing may leave the user's computer unless they chose a cloud service for it. If a change sends anything anywhere new, update the Privacy section of [HOW TO USE.md](HOW%20TO%20USE.md) and [README.md](README.md) in the same change.
- **Never lose work.** Anything that changes how lectures are stored needs to keep old saved lectures and old backup files working.
- **Docs move with the app.** Every change people can see also updates [HOW TO USE.md](HOW%20TO%20USE.md), and the [CHANGELOG](CHANGELOG.md).
- **Plain words.** Buttons say what they do ("Download backup", not "Export JSON"). Error messages say what went wrong and what to do next.

## Running it

```sh
python serve.py          # then open http://127.0.0.1:8765 in Chrome or Edge
```

Or use the launchers (`start.bat` on Windows, `sh start.sh` on Mac/Linux). Use Chrome or Edge for testing: live transcription with the browser's speech service needs one of them.

## Code layout

| File | What's in it |
|---|---|
| `index.html` | The page's markup and all of its CSS. |
| `app.js` | The app: storage, recording, Whisper, model providers, study tools, rendering, settings. Sections are marked with `/* ---------- Name ---------- */`. |
| `theme.js` | Applies the light/dark choice before the page is drawn. |
| `whisper-worker.js` | Runs Whisper (Transformers.js) in a background worker. |
| `tap-worklet.js` | Passes microphone audio to live Whisper. |
| `serve.py` | The local web server: this computer only, a fixed list of files, security headers. |
| `start.*` | Launchers for Windows, Mac and Linux. |
| `vendor/` | Bundled libraries, unchanged from their npm packages. |
| `tests/` | Automated browser tests and a fake model server. |

## Tests

The tests drive a real browser through the main flows (setup, notes and flags, generating every study tool with a fake model server, Ask, export, backup and restore, the phone layout, the security policy). They use Chrome or Edge already installed on your computer, so nothing big is downloaded.

```sh
npm install
npm test                        # uses Chrome
PW_CHANNEL=msedge npm test      # uses Edge (PowerShell: $env:PW_CHANNEL="msedge"; npm test)
```

The tests start `serve.py` with `python` (`python3` on Mac/Linux). If that's the wrong command on your computer, for example Windows' Microsoft Store placeholder, set `PYTHON`: `PYTHON=py npm test` (PowerShell: `$env:PYTHON="py"; npm test`).

Please run them before sending a change, and add a test when you fix a bug that a test could have caught. Things the tests can't cover (a real microphone, real models, printing) need a manual check in Chrome or Edge; say in your pull request what you checked by hand.

## Pull requests

- One topic per pull request, with a short description of what changed for users and how you tested it.
- Keep changes small enough to review. If you're planning something big, open an issue first so we can agree on the approach.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
