# Lecture Notes workspace

The new three-pane interface for Lecture Notes, in React, Tailwind CSS and Lucide icons. It opens the same saved lectures as the app in the folder above, and records, transcribes and plays them back. Settings, making study notes, importing and backups are still only in that app.

## Run it

You need Node.js 22 or newer.

```
npm install
npm run build
```

Then start the app as usual (`start.bat` or `start.sh`) and open http://127.0.0.1:8765/new/. After changing the code, build again and reload the page.

To work on the interface, use `npm run dev` and http://localhost:5173. It always shows sample lectures with a simulated recorder, because browsers keep saved lectures separate for each address. The built version does the same with `?demo` in the address.

`npm test` builds it and runs the browser tests in Chrome (`PW_CHANNEL=msedge npm test` for Edge). It needs Python as well, to run `serve.py`; set `PYTHON` if it isn't called `python`.

## Shortcuts

| Key | What it does |
|---|---|
| Space | Play or pause |
| B | Bookmark this moment |
| / | Search the transcript (Enter and Shift+Enter step through matches) |
| ← → | Move 5 seconds, with the timeline focused |

## Where things are

- `src/App.jsx` holds the state and lays out the panes.
- `src/engine/` does the real work, without React: `tab.js` (one tab at a time), `db.js` and `library.js` (saving), `recorder.js` with `microphone.js`, `speech.js`, `whisper.js` and `liveWhisper.js`, and `player.js`.
- `src/hooks/mode.js` chooses between `hooks/real/`, which connects the engine to the screen, and `hooks/demo/`, which simulates it. Both have the same three hooks.
- `src/components/` has one file per part of the screen. `Timeline.jsx` is the scrubbable waveform and `LiveWaveform.jsx` the one shown while recording.
- `src/data/` has the sample lectures and the lines the simulated recorder "hears".
- Colors, fonts and the recording pulse are set at the top of `src/index.css`.

## Sharing data with the other app

Both interfaces use the same IndexedDB database and the same one-tab lock. Each rebuilds a lecture from the fields it knows when it loads, so a new field has to be added to `cleanLecture()` in **both** `src/engine/lecture.js` and `../app.js`, or it's lost when the other one saves. Study notes are sorted into tabs by their headings (`src/lib/studyNotes.js`), so keep that in step with `STYLE_BRIEF` in `../app.js`.
