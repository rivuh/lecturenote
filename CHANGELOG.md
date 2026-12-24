# Changelog

All notable changes to Lecture Notes. The version is shown at the bottom left of Settings.

## 0.9.0-beta.1 (first public beta, unreleased)

The first version for everyone.

**Recording**
- Live transcript with the browser's speech service (Chrome or Edge), or privately on your own computer with Whisper.
- Notes stamped with the moment you started typing, and Important (Alt+1) / Confused (Alt+2) flags (Option on a Mac).
- The audio is saved with each lecture: click any timestamp to hear that moment, with speed control.
- Import a recording (voice memo, Zoom recording, lecture video) and transcribe it with Whisper; "Transcribe again" makes a new transcript from saved audio.

**Study tools**
- Study notes, a one-page cheat sheet, flashcards (with Anki export) and a practice exam, written by a model on your own computer (Ollama, LM Studio, or any OpenAI-compatible server) or a cloud service with your own key (Claude, OpenAI, Google Gemini, OpenRouter, Groq).
- Ask questions about a lecture; answers point to the moment it came up.
- Attach the lecture's slides (PDF) so notes and answers use them.
- Export to Markdown, print or save as PDF, backup and restore. A reminder in the lecture list says when it's time to back up, since clearing the browser's data deletes your lectures.

**Everything else**
- A notebook-style page with light and dark modes, resizable columns, and a layout for narrow windows and phone-sized screens.
- After a crash or an accidental reload mid-lecture, recording again carries on after the last saved line, and a last-second edit is kept.
- If the microphone disconnects mid-lecture, recording carries on with the one that's available, or says clearly that nothing is being captured.
- With Whisper, the end of the lecture is still transcribed after you press Stop; the record bar shows what's left, and the page asks before you close it.
- Lectures and keys stay in your browser. A strict security policy, bundled libraries, and a local server that only your computer can reach.
