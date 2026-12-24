# Lecture Notes: How to Use It

Lecture Notes listens to your lecture and writes a live transcript. While it listens, you can add your own quick notes and flag moments as **Important** or **Confused**. It also keeps the audio, so you can click any line afterwards and hear exactly what was said. When class is over, one button turns everything into study notes: a summary, key points, key terms, explanations for whatever you flagged as confusing, practice questions with answers, and a list of assignments and deadlines.

You choose how it works:
- **Transcription:** your browser's fast speech service, or **Whisper**, which runs privately on your own computer.
- **Study notes:** a free AI model on your own computer, or a cloud service with your own API key.

You can also **import a recording** you already have (a voice memo, a Zoom recording) and get a transcript and study notes from it.

Besides study notes it can make a **cheat sheet**, **flashcards** (which you can send to Anki) and a **practice exam**, use the lecture's **slides**, and **answer your questions** about the lecture, pointing to the moment it came up.

---

## 1. What you need

| You need | Why |
|---|---|
| **Chrome or Edge** | Recommended. The browser speech service only works in these two. (Whisper may work in other modern browsers, but that hasn't been tested.) |
| **Python 3** | Only if you run the app from this folder. The launcher uses it to serve the app to your own computer. Get it from [python.org](https://www.python.org) (on Windows, tick **Add python.exe to PATH**). |
| **Somewhere to make the notes** | One of the options in [section 4](#4-choose-who-makes-your-study-notes). You can record without it and set it up later. |

---

## 2. Starting the app

| Computer | Do this |
|---|---|
| **Windows** | Double-click **`start.bat`**. |
| **Mac** | Double-click **`start.command`**. If macOS says it can't be opened, open **System Settings → Privacy & Security**, scroll down and click **Open Anyway**. (Or run `sh start.sh` in Terminal.) |
| **Linux** | Run `sh start.sh` in a terminal. |

A launcher window opens, serves the app at **http://127.0.0.1:8765**, and opens it in Chrome or Edge. It also tells you whether Ollama is running on this computer. **Leave the launcher window open** while you use the app.

> **Same browser, same address.** Your lectures are saved inside the browser, for that exact address. Always use the same browser, and always `http://127.0.0.1:8765` (not `localhost:8765`).
>
> **Running the launcher again** while the app is already running is fine. It reuses what's running.
>
> **"Lecture Notes is open in another tab":** the app runs in one tab at a time, so two tabs can't overwrite each other's work. Go back to the other tab, or click **Use this tab instead**. The other tab saves, stops any recording, and hands over. If you close the other tab, this one takes over by itself.

### First time only

- **Allow the microphone.** The first time you press record, the browser asks to use your mic. Click **Allow**. If you clicked Block by accident, click the icon at the left end of the address bar, set Microphone to **Allow**, and reload the page.
- **Answer the two setup questions.** The first time you open the app, it asks how lectures should be transcribed and who should write your study notes (the next two sections explain both). Pick one of each and press **Continue**: Settings opens so you can connect your choice and press **Test connection**. **Skip for now** keeps the defaults. You can change both any time in **Settings** (bottom-left).

### Using a copy on the web instead

The app can also be opened from a web address (a copy hosted online) instead of the launcher. It works the same way, with a few differences:

- **Your lectures are kept separately** for each address. Lectures made at `http://127.0.0.1:8765` don't appear in the web copy, and the other way round. To move them, use **Download backup** in one and **Restore from backup** in the other.
- **The page needs internet to open.** Whisper still runs on your computer once its model has downloaded.
- **Cloud services** (Claude, OpenAI, Gemini, OpenRouter, Groq) work with no extra setup.
- **Ollama** only answers pages it has been told to trust. If Generate says *"Because this page is on the web, Ollama must also allow it"*, set `OLLAMA_ORIGINS` to the web copy's address (the message shows it, for example `https://example.github.io`) and restart Ollama:
  - **Windows:** run `setx OLLAMA_ORIGINS "https://example.github.io"` in a terminal, then quit Ollama from its icon by the clock and start it again.
  - **Mac:** run `launchctl setenv OLLAMA_ORIGINS "https://example.github.io"` in Terminal, then quit Ollama from the menu bar and start it again.
  - **Linux:** run `sudo systemctl edit ollama.service`, add `Environment="OLLAMA_ORIGINS=https://example.github.io"` under `[Service]`, then `sudo systemctl restart ollama`.
- **LM Studio** needs **Enable CORS** turned on, as it does for the local app.
- **Allow local network access** if Chrome or Edge asks whether the page may connect to devices on your network. That's how a web page reaches Ollama or LM Studio on your computer.
- **Your own server** must be reached at `127.0.0.1` or `localhost`, or over `https://`. Browsers block a web page from talking to a plain `http://` address elsewhere on your network.

---

## 3. Choose how lectures are transcribed

Open **Settings → Transcription → How lectures are transcribed**.

| | Browser speech service (default) | Whisper on this computer |
|---|---|---|
| **Privacy** | Your browser sends the audio to its speech service (Chrome to Google, Edge to Microsoft). | The audio never leaves your computer. |
| **Internet** | Needed the whole time. | Needed once, to download the model. After that it works offline. |
| **Speed** | Words appear almost instantly. | Lines appear in whole sentences, a few seconds after each pause. |
| **Computer** | Any. | Best with a graphics card. Without one it still works but can fall behind; it catches up after class. |
| **Browser** | Chrome or Edge. | Chrome or Edge recommended. On a Mac, Safari 26 or newer. |

**Whisper model** (Settings → Whisper model). The first time you use a model it downloads once; after that it loads from your computer.

| Model | Download, with a graphics card | Download, without one | Notes |
|---|---|---|---|
| Fastest (tiny) | about 120 MB | about 40 MB | For older laptops. Makes more mistakes. |
| Balanced (base) | about 210 MB | about 80 MB | The default. |
| Most accurate (small) | about 590 MB | about 250 MB | Needs a good computer to keep up live. |

Whisper is also what transcribes **imported recordings** and **Transcribe again**, whichever option you pick for live transcription.

**Language** tells both the browser and Whisper what language the lecture is in, for example `es-ES` for a Spanish class.

**Save each lecture's audio** (on by default) keeps the sound so you can [listen back](#9-listening-back) and use **Transcribe again**. Audio takes roughly 15 MB per hour of lecture. Turn it off if you're short on space.

---

## 4. Choose who makes your study notes

Open **Settings** and pick one under **Study notes → Who makes the study notes**. Each choice remembers its own address, key and model, so you can switch back and forth.

### On your own computer (free, private)

The lecture never leaves your computer. You need a reasonably capable computer: a graphics card with 8 GB or more of memory makes it fast, and without one it still works, just slowly (several minutes or more for a long lecture).

**Ollama** (recommended)
1. Install it from [ollama.com](https://ollama.com) and start it.
2. Download a model. In a terminal, run for example `ollama pull qwen3:8b`. (Smaller and faster: `qwen3:4b`. Bigger and better, if your graphics card has room: `qwen3:14b`.)
3. In Settings choose **Ollama**, press **Test connection**, pick your model, and **Save**.

**LM Studio**
1. Install it from [lmstudio.ai](https://lmstudio.ai) and download a model inside it.
2. Open the **Developer** tab, start the server, and turn on **Enable CORS** in the server settings.
3. In Settings choose **LM Studio**, press **Test connection**, pick your model, and **Save**.

**Other local server:** anything that speaks the OpenAI chat API (llama.cpp's server, vLLM, LocalAI, Jan and others). Enter its address, usually ending in `/v1`.

### Cloud (needs your own API key)

Good if your computer can't run a model. The lecture's transcript and your notes are sent to the company you choose when you press **Generate**. You pay them for what you use. As a rough guide for a 75-minute lecture: tens of cents with Claude Opus (the default), about half that with Claude Sonnet, and a cent or two with Claude Haiku. Other services list their prices on their websites.

| Choice | Get a key at | Default model | Notes |
|---|---|---|---|
| **Claude (Anthropic)** | console.anthropic.com | `claude-opus-5-5` | Pick a cheaper model in the list (for example a Sonnet or Haiku) to spend less. |
| **OpenAI** | platform.openai.com/api-keys | `gpt-5-mini` | |
| **Google Gemini** | aistudio.google.com/apikey | `gemini-flash-latest` | Has a free tier. Google may use free-tier data to improve its products. |
| **OpenRouter** | openrouter.ai/keys | `openrouter/auto` | One key for hundreds of models, some free. `openrouter/auto` picks one for you. |
| **Groq** | console.groq.com/keys | `openai/gpt-oss-120b` | Very fast, with a free tier. Its free tier has low per-minute limits, so long lectures may pause between parts. |

In Settings, choose the service, paste your key, press **Test connection** (it lists the models your key can use), and **Save**.

Your key is saved **only in this browser** and is sent only to that service. Anyone who can use this browser profile can see it, so don't use a shared computer for this.

---

## 5. The screen at a glance

```
┌──────────────┬───────────────────────────────────────────────────────────────┐
│ Lecture Notes│  Lecture title                            Attach slides   ⋯   │
│ + New lecture│  Course   Date                                                │
│ Import…      ├───────────────────────────────────────────────────────────────┤
│ [Search…]    │  ● Start recording   0:00   Listening…   (player after class) │
│              ├───────────────────────────────┬───────────────────────────────┤
│ BIOL 1030    │  0:00 │ today we're covering… │ Notes Cheat sheet Cards Exam…│
│  Lecture 1   │  0:41★│ exam topic            │ [Generate]      Copy  Print   │
│  Lecture 2   │  1:12 │ the krebs cycle…      │  Summary                      │
│ CPSC 1010    │       │                       │  Key points                   │
│  Lecture 1   │ [Type a note…] ★ ?            │  Practice questions …         │
│ Settings     │                               │                               │
└──────────────┴───────────────────────────────┴───────────────────────────────┘
```

- **Left sidebar:** all your lectures grouped by course, plus search and Settings.
- **Top:** the lecture's title, course and date (click any of them to edit), **Attach slides**, and the **⋯** menu with **Export as Markdown**, **Transcribe again from the audio** and **Delete lecture**.
- **Record bar:** the record, pause and stop buttons, plus the timer. After recording, the audio player.
- **Middle:** the transcript, laid out like a page of notes. Times sit in the margin, left of the red line. The lecturer's words are in print, **your own notes are in blue**, and flags are highlighted: **yellow for ★ Important**, **pink for ? Confused**.
- **Right:** your study tools, in tabs: Notes, Cheat sheet, Flashcards, Exam and Ask.

**To make a column wider,** drag the line between the two columns. Double-click the line to go back to the usual widths. (With the keyboard: Tab to the line, then use the arrow keys.)

### On a narrow window or small screen

When the window is narrow (for example snapped to half the screen), the two columns stack. On a phone-sized screen:
- **☰** (top-left) opens the list of lectures, with New lecture, Import, search and Settings.
- A **Transcript / Study** switch under the record bar flips between the two columns.
- **Attach slides** moves into the **⋯** menu.
- Clicking a time like [12:31] in the study notes switches to the transcript at that moment.

---

## 6. During a lecture

### Start

> **Ask before you record.** Many schools and lecturers require permission to record a class, and some share their own recordings. Check your school's policy, and ask the lecturer if you're not sure.

1. Click **+ New lecture**.
2. Type the **course** (for example `BIOL 1030`). Once you've used a course name, it shows up as a suggestion next time, and new lectures default to the last course you used.
3. Change the **title** if you want, for example `Ch. 9 Cellular Respiration`. The date fills itself in.
4. When the professor starts talking, press **● Start recording**.

The transcript appears in the middle column as people speak:
- With the browser speech service, **grey italic text** is what it's still working out. It firms up into normal text a second later.
- With Whisper, lines appear in whole sentences a few seconds after each pause, and a grey *"Transcribing…"* line shows it's working. If the record bar says Whisper is falling behind, keep going: it finishes the backlog after you press Stop.
- Each line has a timestamp showing how far into the lecture it was said.

### Take notes and flag moments

| To do this | Do this | What happens |
|---|---|---|
| Add a note | Type in the box at the bottom and press **Enter** | The note gets the timestamp of when you **started typing**, so it lines up with what the professor was saying. |
| Flag something important | Click **★ Important** or press **Alt + 1** (**Option + 1** on a Mac) | Marks that moment. If there's text in the note box, it goes with the flag. |
| Flag something confusing | Click **? Confused** or press **Alt + 2** (**Option + 2** on a Mac) | Marks that moment. The study notes will include a **clear explanation** of whatever was being said. |
| Delete a note or flag | Point at it and click the **×** at its right end | Removed. |

Tip: the flags are the most useful part. Press **Alt + 2** the second you get lost, and the study notes will explain that exact part later.

### Breaks, stopping and continuing

- **❚❚ Pause** stops listening (for a break, or when the class is doing group work) and **● Resume** picks up where you left off. The timer pauses too.
- **■ Stop** ends the recording. Everything is saved automatically, so there's no save button. (With Whisper, the last sentence or two may appear a few seconds after you stop.)
- **● Record more** adds more to the same lecture, for example after the second half of a two-part class.

### Tips for a good transcript

- **Sit closer to the front** or near a speaker. A laptop's built-in mic is fine, but distance makes it less accurate.
- **Keep the lecture tab open.** Switching to other tabs or apps is fine, but don't close it.
- **Plug the laptop in** for long lectures. The app keeps your screen awake while recording.
- With the browser speech service, if the transcript stops for a moment, the app reconnects by itself. A red message next to the timer tells you what's wrong (offline, no microphone, browser paused it). The app keeps retrying, waiting a little longer each time, and retries immediately when your internet comes back. If a red warning won't go away, press Pause and then Resume.

---

## 7. After the lecture: study notes and more

1. *(Optional)* **Fix mis-heard words.** Once you've stopped recording, click any transcript line to edit it, then press Enter or click away. If a line is just garbage, delete all its text and it disappears.
2. *(Optional)* **Attach the slides** (see [Slides](#slides) below).
3. In the right column, pick a tab and press **Generate**.
4. Wait. The status line shows what's happening:
   - *"Study notes: reading part 3 of 10…"*: long lectures are read in parts.
   - *"(thinking)"*: the model is reasoning before it writes. This is normal.
   - *"… asked us to slow down: waiting 20s"*: a cloud service's rate limit. The app waits and carries on by itself.
   - *"Study notes: writing…"*: the result starts appearing.

   **How long:** from under a minute (cloud services, or a computer with a good graphics card) to 10 minutes or more for a long lecture on a computer without one. Making a second kind (say flashcards after notes) is much faster, because the app remembers what it read until you close the tab, as long as the transcript and model haven't changed.

   You can switch tabs or lectures while it works. Come back and you'll see its progress. The model does one job at a time.

### The tabs

| Tab | What you get |
|---|---|
| **Notes** | **Summary**, **Key points** by topic, **Key terms**, **Things you flagged** (what was said at each ★, an explanation for each ?), **Practice questions** with short answers, and **To do** (readings, assignments, deadlines). |
| **Cheat sheet** | One dense page of the key facts, definitions and formulas, ending with what's likely on the exam. Good for a last review. |
| **Flashcards** | 15–30 question cards. **Click a card** to see its answer, or **Show answers**. **Anki** downloads them for the Anki flashcard app (see below). |
| **Exam** | A practice exam: multiple choice and short answer. The **Answer key** stays folded until you click it. |
| **Ask** | Ask questions about the lecture (see [Ask](#ask) below). |

**Times in brackets**, like **[12:31]**, are links: click one to jump to that moment in the transcript and, if the lecture has audio, hear it.

On each tab you can also:
- **Stop** partway through. What you had before, if anything, is kept.
- **Regenerate** for a fresh version, for example after fixing transcript mistakes or switching models.
- **Copy** to paste into Google Docs, OneNote, Notion and so on.
- **Print / PDF**: prints just that tab with the lecture's title. To get a PDF, choose **Save as PDF** as the printer.

**⋯ → Export as Markdown** (top right) downloads one `.md` file with everything: study notes, cheat sheet, flashcards, exam, your questions and answers, your notes and the full transcript.

**Flashcards in Anki:** press **Anki** to download a `.txt` file. In Anki choose **File → Import**, pick the file, check the deck, and import. Each card is tagged with the course name.

> The AI cleans up obvious speech-recognition mistakes, but it can still get things wrong. Check anything important against your textbook or slides.

### Slides

Click **Attach slides** at the top of a lecture (on a phone-sized screen it's in the **⋯** menu) and pick the slides as a **PDF**. (From PowerPoint or Google Slides, use File → Save/Download as PDF first.) The app reads the text on each slide, and from then on the slides are used when making notes and answering questions: they help with correct names, terms and formulas, and anything that was only on a slide is marked "(slides)".

- The slide name shows at the top; **×** removes it.
- Only the text is used, not pictures or diagrams. A scanned PDF (pictures of pages) has no text, so it can't be used.
- Press **Regenerate** after attaching slides to make notes that use them.

### Ask

The **Ask** tab answers questions about this lecture, like *"What did she say about the Krebs cycle?"* or *"Explain the part I marked confusing."* Click one of the suggested questions to start, or type your own and press Enter.

- Answers point to where it came up, like [12:31]: click to jump there and hear it.
- If the lecture didn't cover it, the answer says so, and any general knowledge is labelled "(background)".
- Follow-up questions work: it remembers the last few questions and answers.
- For long lectures with a local model, it reads the parts of the lecture that best match your question (plus your notes, flags and the study notes), because the whole lecture doesn't fit. Cloud models read everything, except Groq's free tier, which has room for about the first 40 minutes' worth and picks the best-matching parts of longer lectures.
- The questions and answers are saved with the lecture. **Clear chat** removes them.

---

## 8. Importing a recording

Already have a recording (a phone voice memo, a Zoom or Teams recording, a lecture video)?

1. Click **Import a recording…** under **+ New lecture** and pick the file. Most audio and video files work: MP3, M4A, WAV, WebM, OGG, MP4.
2. A new lecture is created, named after the file, and Whisper transcribes it on your computer. Lines appear as they're ready, and the record bar shows how far it has got. The first time, the Whisper model downloads first.
3. When it's done, add notes or flags if you like (type a note; it gets the lecture's current end time), then press **Generate** for study notes.

**■ Stop transcribing** stops partway and keeps what's done so far.

The file is kept in the browser so you can listen back. Very large videos take a lot of space; if the browser can't store the file, it's still transcribed but can't be replayed.

---

## 9. Listening back

When a lecture has saved audio and isn't recording, the record bar shows a player:

```
● Record more  48:10                 ▶ Play  ━━━━━━●━━━━━━━━━  12:31 / 48:10  1×
```

- **Click any timestamp** in the transcript (they turn into links) to hear that moment. It starts a second and a half early, so you catch the start of the sentence.
- The line being played is highlighted and the transcript follows along.
- **▶ Play / ❚❚ Pause**, drag the bar to jump, and pick a speed (0.75× to 2×).

**Transcribe again from the audio** (in the **⋯** menu, top right) makes a new transcript from the saved audio with Whisper, privately on your computer. It's handy if you recorded with the browser speech service and want a cleaner transcript, or after switching to a bigger Whisper model. Your notes and flags stay. The new transcript replaces the old one only when it's finished; if you stop it partway, the old one is kept.

Audio is saved in 5-minute pieces while you record, so a crash or closed tab loses a few seconds at most. If your computer goes to sleep, nothing is recorded until it wakes. Playing from a moment in that gap skips to the next saved sound.

---

## 10. Finding old lectures

- The **sidebar** groups lectures by course, newest first. Click one to open it. A red pulsing dot means it's recording right now.
- **Search** (top of the sidebar) looks through titles, courses, transcripts, your notes, everything in the study tabs, slides, and your questions and answers, across every lecture. Matches are highlighted in light blue in the transcript, and opening a lecture scrolls to the first one.
- To **change a lecture's course**, edit the course box at the top. It moves to that group.
- **⋯ → Delete lecture** (top right) removes a lecture permanently, including its audio. It asks you first. You can't delete a lecture while it's recording, being transcribed, or having its study notes made; stop that first.

---

## 11. Backups (do this every week or two)

Your lectures are saved **inside your browser**, not as files in this folder. **Clearing your browser's browsing data deletes them.** Switching browsers or using a different address (`localhost` instead of `127.0.0.1`) shows an empty list instead; your lectures are still in the old one.

The app reminds you: a note appears at the bottom of the lecture list once you have two lectures and no backup, and again when your last backup is more than two weeks old and you've changed something since. **Later** hides it for a few days. Settings shows when you last backed up.

To back up: **Settings → Download backup** (or **Download backup** in the reminder). This saves a file like `lecture-notes-backup-2026-11-17.json` to your Downloads folder. Move it somewhere safe (a cloud drive, for example). Backups include the transcript, your notes, everything in the study tabs, the slide text, and your questions and answers. They don't include your API keys, and **they don't include audio**: the audio stays in this browser.

To restore: **Settings → Restore from backup…** and pick the file. Restoring is safe: it adds missing lectures and never replaces a newer version with an older one. This is also how you move your lectures to another browser or computer.

---

## 12. Shutting down

Click the **launcher window** and press **Enter**. That stops the app.

If you close the launcher with the **X** instead, the app keeps running in the background until you restart the computer. That's harmless, and the next launch simply reuses it.

---

## 13. Troubleshooting

| Problem | Fix |
|---|---|
| **"This browser has no built-in speech service"** | You're in Firefox, Safari or another browser. Open `http://127.0.0.1:8765` in Chrome or Edge, or switch Settings → Transcription to Whisper. |
| **"Microphone access is blocked"** | Click the icon at the left of the address bar, set Microphone to Allow, and reload. On Windows also check **Settings → Privacy & security → Microphone**; on a Mac, **System Settings → Privacy & Security → Microphone**. |
| **"No microphone found"** | Plug in or unmute your mic and check your sound settings. |
| **Transcript isn't appearing** | The browser speech service needs internet (see [Privacy](#15-privacy)). Check that you're online, then Pause and Resume. Or switch to Whisper, which works offline. |
| **"Downloading the Whisper model…" doesn't finish, or "Whisper needs internet the first time"** | The model downloads once (40 to 590 MB, see [section 3](#3-choose-how-lectures-are-transcribed)). Stay online until it finishes; after that it works offline. |
| **"Whisper is falling behind"** | Your computer is slower than real time with this model. Keep recording; the rest is transcribed after you press Stop. Next time pick the **Fastest** Whisper model. |
| **"Live Whisper could not start" / "Whisper couldn't start in this browser"** | Your audio is still being saved. After class choose **⋯ → Transcribe again from the audio**. Use an up-to-date Chrome or Edge. |
| **Import says "this file's audio couldn't be read"** | The browser can't decode that format. Convert it to MP3 or M4A (many free converters do this), then import again. |
| **Whisper wrote something odd in a quiet moment** | Whisper occasionally invents words during silence or noise. Click the line and fix or delete it. |
| **"The audio for this part is missing"** | That part of the recording wasn't saved (for example the mic stopped). The rest still plays. |
| **"The microphone is busy or failed"** | Another app (Zoom, Teams, a recorder) may be using it. Close it and press record again. |
| **"Couldn't reach Ollama at …"** | Start Ollama (on Windows and Mac it's an app; it shows an icon while running). Check the address in Settings is `http://127.0.0.1:11434`. On a copy of the app hosted on the web, Ollama also has to allow that address: see [Using a copy on the web instead](#using-a-copy-on-the-web-instead). |
| **"Couldn't reach LM Studio at …"** | In LM Studio's Developer tab, start the server and turn on **Enable CORS**. The usual address is `http://127.0.0.1:1234/v1`. |
| **"… rejected the API key"** | The key was mistyped, deleted, or belongs to another service. Copy it again from the service's website into Settings. |
| **"… hit a rate limit or run out of credit"** | The app already waited and retried. Wait a minute and try again, or check your account's credit and limits on the service's website. |
| **"Couldn't reach (cloud service)"** | Check your internet connection. Some school networks block AI services; try another network. |
| **Generate says the model "isn't available"** | The model name in Settings doesn't exist there. Open Settings, press **Test connection**, and choose one from the list. |
| **"This PDF has no selectable text"** | The PDF is pictures of pages (scanned). Ask for the original slides, or export them from PowerPoint/Google Slides as PDF. |
| **"Could not read the slides"** | The message says why. The PDF may be damaged or password-protected. Try saving it again as a PDF from the original program. |
| **Flashcards show as plain text instead of cards** | The model didn't follow the card format. Press Regenerate, or try a different model. |
| **Ask says it can't find something you know was said** | With a local model (or Groq) on a long lecture, it reads only the best-matching parts. Use the words the professor used, or ask a more specific question. |
| **"Claude declined to write notes for this lecture"** | Rare. Press Regenerate, or choose a different model. |
| **"Heads up: the model hit its length limit"** | The notes were saved but may be missing a bit at the end. Press Regenerate, or lower **Chunk size** in Settings. |
| **"The model stopped with an error: …"** | The model crashed partway, often because it ran out of memory on your computer. Your previous notes are kept. Try again, or pick a smaller model. |
| **Study notes are cut off or forget the beginning** | Settings → lower **Chunk size** (for a local model, try `6000` or `5000`), then Regenerate. |
| **Generate is very slow** | On a computer without a graphics card, local models are slow. Pick a smaller model (for example `qwen3:4b`) or use a cloud service. |
| **"Lecture Notes is open in another tab"** | See [Starting the app](#2-starting-the-app). Use the other tab, or click **Use this tab instead**. |
| **Launcher says "Python isn't installed"** | Install Python 3 from python.org (on Windows, tick **Add python.exe to PATH**), then run the launcher again. |
| **Launcher says "The app server didn't start"** | Another program is using port 8765. Restart the computer and try again. (If Lecture Notes itself is already running, the launcher just reuses it.) |
| **My lectures are gone!** | Make sure you're in the **same browser** as before, at exactly `http://127.0.0.1:8765` (not `localhost:8765`). If they really are gone, restore from your latest backup. |

---

## 14. Settings reference

| Setting | What it does |
|---|---|
| **How lectures are transcribed** | Browser speech service, or Whisper on this computer. See [section 3](#3-choose-how-lectures-are-transcribed). A change takes effect from your next recording. |
| **Whisper model** | Fastest, Balanced (default) or Most accurate. Used for live Whisper, imports and Transcribe again. |
| **Language** | The language the lecture is in, for example `es-ES` for a Spanish class. Used by both the browser and Whisper. |
| **Save each lecture's audio** | On by default. Needed to listen back and to transcribe again. |
| **Who makes the study notes** | Ollama, LM Studio, another local server, or a cloud service. See [section 4](#4-choose-who-makes-your-study-notes). Each choice keeps its own address, key, model and chunk size. |
| **Server address** | Local choices only. Defaults: Ollama `http://127.0.0.1:11434`, LM Studio `http://127.0.0.1:1234/v1`. Short forms like `127.0.0.1:11434` are filled in for you. |
| **API key** | Required for cloud services; usually blank for local ones. Saved only in this browser. |
| **Model** | Which model writes the notes. **Test connection** lists the choices. |
| **Chunk size** | How much transcript the model reads at a time (at least 2000). Defaults: 8000 for local models, 60000 for most cloud services, 20000 for Groq. Lower it if notes get cut off. |
| **Light or dark** | **Match this computer** (the default) follows your computer's light or dark setting. **Light** or **Dark** keeps that look whatever the computer uses. The page changes as you click, so you can try each; it's kept only when you press Save. |
| **Version** | The app's version number is shown at the bottom left of Settings. Mention it if you report a problem. |
| **Download backup / Restore** | See [Backups](#11-backups-do-this-every-week-or-two). |

Press **Save** (or **Enter** in any field) to keep your changes. **Cancel** or **Esc** throws them away.

With Ollama, the app tells it how much it needs to read on every request, so long lectures aren't cut off, however Ollama was started.

**Setup links.** Adding `?provider=…&server=…&model=…` to the app's address fills in Settings, which is handy for sharing a setup with classmates. For example `http://127.0.0.1:8765/?provider=ollama&server=127.0.0.1:11434&model=qwen3:8b`. `provider` is one of `ollama`, `lmstudio`, `custom`, `anthropic`, `openai`, `gemini`, `openrouter`, `groq`. `model` is only used if no model was picked yet. API keys are never accepted from a link, and the app asks you before a link changes anything. Only accept links from people you trust: with a different server address, your lectures are sent to that server.

---

## 15. Privacy

- **Transcription**:
  - With the **browser speech service**, **Chrome sends the audio to Google, and Edge sends it to Microsoft.** That's why it needs internet.
  - With **Whisper**, the audio is transcribed on your computer and goes nowhere. The Whisper program comes with the app. The first time you use a Whisper model, it downloads from Hugging Face; only the download request goes out, never your audio.
- **Study notes**:
  - With **Ollama, LM Studio or another local server**, they're made on your own computer (or the server you entered). The lecture doesn't go anywhere else.
  - With a **cloud service**, the transcript, your notes, the slide text and your questions are sent to that company when you press Generate or Ask, under its privacy terms.
- **Slides** are read on your computer by the PDF reader that comes with the app; your PDF isn't uploaded anywhere.
- **Your lectures, audio and API keys** are stored only in your browser on this computer. Nothing is sent to the makers of this app.
- **Recording other people:** a lecture recording can include classmates' questions as well as the lecturer. Get permission where your school requires it, and don't share recordings or transcripts without it.

---

## 16. What's in this folder

| File | What it is |
|---|---|
| `start.bat` | **Windows: double-click this to start.** |
| `start.command` | **Mac: double-click this to start.** |
| `start.sh` | Mac/Linux launcher (`sh start.sh`). |
| `start.ps1` | The Windows launcher script that `start.bat` runs. |
| `serve.py` | The tiny web server the launchers run. It serves only the app's own files, only to this computer. |
| `index.html` | The app's page. Don't open it directly; always use a launcher. |
| `app.js`, `theme.js`, `whisper-worker.js`, `tap-worklet.js` | The app's code. |
| `vendor/` | Libraries the app uses, bundled so nothing is loaded from other websites: Whisper's engine (Transformers.js and ONNX Runtime) and the PDF reader (pdf.js). About 29 MB, mostly Whisper's engine. |
| `THIRD-PARTY-NOTICES.md` | Who made the bundled libraries, and their licenses. |
| `README.md` | What the app is, for people finding it online. |
| `HOW TO USE.md` | This guide. |
| `LICENSE` | The open-source license (MIT). |
| `frontend/` | The new look, which works with your real lectures. See [Trying the new look](#trying-the-new-look) below. |

---

### Quick reference card

| | |
|---|---|
| Start the app | `start.bat` (Windows), `start.command` (Mac), `sh start.sh` (Linux) |
| Choose who makes notes | **Settings → Who makes the study notes** |
| New lecture | **+ New lecture**, set course, **● Start recording** |
| Transcribe a file | **Import a recording…** |
| Hear a moment again | Click its timestamp |
| Wider column | Drag the line between the columns |
| Add a note | Type, then **Enter** |
| Important | **Alt + 1** (Mac: **Option + 1**) |
| Confused | **Alt + 2** (Mac: **Option + 2**) |
| Break | **❚❚ Pause** / **● Resume** |
| End | **■ Stop** |
| Study notes, cheat sheet, flashcards, exam | Pick a tab, **Generate** |
| Use the slides | **Attach slides** (PDF), then Regenerate |
| Ask a question | **Ask** tab |
| Flashcards to Anki | Flashcards tab → **Anki** |
| Save a copy | **⋯ → Export as Markdown**, **Copy**, or **Print / PDF** |
| Back up | **Settings → Download backup** |
| Quit | Press **Enter** in the launcher window |

### Trying the new look

The new look records, transcribes, saves and plays back the same lectures as the app you know. It has to be built once, which needs [Node.js](https://nodejs.org) 22 or newer: open a terminal in the `frontend` folder, run `npm install`, then `npm run build`. Start the app as usual and open **http://127.0.0.1:8765/new/**.

- **What it does:** recording with the browser's speech service or live Whisper (whichever you chose in Settings), pause and resume, saved audio, playback at up to 2x, search, courses, and your study notes sorted into tabs. You can also click a sentence to highlight it.
- **Bookmarks** are saved as Important marks, so your study notes pay attention to them. Notes and Confusing marks you made in the full app show up under Saved moments.
- **Still in the full app:** setup and Settings, making study notes, flashcards, practice exams, asking questions, importing, slides, transcribing again, printing, exporting, deleting lectures, dark mode and backups. **Open the full app** at the bottom left takes you there with the same lecture open.
- **After a crash or an accidental reload,** open the lecture and press **Record** to carry on in it. New lines go after the old ones.
- Only one of the two can be open at a time, like two tabs of the app. **Use this tab instead** switches.
- To look around with sample lectures, add `?demo` to the address. Nothing you do there is saved.
