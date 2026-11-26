# Lecture Notes

A free, open-source lecture notetaker that runs in your browser. It writes a live transcript while you listen, lets you jot timestamped notes and flag moments as **Important** or **Confused**, keeps the audio so you can click any line to hear it again, and afterwards turns it all into study notes: a summary, key points, key terms, explanations for everything you flagged as confusing, practice questions, and a to-do list of assignments and deadlines. It can also make a cheat sheet, flashcards and a practice exam, use the lecture's slides, and answer your questions about the lecture.

Transcription runs either through the browser's fast speech service or **privately on your own computer with Whisper** (works offline after a one-time download).

You choose who writes the study notes:

- **Your own computer, free and private:** [Ollama](https://ollama.com), [LM Studio](https://lmstudio.ai), or any OpenAI-compatible local server.
- **A cloud service with your own API key:** Claude (Anthropic), OpenAI, Google Gemini, OpenRouter or Groq.

No account, no server of ours, no tracking. Lectures and keys stay in your browser.

## Features

- Live transcript with timestamps: the browser's speech service (Chrome or Edge), or private, offline Whisper running in the browser on your graphics card or processor
- Audio saved with every lecture: click any timestamp to hear that moment, with playback speed control and the current line highlighted
- Import a recording (voice memo, Zoom recording, lecture video) and transcribe it with Whisper
- "Transcribe again" turns saved audio into a fresh, private Whisper transcript
- Quick notes timestamped to when you *started* typing, plus Important (Alt+1) and Confused (Alt+2) flags (Option on a Mac)
- Study notes from your choice of local or cloud model; long lectures are read in parts so small local models cope
- More study tools in tabs: one-page cheat sheet, flip-to-reveal flashcards (export to Anki), practice exam with a hidden answer key
- Attach the slides (PDF): their text is used for notes and answers
- Ask questions about a lecture; answers cite the moment, and every [12:31] is a link that jumps there and plays the audio
- Edit mis-heard transcript lines before generating
- A quiet, notebook-style page: times in the margin, your notes in blue, flags as yellow and pink highlighter; resizable columns; works in a narrow window or on a phone-sized screen; light and dark (follows your computer, or pick one in Settings)
- Stays fast in long lectures: a 2-hour transcript scrolls and updates as smoothly as a short one
- Lectures grouped by course, with search across everything and highlighted matches
- Export to Markdown, print or save any tab as PDF, copy to clipboard, backup and restore (with a reminder when a backup is due)
- Setup links to share a configuration with classmates
- Plain HTML and JavaScript, no build step. The local launcher needs only Python's standard library. Whisper ([Transformers.js](https://github.com/huggingface/transformers.js) with [ONNX Runtime](https://github.com/microsoft/onnxruntime)) and the PDF reader ([pdf.js](https://github.com/mozilla/pdf.js)) are bundled in `vendor/`; only the Whisper model downloads, once, from Hugging Face
- Locked down: a content security policy lets the page run only its own scripts, and the launcher serves only the app's files, only to your own computer

## Quick start

1. Install [Python 3](https://www.python.org) if you don't have it.
2. Download this folder and start the launcher:
   - **Windows:** double-click `start.bat`
   - **Mac:** double-click `start.command` (or run `sh start.sh`)
   - **Linux:** `sh start.sh`
3. The app opens at `http://127.0.0.1:8765` in Chrome or Edge.
4. Answer the two setup questions: how lectures are transcribed, and who makes your study notes. For a free local setup, install Ollama and run `ollama pull qwen3:8b`.

Full instructions, troubleshooting and privacy details are in **[HOW TO USE.md](HOW%20TO%20USE.md)**.

## Privacy

- With the browser speech service, Chrome sends audio to Google and Edge to Microsoft. With Whisper, audio never leaves your computer.
- With a local model, study notes never leave your computer. With a cloud service, the transcript, your notes, slide text and questions go to that service when you press Generate or Ask (the audio itself is never sent to it).
- Lectures, audio and API keys are stored only in your browser (IndexedDB and localStorage). The launcher serves the app only to your own computer.
- **Ask before you record.** Many schools and lecturers require permission to record a class. Check your school's policy first.

## Inspired by

Ideas borrowed with thanks from other open-source note and meeting tools, including [Meetily](https://github.com/Zackriya-Solutions/meetily), [Hyprnote (now Anarlog)](https://github.com/fastrepl/anarlog) and the Obsidian lecture plugins.

## License

Bundled libraries keep their own licenses: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).


[MIT](LICENSE)
