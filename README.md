<div align="center">

<img src="resources/icon.png" width="96" alt="Hollo">

# Hollo

**A personal AI companion that lives on your computer.**
Talk to it, let it learn what matters to you, and extend it with plugins.

macOS · Windows · your phone, privately over your own network

**[Download for Mac](https://github.com/frenkelsergei-blip/hollo/releases/latest) · [Download for Windows](https://github.com/frenkelsergei-blip/hollo/releases/latest)**

[User guide](docs/USER_GUIDE.md) · [Writing plugins](docs/PLUGINS.md) · [Contributing](CONTRIBUTING.md) · [Website](https://frenkelsergei-blip.github.io/hollo/)

<br>

<img src="docs/images/themes/ember/desk-today-light.jpg" width="860" alt="Hollo by day: the chat with the companion on the left, the Today dashboard on the right">

</div>

---

## Start here

1. **Download** the [Mac or Windows installer](https://github.com/frenkelsergei-blip/hollo/releases/latest).
   Check the [requirements](#requirements) first.
2. **Open it.** The installers aren't signed yet, so your computer warns you the first time.
   - Mac: open **System Settings → Privacy & Security** and press **Open Anyway**.
   - Windows: press **More info → Run anyway**.

   A Mac may ask again after you install a new version. Same step: **Open Anyway**.
3. **Give it a model.** The free and private way is [LM Studio](https://lmstudio.ai): install it,
   download a small chat model, and Hollo finds it. Or paste a cloud key during setup.

Then try: *"Remind me to call Dana tomorrow at 10"*. Hollo works in English and Hebrew.

## Requirements

| Your computer | Supported? |
|---|---|
| Mac with Apple silicon (M1 or newer), macOS 13 or later | ✓ Installer |
| Windows 10 or 11, 64-bit | ✓ Installer. [WhatsApp and Apple's apps are Mac only](#platforms) |
| Mac with an Intel processor | No installer. You can [run it from source](#getting-started) |
| Linux | No installer. You can [run it from source](#getting-started); most features work |

You also need an AI model: one on your computer (free, through LM Studio or Ollama; a computer with
more memory runs better models) or a cloud key. Voice features are optional one-time downloads.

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
| **Helpers, reminders and routines** | Helpers are little assistants with a name, a job and a character of their own that keep working in the background and report to Hollo. A watch ("tell me when…") stays quiet until something happens, then tells you once. Reminders and routines run on a schedule. |
| **Inbox** | Who is waiting for your reply on WhatsApp or Telegram, what came up in the groups you follow, and the files people sent you, saved to a folder chat by chat. Read on your computer by local models only. |
| **Your own apps** | Your own records with a ready-made screen: a training log, a reading list. Ask for one in chat, then just tell Hollo what to add and ask it about them later. |
| **Your models, your rules** | LM Studio and Ollama on your computer; Claude, OpenAI, Gemini and OpenRouter in the cloud, by API key or through their command-line tools. Routing picks a model per kind of request, and a privacy guard keeps anything sensitive on local models. |
| **Voice** | Hands-free calls with turn-taking and barge-in. An offline "Hey Hollo" wake word. Free speech recognition on your own computer (Whisper), any OpenAI-compatible speech server, or cloud recognition. A free local English voice (Kokoro) with its own voice for each character, plus voices from your system, Azure, Edge, Gemini or ElevenLabs. Hebrew and English. |
| **A Brain you can read** | Facts from your conversations, projects from your code folder, and imports from ChatGPT or notes, written as linked Markdown pages (Obsidian-friendly), and shown as a 3D graph you can explore. |
| **Usage** | Every call to every model, local and cloud: tokens, answer time, cost and what ran on your computer. Only numbers are kept, never what you asked. |
| **Updates you can undo** | Hollo updates itself from GitHub Releases, backs up your settings first, and can go back to the version before. |
| **On your phone** | Hollo serves its own interface to your phone over Wi-Fi or [Tailscale](https://tailscale.com), paired with a PIN. Nothing is opened to the internet. |
| **Apps** | Inbox (your WhatsApp and Telegram in one place: who is waiting for your reply, and the files people sent you), Projects and coding jobs (hand a task to Claude Code or Codex on a new branch), Meetings (record a meeting or call, transcribe it locally with Whisper, get notes and action items), Computer apps, a Gallery of free apps to add (Hacker News, Wikipedia, more from the community), plus your own, all in **More → Apps**. **Make an app** asks three questions; the AI on your computer writes simple plugins and a coding agent builds ones with a screen of their own, with a review before anything is installed. |
| **MCP** | Connect any Model Context Protocol server (stdio or HTTP) and its tools become actions Hollo can use, each with your OK. |
| **Characters you make** | Pick a companion or describe a new one ("a sleepy teal fox with a warm scarf"), then dress it: shirts with your own words or logo, caps, glasses, scarves. Helpers get faces of their own. |
| **Day, night and weather** | Two palettes, Ember by day and Lantern by night, with adjustable colours. When it rains, snows, blows or bakes outside, a little of it shows around your companion. |

<div align="center">
<img src="docs/images/themes/ember/phone-home-light.jpg" width="260" alt="Hollo on the phone by day">
&nbsp;&nbsp;
<img src="docs/images/themes/ember/phone-home-dark.jpg" width="260" alt="Hollo on the phone by night">
</div>

## Getting started

**Install it** with the three steps in [Start here](#start-here). Hollo updates itself after that.

**Or run it from source**: you need [Node.js](https://nodejs.org) 20 or newer and git.

```bash
git clone https://github.com/frenkelsergei-blip/hollo.git
cd hollo
npm install
npm start
```

On first launch a six-step setup (about two minutes) asks your name and city and what to call the
companion, finds a model and asks it a real question to show it works, lets you pick the chats it may
read, the holidays you keep, and a voice. You can change models later in **Settings → AI models**.

| Command | What it does |
|---|---|
| `npm start` | Build and run the app |
| `npm run dev` | Development mode with hot reload |
| `npm run dist:mac` / `npm run dist:win` | Build an installer (DMG or NSIS) into `release/` |
| `npm run test:model-routing` | Routing, Brain, plugins and settings tests |
| `npm run test:coding` | Coding jobs, Telegram line, deep research, watches, helpers, pictures and usage tests |
| `npm run test:help` | Help center, app sites and records tests |
| `npm run test:voice` / `npm run test:meetings` / `npm run test:update` | Local voice and wake word, Meetings, and app update tests |
| `npm run test:characters` / `npm run test:tab-bar` / `npm run test:weather` | Characters, the tab bar, and weather scenes |
| `npm run typecheck` | TypeScript for the app and the interface |

CI runs the type check, every test and a build on both Windows and macOS for every pull request.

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
| Speech recognition on your computer (Whisper) | ✓ (faster on Apple silicon) | ✓ |
| Calendar, Reminders, Notes, Contacts, Mail ("Mac apps") | ✓ | – |
| WhatsApp chats and files for Inbox (read from WhatsApp Desktop) | ✓ | – (Telegram works) |
| Forward WhatsApp messages to your own WhatsApp line ([setup](docs/WHATSAPP_LINE.md)) | ✓ | ✓ |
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

Anyone can open an issue or a pull request: fork the repository, make the change on a branch, and
open a pull request to `main`. Only maintainers merge, and only after the checks pass on Windows and
macOS and a review. Plugins you made can be shared without changing the app.
[CONTRIBUTING.md](CONTRIBUTING.md) explains both, and what makes a pull request easy to accept. Security problems go to [SECURITY.md](SECURITY.md), not to an issue.

## License

The code is under the [MIT license](LICENSE). The Hollo characters are not: all rights to them are
reserved, and [LICENSE-CHARACTERS.md](LICENSE-CHARACTERS.md) says what you may do with them. The bundled fonts (Fraunces, Inter and others) are under the SIL Open Font License.
The local voice and wake word use sherpa-onnx, whose native library includes eSpeak NG (GPL-3.0-or-later).
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
