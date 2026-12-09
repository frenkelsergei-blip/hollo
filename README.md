<div align="center">

<img src="resources/icon.png" width="96" alt="Hollo">

# Hollo

**A personal AI companion that lives on your computer.**
Talk to it, let it learn what matters to you, and extend it with plugins.

macOS · Windows · your phone, privately over your own network

[User guide](docs/USER_GUIDE.md) · [Writing plugins](docs/PLUGINS.md) · [Website](https://frenkelsergei-blip.github.io/hollo/)

<br>

<img src="docs/images/themes/ember/desk-today-light.jpg" width="860" alt="Hollo by day: the chat with the companion on the left, the Today dashboard on the right">

</div>

---

## What it is

Hollo is a desktop app with a small, friendly companion next to the chat. You talk to it (by
voice or text), and it answers with the AI models you choose: local ones on your own computer,
cloud ones, or both. Over time it builds a private **Brain**, a set of plain Markdown pages about
your people, projects and preferences, kept in a folder you own.

Everything beyond the core is a **plugin** you can turn on or off, and a plugin whose source isn't
connected stays out of sight.

<div align="center">
<img src="docs/images/companions.png" width="860" alt="The seven companions: Hollo, Moss, Nori, Pixel, Plum, Professor and Zip">
<br><sub>Pick a companion and dress it: shape, colour, ears, glasses, hats.</sub>
</div>

## Highlights

| | |
|---|---|
| **A companion, not a window full of tabs** | The chat is always there. Today, Discover, Routines and everything else open beside it as a panel (or a sheet on the phone), and the companion comments on what is shown. Make the panel wide or full screen when you need room; the chat folds into a rail. |
| **One calendar, with holidays** | Your own events in Hollo, copied to Google, Microsoft 365 or your computer's calendar if you like, next to every connected calendar and app. Holidays of the traditions you pick (Jewish, Christian, Muslim, Lunar New Year, Hindu, Sikh, Buddhist, Persian and more), worked out offline in English and Hebrew, each with its own icon, and a word in chat the day before. |
| **Pictures and files in chat** | Attach, paste or drop a picture, PDF, Excel, Word or CSV file and ask about it. Read by a model on your computer first, the cloud only when none can. |
| **Helpers, Routines and Watches** | Helpers are little assistants with a name, a job and a character of their own that keep working in the background and report to Hollo. Routines run on a schedule; Watches stay quiet until something happens, then tell you once. |
| **Your own apps** | Your own records with a ready-made screen: a training log, a reading list. Ask for one in chat, then just tell Hollo what to add and ask it about them later. |
| **Your models, your rules** | LM Studio and Ollama on your computer; Claude, OpenAI, Gemini and OpenRouter in the cloud, by API key or through their command-line tools. Routing picks a model per kind of request, and a privacy guard keeps anything sensitive on local models. |
| **Voice** | Hands-free calls with turn-taking and barge-in. An offline "Hey Hollo" wake word. Local Whisper on Apple Silicon, any OpenAI-compatible speech server, or cloud recognition. A free local English voice (Kokoro) with its own voice for each character, plus voices from your system, Azure, Edge, OpenAI, Gemini or ElevenLabs. Hebrew and English. |
| **A Brain you can read** | Facts from your conversations, projects from your code folder, and imports from ChatGPT or notes, written as linked Markdown pages (Obsidian-friendly), and shown as a 3D graph you can explore. |
| **Usage** | Every call to every model, local and cloud: tokens, answer time, cost and what ran on your computer. Only numbers are kept, never what you asked. |
| **Updates you can undo** | Hollo updates itself from GitHub Releases, backs up your settings first, and can go back to the version before. |
| **On your phone** | Hollo serves its own interface to your phone over Wi-Fi or [Tailscale](https://tailscale.com), paired with a PIN. Nothing is opened to the internet. |
| **Apps** | Inbox (your WhatsApp and Telegram in one place: who is waiting for your reply, and the files people sent you), Projects and coding jobs (hand a task to Claude Code or Codex on a new branch), Meetings (record a meeting or call, transcribe it locally with Whisper, get notes and action items), Computer apps, a Gallery of free apps to add (Hacker News, Wikipedia, more from the community), plus your own, all in **More → Apps**. **Make an app** asks three questions; the AI on your computer writes simple plugins and a coding agent builds ones with a screen of their own, with a review before anything is installed. |
| **MCP** | Connect any Model Context Protocol server (stdio or HTTP) and its tools become actions Hollo can use, each with your OK. |
| **Day and night** | Two palettes, Ember by day and Lantern by night, with adjustable colours. |

<div align="center">
<img src="docs/images/themes/ember/phone-home-light.jpg" width="260" alt="Hollo on the phone by day">
&nbsp;&nbsp;
<img src="docs/images/themes/ember/phone-home-dark.jpg" width="260" alt="Hollo on the phone by night">
</div>

## Getting started

You need [Node.js](https://nodejs.org) 20 or newer and git.

```bash
git clone https://github.com/frenkelsergei-blip/hollo.git
cd hollo
npm install
npm start
```

On first launch a short setup asks for your name and city, the companion's name and look, the
apps it may read, plugins, which AI to use and a voice, and lets you try "Hey <name>" on the spot. The quickest start is [LM Studio](https://lmstudio.ai) with a small chat model loaded: free,
private and offline. Cloud keys can be added later in **Settings → AI models**.

| Command | What it does |
|---|---|
| `npm start` | Build and run the app |
| `npm run dev` | Development mode with hot reload |
| `npm run dist:mac` / `npm run dist:win` | Build an installer (DMG or NSIS) into `release/` |
| `npm run test:model-routing` | Routing, Brain, plugins and settings tests |
| `npm run test:coding` | Coding jobs, Telegram line, deep research, watches, helpers, pictures and usage tests |
| `npm run test:help` | Help center, app sites and records tests |
| `npm run test:voice` / `npm run test:meetings` / `npm run test:update` | Local voice and wake word, Meetings, and app update tests |

### Platforms

Hollo runs on **macOS 13 (Ventura) or later** and **64-bit Windows 10/11** (Linux works for most features). A few things depend on
the operating system and are hidden where they can't work:

| Feature | macOS | Windows |
|---|---|---|
| Chat, Brain, plugins, MCP, phone access, coding jobs, helpers, apps | ✓ | ✓ |
| Pictures and files in chat, Usage | ✓ | ✓ |
| "Hey Hollo" wake word, local English voice (Kokoro) | ✓ | ✓ |
| Meetings: the call's own sound | macOS 13+ (asks for Screen & System Audio Recording once) | ✓ |
| Updates | Downloads the new DMG for you to drag in (unless the build is signed) | Installs in the background, on quit |
| Local Whisper speech recognition (MLX) | Apple Silicon | Use a speech server or cloud recognition |
| Calendar, Reminders, Notes, Contacts, Mail ("Mac apps") | ✓ | – |
| WhatsApp messages for Needs you (read from WhatsApp Desktop) | ✓ | – (Telegram works) |
| Open apps, timers, file search, system status | ✓ | ✓ |

## Privacy

- Your data stays in your user folder: settings, chats and keys in the app's data folder, the
  Brain in a folder you choose, plugins in `~/.hollo`.
- Keys and sign-ins are sealed with the system keychain on your computer. The phone can add a key
  but never reads one back.
- Private messages (WhatsApp, Telegram), and mail, files, notes, contacts and meeting notes that
  Hollo reads for an answer, are answered by **local models only**. After that, the rest of the
  conversation stays local too.
- **Sending, deleting and anything that can't be undone always waits for your OK**, and so does
  everything else when the request came from the phone or after Hollo read text someone else
  wrote (a web page, an email, a message, a file). Other everyday actions (a timer, a calendar
  entry, a light) follow Settings → Permissions, where you can make any of them ask first.
- Hollo never opens programs or scripts for you; it shows them in Finder / File Explorer.
- No telemetry. Besides the services you connect, Hollo uses a few public services for public
  information, and sends them only the question: weather (Open-Meteo, and an IP-based location
  lookup if you haven't set a city), web search (DuckDuckGo, Wikipedia, and Jina Reader for pages
  that need a browser), news feeds you choose, sports, currency and crypto prices, and parcel
  tracking (Cainiao) when you ask about a package. The full list is in
  [docs/PRIVACY.md](docs/PRIVACY.md).
- Found a security problem? See [SECURITY.md](SECURITY.md).

## Extending Hollo

- **Plugins** are a `plugin.json` in `~/.hollo/plugins`: Discover topics, HTTP actions on up to
  four sites, records of their own, and a sandboxed screen of their own, limited to what
  they declare. Or let **Make your own** write one for you. See [docs/PLUGINS.md](docs/PLUGINS.md) and the
  [example](docs/examples/plugins/hacker-news/plugin.json).
- **MCP servers** are added in Connections.
- **Extensions** are for features that ship inside your own build (their own screens, widgets and
  background work). They live in `electron/personal/` and `src/personal/`, which are ignored by git,
  so a fork can keep private features next to the public code. See
  [Extensions](docs/PLUGINS.md#extensions-for-your-own-build).

## How it is built

Electron and TypeScript in the main process (`electron/`): the model router, connectors, MCP
bridge, Brain, voice and the phone server. React, Vite and Three.js for the interface (`src/`).
The companion is a real-time 3D character, and its portraits are rendered from the same model.

```
electron/
  engine/        model routing, Brain, plugins, coding jobs, automations
  connectors/    built-in connectors and the MCP bridge
  voice/         speech recognition and text to speech
  remote/        the phone server (PIN pairing, Tailscale HTTPS)
src/
  components/    companion, chat, panels, settings
docs/            user guide, plugin guide, and the website (index.html)
```

The website is a single static page: on GitHub, turn on Pages for the `main` branch and the
`/docs` folder. It is served at https://frenkelsergei-blip.github.io/hollo/.

## Contributing

Issues and pull requests are welcome. Please run both test commands and `npx tsc --noEmit` before
opening a pull request, and keep personal data out of fixtures and screenshots.

## License

[MIT](LICENSE). The bundled fonts (Fraunces, Inter and others) are under the SIL Open Font License.
The local voice and wake word use sherpa-onnx, whose native library includes eSpeak NG (GPL-3.0-or-later).
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
