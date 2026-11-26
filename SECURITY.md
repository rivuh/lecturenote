# Security

## Reporting a problem

Please report security problems **privately**, not in a public issue:

1. Open the repository on GitHub and go to the **Security** tab.
2. Choose **Report a vulnerability** and describe what you found, how to reproduce it, and what an attacker could do with it.

You'll get a reply as soon as possible. Once a fix is released, you'll be credited in the changelog unless you'd rather not be.

## Supported versions

Only the latest release gets security fixes. The app's version is shown at the bottom left of **Settings**.

## How the app protects you

- **Everything stays in your browser.** Lectures, audio, settings and API keys are stored in the browser's own storage on your computer. Nothing is sent to the people who make this app.
- **Local only.** The launcher serves the app at `http://127.0.0.1:8765`, which only your own computer can reach. It serves only the app's own files and refuses requests addressed to any other host name.
- **Locked-down page.** A content security policy lets the page run only its own bundled scripts: no inline code and no scripts from other websites. The libraries the app needs are bundled in `vendor/` rather than loaded from a CDN.
- **Text is never trusted.** Transcripts, notes, model answers, slide text and backup files are escaped before they're shown.
- **Setup links can't change settings silently.** A link that tries to change who makes your study notes, or where your lectures are sent, asks you first. API keys are never accepted from a link.

## What you should know

- **API keys** for cloud services are stored in this browser's storage. Anyone who can use your browser profile can read them. Don't add keys on a shared computer.
- **Cloud services** receive your transcript, notes, slide text and questions when you press Generate or Ask, under their own privacy terms. Local models (Ollama, LM Studio, other local servers) keep everything on your computer, or on the server whose address you entered.
- **The browser speech service** sends your audio to Google (Chrome) or Microsoft (Edge). Whisper keeps audio on your computer.

## In scope

The app's code (`index.html`, `app.js`, `theme.js`, `whisper-worker.js`, `tap-worklet.js`), the local server (`serve.py`) and the launchers.

## Out of scope

Problems in the bundled third-party libraries (please report those upstream, see `THIRD-PARTY-NOTICES.md`), in model servers or cloud services, or that require someone to already control your computer or browser profile.
