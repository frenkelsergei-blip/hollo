# Hollo user guide

This guide walks through Hollo from the first launch to the phone, plugins and settings. Hollo
works on macOS and Windows. Where something differs between them, the guide says so.

**Contents**

1. [Install and first launch](#1-install-and-first-launch)
2. [Choosing your AI](#2-choosing-your-ai)
3. [The home screen](#3-the-home-screen)
4. [Talking to Hollo](#4-talking-to-hollo)
5. [Voice](#5-voice)
6. [The Brain](#6-the-brain)
7. [Today, Discover and Routines](#7-today-discover-and-routines)
8. [Apps](#8-apps)
9. [Connections and MCP](#9-connections-and-mcp)
10. [Hollo on your phone (Wi-Fi and Tailscale)](#10-hollo-on-your-phone)
11. [Telegram: a private line to Hollo](#11-telegram-a-private-line-to-hollo)
12. [Settings, section by section](#12-settings-section-by-section)
13. [Your data and privacy](#13-your-data-and-privacy)
14. [Troubleshooting](#14-troubleshooting)

---

## 1. Install and first launch

**From source** (Node.js 20 or newer):

```bash
git clone https://github.com/frenkelsergei-blip/hollo.git
cd hollo
npm install
npm start
```

**From an installer**: download the DMG (macOS 13 or later, Apple silicon) or the Setup .exe
(64-bit Windows 10 or 11) from [Releases](https://github.com/frenkelsergei-blip/hollo/releases), or
use the buttons on the [website](https://frenkelsergei-blip.github.io/hollo/#start). To make one yourself, run
`npm run dist:mac` (a DMG) or `npm run dist:win` (an NSIS installer). It is written to `release/`.

**The first time you open it**, your computer warns you, because the installers aren't signed yet.
On a Mac, open **System Settings → Privacy & Security** and press **Open Anyway**. On Windows, press
**More info → Run anyway**.

**Something not working?** **Help → Report a problem** opens a GitHub issue with your version filled
in. Nothing is sent until you press Submit.

**Updates.** An installed Hollo checks its GitHub releases every few hours (Settings → About & updates,
on the computer only). You can turn automatic updates off, choose **Stable** or **Beta**, press
**Check now**, and read **What's new** before you update.
On Windows it downloads in the background and installs when you quit. On a Mac copy that is not
signed by Apple, macOS doesn't let an app replace itself, so Hollo downloads the new DMG, checks it
and opens it for you to drag to Applications. If macOS blocks the new version when you open it,
go to **System Settings → Privacy & Security** and press **Open Anyway**. Your settings are copied to a backup before every
update, and **Go back** reinstalls the version before, with the settings you had then. If a new
version fails to start twice in a row, Hollo offers to go back by itself. A copy run from source
updates with `git pull`, `npm install` and `npm start`.

While Hollo starts, a short loading screen in your palette's colours shows what it is getting
ready. The first launch then opens a short setup of six steps (about two minutes). Your companion
stands on the left and reacts to your choices, and **Back** is always there:

1. **Welcome**: what Hollo does and that it runs on this computer.
2. **About you**: what to call you, what you call the companion (the app is always Hollo, but the
   character can have any name; it is also the wake phrase, "Hey" plus the name), your city (for
   greetings, weather and anything "near me"), and how Hollo addresses you in Hebrew.
3. **Your model**: Hollo checks the models it finds (LM Studio, Ollama) or takes a cloud key, then asks
   the model a real question and tells you whether it works. Then pick how it chooses between them:
   Balanced, Local first, Local only, Cloud only or Best quality (next section).
4. **Your chats**: WhatsApp (macOS) or Telegram chats you pick, read on this computer, and
   notifications. You can change this any time in Settings → Privacy → Messages privacy.
5. **Holidays**: the traditions whose holidays show in your calendar (see [Calendar](#7-today-calendar-discover-and-routines)).
6. **Your voice**: the language and a voice, with a preview.

Everything else (the character and its clothes, "Hey <name>", the natural English voice, plugins)
waits in Settings and the app until you want it. If a message fails, the chat says why, with a
**Connect a model** button when no model could answer.

Hollo then stays in the menu bar (macOS) or the system tray (Windows). Closing the window hides it;
quit from the tray icon. **Cmd+Shift+Space** (macOS) or **Ctrl+Shift+Space** (Windows) opens the
small floating widget from anywhere.

## 2. Choosing your AI

Hollo works with local and cloud models, and you can mix them. Set them up in
**Settings → AI models**.

| Kind | Options | Good for |
|---|---|---|
| **Local** | [LM Studio](https://lmstudio.ai), [Ollama](https://ollama.com) | Free, private, offline. Private messages always go here. |
| **Cloud, by key** | Anthropic (Claude), OpenAI, Google Gemini, OpenRouter (including its free models) | Harder questions, longer answers |
| **Cloud, by command-line tool** | Claude Code (`claude`), Codex (`codex`), Gemini CLI | Uses your existing subscription; also runs coding jobs |

The simplest private start: install LM Studio, download a chat model (a 4 to 12 billion parameter
model runs well on most recent computers), load it, and Hollo finds it on its default port.
Settings → This computer shows whether LM Studio and Ollama are running, and can start LM Studio.

**Routing** (Settings → Routing) decides which model answers which kind of request: quick chat,
coding, research, home and family, messaging, automations, creative work. Each kind has a first
choice and fallbacks, and a switch that allows or forbids the cloud for it. The route simulator
shows which model a sample request would go to.

**Model mode**, at the top of the chat, overrides routing for the moment: **Auto**, **Local only**
or **Cloud only**. Local only is the switch to flip when you want nothing to leave the computer.

The **privacy guard** checks every request before it is sent. If it finds a key, password, token
or other secret, the request is answered locally, whatever the mode.

**Usage** (More → Usage) shows how you use all of this: every call to every model, local and cloud,
by day, week or month, in four tabs (**Overview**, **Sources**, **Features**, **Routing**). You see calls, tokens in and out, the average answer time, what you paid,
how much ran on this computer (and roughly what that saved), which features use which models,
the most common routes, and how often the router retried, escalated or fell back. Costs use list
prices: local and free models count as $0, and Claude Code, Codex and Gemini CLI runs are paid by
your plan (shown as what the API would have cost). The log keeps only the model, feature, tokens,
time and cost, never what you asked or the answer, and stays on this computer. **Export CSV**
downloads every call.

## 3. The home screen

The chat is always on screen, with your companion beside the input. Everything else opens as a
**panel** next to the chat (on the phone, as a sheet from the bottom):

- **Today**: your dashboard.
- **Discover**: news, videos, posts and podcasts on your topics.
- **Routines**: what runs on its own, in two places: **Helpers** (with your watches) and
  **Reminders & routines**.
- **More**: always the same short list: Apps (every app you have, such as Inbox, Projects,
  Meetings or the ones you built, and the Gallery), Calendar, Chats, Memory, Connections, Usage,
  This Mac / This PC, Help and Settings.

**Tabs on top.** Next to the fixed tabs, apps you pin (Apps → ··· → Pin to the tabs) get a tab of their
own. The computer shows up to 7 tabs and the phone up to 5, More included; Settings → Privacy → Features →
**Tabs on top** lowers either number. On the phone a long name is shortened rather than pushed into
More.

**Panel width** (computer). A panel opens beside the chat. The dots at its top switch between
**Beside the chat**, **Wide** and **Full**, and the arrows on either side step narrower or wider.
You can also drag the grab bar on the panel's left edge (it snaps to the nearest width), or
double-click it to switch. In Full, the chat folds into a thin rail on the left with your
companion, a **Chat** button and a dot when a new answer arrives: press the companion or Chat to
bring the chat back. Hollo remembers Beside the chat or Wide; Full is for the moment.

**Help** (More → Help) lists everything Hollo can do with what each feature still needs, every
plugin and connection with its status and how to connect it, and the ready-made plugins you can
install. Its **Ask Hollo how** box answers questions from this guide and the plugin guide, knows
what you have set up, and offers buttons to open the right screen or install a plugin. **Build a
plugin** turns a sentence into a plugin: the AI on your computer writes a plugin file, or a coding
agent (Claude Code, Codex) builds one in `~/.hollo/plugin-workshop`, on its own branch, as a plugin
file or a small MCP server. Either way you review it before anything is installed.

Press **Everything** (or swipe up on the phone) to open the panel; on the phone, drag the sheet's
bar to make it taller or close it. The companion notices what you
open and sometimes has something to say about it. Settings → Privacy → Features chooses which screens show
(see [Features and permissions](#features-and-permissions)).

## 4. Talking to Hollo

Type or talk. Some things it can do in chat:

- **Ask anything**: it answers with the model routing picks, and says when it used the web.
- **Act**: open an app, set a timer, add a reminder, send an email, run a Shortcut, control a smart
  home through Home Assistant. Anything that changes something comes as a **card** with what will
  happen; nothing runs until you press OK.
- **Remember**: "remember that I'm allergic to peanuts". Facts you share also go to the Brain on
  their own (you can turn that off).
- **Deep research**: say "deep research" or "dig into" for a sourced answer.
  Hollo hands the question to Claude Code with web search and page reading (read-only, with a small
  budget cap). It needs the `claude` command-line tool, and is never used in Local only mode or
  for private conversations.
- **Coding jobs** (with the Projects plugin): "add a dark mode toggle in my-app with Claude Code".
  See [Apps](#8-apps).
- **Pictures and files**: press the paperclip next to the microphone, paste a picture, or drop
  pictures and files on the chat, then ask about them ("what's wrong with this plant?", "total the
  second column"). Pictures go to a model on this computer that can see (a vision model in LM
  Studio or Ollama, for example Gemma or Qwen-VL) and only to a cloud model (Gemini, Claude,
  OpenAI, OpenRouter) when there is none and the chat isn't private or Local only. Files (PDF,
  Excel .xlsx, Word .docx, CSV, text, Markdown and more) are read into text on this computer and
  answered the same way, local first. The answer says where it was read ("Picture read on this
  computer" or "sent to the cloud") and by which model, and you can ask follow-up questions about
  the same picture or file. On the phone, the paperclip offers the camera and the photo library.
- **Your files**: "find the rental contract", "the PDF from the bank last month", "my screenshots
  from today", "איפה שמרתי את הקבלה של הביטוח?". Hollo searches your home folder by file name and
  by the words inside documents (Spotlight on a Mac, Windows Search on Windows), newest first, and
  shows the name, folder and date of each. Then "read it" (PDF, Word, Excel/CSV, text: read on this
  computer and answered by a local model only), "open it", or "show it in Finder / File Explorer".
  Hidden folders, app data and code dependencies are never searched or read.
- **Look after the computer**: "how much space do I have left?", "what can I clean?", "which apps
  haven't I opened in months?". The same is on **More → This Mac** (or **This PC** on Windows): free
  space, which folders take it, big files, installed apps, and what can be cleared (old downloads,
  installers, app caches or temporary files, the Trash / Recycle Bin). Each delete asks first, on a
  card in chat or with "Sure?" on the button, and files go to the Trash / Recycle Bin, where you can
  still put them back; only emptying it removes them for good. On a Mac you can move an app to the
  Trash; on Windows Hollo opens Settings → Installed apps for you. Each system shows only its own
  tools.

**Suggestions** appear as chips above the input: what came up in your chats, events to add to the
calendar, replies you owe. Each chip says what, when and where it came from; tap it to see the full
card before anything happens. While you are in the middle of a conversation Hollo only suggests
things related to it, and nothing that has already passed or is already on your calendar.

You decide how much: the small **level button** in the text field (and Settings → **Suggestions**)
has **Off**, **Only important** (people waiting, today's plans), **Balanced** and **Lots** (ideas too:
deals, posts). The **…** on a suggestion works like hiding a post: **More like this**, **Remind me
later**, **Fewer like this**, **Nothing from** that chat or channel, **Stop these**, and **Why this?**.
Hollo says back what it understood, with **Undo**. It also learns: when you skip one kind (or one
channel) again and again it shows fewer of them, and says so once. You can say it in chat too: "stop
suggesting deals", "תפסיק להציע לי מבצעים, ובערב רק דברים חשובים". Settings → Suggestions lists every
kind by where it comes from (Hollo, each plugin, each helper) with **Always / Normal / Less / Never**,
the hours suggestions may come, and everything Hollo learned, each with Undo.

A conversation that holds **private messages** (for example a WhatsApp chat you asked about) is
marked private, and every turn of it stays on local models.

**Chats** (More → Chats) shows everything you talked about as **stories**: one subject over days
and chats, like a trip or a party. Each story shows who it involves, what is still open, related
stories, and how it went, day by day. **Continue this chat** brings you back to it in the chat, with
a short reminder of where you were, and Hollo answers with that story in mind. Search finds words,
people and dates together ("Dana last week"). The notes are written by your local model when the
talk pauses; without one, stories still work, named by topic.

Hollo also tidies noise: a message you stopped before any answer, a "test", the same message sent
twice. Those are hidden from the chat, search and memory, listed at the bottom of Chats with
**Undo** for 30 days, then deleted.

## 5. Voice

Press the microphone to say one thing, or start a **call** to talk hands-free. In a call Hollo
listens, waits for you to finish, answers aloud, and listens again.

Hollo starts speaking as soon as the first words of its answer are written, and keeps reading while
the rest arrives. While it listens, talks or is in a call, the microphone button turns into a square
**Stop** button: press it to send what you said, to stop Hollo talking, or to end the call. Stopping
before you said anything just closes the mic.

**Listening** (speech to text), in the order Hollo tries them:

| Engine | Where | Notes |
|---|---|---|
| Local Whisper | Any computer | Free and private, Hebrew and English. On Apple silicon it is faster and uses a Hebrew-tuned model. Setup below. |
| A speech server | Any computer | Any server with an OpenAI-compatible `/v1/audio/transcriptions` endpoint, for example [faster-whisper-server](https://github.com/fedirz/faster-whisper-server) or whisper.cpp's server. |
| Azure Speech | Cloud | Needs an Azure Speech key |
| OpenAI | Cloud | Needs an OpenAI key |

To install local Whisper, press **Download** under Settings → Voice → Listening. It starts by
itself when the download is done.

- **Windows, Intel Macs and Linux**: about 540 MB, nothing else to install. It runs on the
  processor, so an older computer takes a few seconds per sentence.
- **Apple silicon Macs**: about 3.5 GB (the speech engine, an English model and a Hebrew model), and
  it needs Python 3.9 or newer, for example from [python.org](https://www.python.org/downloads/).

To use a speech server, enter its address (and model name, if it needs one) under Settings →
Voice → Listening → Speech server.

**Speaking** (text to speech): your system's voices, Microsoft Edge voices (free, online), Azure,
Gemini or ElevenLabs. Each has a Test button. For Hebrew, Azure's Hila and Avri sound best.

**Local English voice (Kokoro)**: under Settings → Voice → On this computer, press **Download**
(334 MB, once). [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) is an open voice model
(Apache-2.0) that runs offline on the CPU. Each character speaks with its own voice, the same one
you hear on the website. With the voice engine on *Auto*, English replies use Kokoro and Hebrew
replies keep using Azure (or Edge). You can pick one Kokoro voice for every character instead.

**"Hey Hollo"**: turn it on under Settings → Voice → On this computer (it downloads a 17 MB model).
While Hollo is open and idle it listens for the phrase, then opens the mic as if you had pressed it.
You can say the request in the same breath: "Hey Hollo, what's the weather?". The phrase defaults
to "Hey" plus your assistant's name; any phrase of two or more English words works, with no
training. Detection runs offline (a 3.3M-parameter keyword spotter from
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), about 2% of one CPU core) and nothing is
recorded. Because the microphone stays open, macOS and Windows show their microphone indicator.
*Strict* sensitivity starts by mistake less often; *Easy* hears quieter speech.

**End of speech in calls**: *Smart* uses a small voice-activity model to tell a pause from the end
of a sentence; *Basic* waits for a moment of silence. **Interrupting** (barge-in) lets you talk
over Hollo to stop it; it is off by default because speakers can trigger it without headphones.

If Hollo says it can't hear you, check the microphone shown in the message: it is often a headset
whose mute switch is on.

## 6. The Brain

The Brain is what Hollo knows about you, kept as linked Markdown pages in a folder you choose
(default: `Documents/Hollo Brain`). Open it in any editor or in Obsidian.

- **About me**: everything learned, by topic.
- **People & things**: one page per person, place or thing that comes up, with links between them.
- **Projects**: one page per folder in your projects folder (read from each project's README and
  git), refreshed on a scan. Your own edits to these pages are kept.
- **Journal**: what Hollo tidied, merged or learned each day.

Ways to fill it:

- **From conversations**: on by default (Settings → Brain & learning → Learn from our
  conversations).
- **Interview**: a few questions about you, in Memory.
- **Import**: a ChatGPT data export (the zip), notes, or pasted text.

**Memory** (More → Memory) shows the Brain in tabs: Overview (Hollo's portrait of you and what it
would love to know), Notes, Projects, People, **Graph**, Journal and Sources. The Graph draws
everything Hollo knows as a 3D map of linked notes, grouped into topics: drag to turn it, scroll
to zoom, pick a topic to focus on it, and press a dot to read, edit, pin or forget that note in a
drawer (beside the graph when the panel is Wide or Full, below it when narrower). It follows your
palette, calm by day and brighter by night.

Hollo **tends** the Brain once a day (the hour is in Settings → Brain & learning): it merges
duplicates, links pages and archives what no longer applies.

## 7. Today, Calendar, Discover and Routines

**Today** is a dashboard of cards: your day (weather, calendar and holidays), For you, Inbox, stocks,
sports teams, memory, routines and more. Press **Customize** to add, remove, resize and reorder
cards. The phone keeps its own order.

**Calendar** (More → Calendar) is one calendar for everything. **My calendar** is Hollo's own and
works with nothing connected; add more of your own (Work, Family) with **Add a calendar**. Each of
yours can **Also copy to** an account that takes new events (Google with sign-in, Microsoft 365, or
this computer's calendar), one way: what you add or change in Hollo is copied there. Connected
accounts and apps (a family hub, a sports app) are read and shown next to yours; tick a calendar
to show or hide it. In chat, "add dinner with Dana on Friday at 20:00" goes to My calendar and its
copy; name a calendar ("in Google", "in my work calendar") to put it there instead.

**Holidays** are worked out on this computer, in English and Hebrew, for the traditions you pick
(Calendar → Choose holidays…, or the Holidays step in setup): Jewish (in Israel or outside),
Christian (Western, Orthodox or both), Muslim, Lunar New Year, Hindu, Sikh, Buddhist, Persian and
Baháʼí, everyday days like Mother's Day (by country) and cultural days. Each has its own icon.
Days that depend on seeing the moon are marked as expected. Hollo says a word in chat the day
before and on the day (Settings → Suggestions → Holidays, or the switches in Choose holidays).
Dates come from the Hebrew, Islamic (Umm al-Qura) and Persian calendars built into the system and
from astronomy-engine (MIT) for the moon and sun; the Jewish dates are checked against Hebcal.

**Discover** brings recent posts, videos, episodes and news on your topics. Follow topics from
your profile or by asking ("follow Formula 1"). YouTube channels, X accounts and podcasts are
added in Connections → Feeds. Topics are part of Discover itself: follow or drop one there
(Discover → Follow a topic) or in your profile.

**Weather around your companion.** When it rains, snows, blows hard, is very hot or freezing in
your city right now, a little of it shows around the character by the chat: drops and puddles,
flakes, a gust of leaves, a warm glow. It plays for a minute, then settles to a few quiet traces.
Rain and snow come only when it is really falling (Open-Meteo's current weather), not from the
forecast. Settings → You → Appearance → **Weather** chooses **Moments** (the default), **Always**,
**Still** or **Off**, and has **Try it** for each scene; the weather line on Today switches it too.
Reduced motion makes it Still.

**Reminders & routines** (under Routines) holds your reminders and routines. **Routines** run a
prompt on a schedule: a morning brief, an evening wrap-up, a check on an X
account. Each routine has a schedule (presets such as "every day at 08:00", or a cron line), the
sources it may read (calendar, weather, web search, followed media and more) and a preferred model.
Results arrive as a notice in the app and are kept with the routine's last runs. The morning brief
can also be spoken when you first sit down.

**Watches** are background missions that stay quiet until something happens. Say "tell me when
flights to Rome drop under $300", "let me know when the new iPhone comes out" or "keep an eye on
…": Hollo turns it into a check (what to search, how often, when it counts as met), runs it on its
own schedule and alerts you once, in the app and on Telegram if it's connected. A routine reports
every time it runs; a watch only speaks up when the condition is met. The watch's title and
condition stay in the language you asked in. Watches live with your helpers: a watch a helper owns
is on its card, and the rest are under **Quick watches** on the Helpers page (Routines → Helpers).
Pause, change or delete them there, or ask "what are you watching?".

**Helpers** are little assistants with a name, a job and a character of their own, that work in the
background and report to Hollo. Say "make me a helper that hunts cheap flights to Rome" (or open
Routines → **Helpers** and press New helper): it gets a name ("Zip, the flight hunter"), keeps
checking with its own model and web search, and Hollo passes on what it found in the chat. A
helper can read WhatsApp or Telegram chats you pick instead of the web (read on this computer, by
local models only), take on a coding job ("Pixel, fix the failing tests in my-app": its own branch,
nothing pushed), or run a routine for you. Ask "Zip, what did you find?", or pause, change and
delete helpers from their cards.

Each helper has a face and a character of its own: pick one of the companions for it, or **Make its
own** to dress one just for it. The Helpers tab shows your team with their faces, each helper
standing on its card. When a helper reports, it pops up for a few seconds at the end of the text
field, with its name, next to your companion (never over the chat), and its report arrives in the
chat in its name. You choose how often it checks, how it reports (**Only when it finds
something**, **Every time**, or quietly **In the morning brief**), which model it uses, and where it
looks (**The web** or **Your chats**; a coding job uses a project).

## 8. Apps

Everything you add to Hollo is an **app**, whoever made it: a screen of its own, a tracker, things Hollo
can do in chat, topics in Discover or a Today card. They all live in one place, **More → Apps**, which
has two tabs:

| Tab | What it is |
|---|---|
| **My apps** | Every app you have, in one list: the ones that came with Hollo, the ones you added from the Gallery or from a file, and the ones you built. Each tile says where it came from. |
| **Gallery** | Free apps from the Hollo team and the community. **Add** shows what an app adds and which sites it calls, then puts it in My apps. **Add from a file** takes one someone shared with you. |

The rest of Hollo is not an app: **Connections** are the accounts and sources Hollo reads from or acts in
(Google, WhatsApp, email, MCP servers under Advanced), and **Routines** are what runs on its own
(Helpers, with their watches, and Reminders & routines). An app can use a connection: Meetings uses your calendar.

### My apps

Tap a tile to open the app. Its **···** menu pins it to the tabs on top, shares it (if you built it), or
opens its settings. The first time, a short **How apps work** box explains the three steps (get one, make
one, share one); close it with its ×. Each tile says where the app came from:

- **Came with Hollo**: Inbox, Projects, Meetings, Computer apps, Discover, This computer and Sports.
  Add the ones you want; remove one and it goes back to the Gallery.
- **From the Gallery**: one you added.
- **Built by you** (purple): one you made in Hollo. Only these can be changed and shared.
- **Added from a file**: one someone shared with you, or one with its own code (like a family calendar
  you wrote, kept in `~/.hollo/extensions` so it stays through updates). See [PLUGINS.md](PLUGINS.md).

An app without a screen of its own (Hacker News, say: it works in chat and Discover) has a tile too,
which opens its settings.

Hollo starts small: chat, Today, Calendar, Routines and Memory. Everything else is an app you add from
**Apps → Gallery → Came with Hollo**. Nothing to download. Turning on WhatsApp or Telegram adds Inbox
for you. If you used Hollo before version 1.3, you keep everything you had. Removed one by mistake?
Add it back there; its settings are kept.

### Make an app

**Make an app** (the button at the top of Apps) or just ask in chat:

- **Ask in chat**, for example "build me a tracker for my half-marathon training": Hollo makes it in
  under a minute and opens its screen (a few numbers with goals, a chart and the list, with a form to
  add an entry). From then on just tell Hollo ("I ran 8 km today in 46 minutes") and it adds the
  entry; ask "how far did I run this month?" and it answers from your records.
- **Make an app** asks three questions: what it should do, what it connects to, and whether it gets a
  screen of its own (and how it looks). The AI on this computer writes simple ones; a coding agent
  (Claude Code, Codex) builds ones that need code or a custom screen (a football table, say) in a few
  minutes. You can leave the page meanwhile: when it's done, a notification and a card in the chat show
  what it built, which sites it calls, and **Install and open**.

To change an app you built, say so ("add heart rate to my runs", "make the weekly goal 30 km"): Hollo
updates it and keeps your records. On its screen, tap an entry to change it. An app named in Hebrew shows
its screen right to left. Apps open on the phone too and keep their records on your computer.

### Share an app

**Share** (in the ··· menu of an app you built, on the computer) has two steps:

1. **Send it as a file**: saves the app as one file, its screen included but not your entries. Anyone
   adds it with Apps → Gallery → **Add from a file**.
2. **Put it in the Gallery**: for everyone. Send the file to the
   [Gallery repository](https://github.com/frenkelsergei-blip/hollo-gallery) with a pull request; it is
   checked by a machine and a person before it is listed (see [PLUGINS.md](PLUGINS.md#share-an-app-in-the-gallery)).

In **Gallery → From the community** you find apps other people shared, with their name. Hollo uses the
Gallery's list only when it carries the Gallery's signature, and offers **Update** when an app you added
has a newer version.

### App settings

An app's settings open from its **···** menu (**On or off, and settings**): on or off, the icon (tap it
to pick another), Suggest in chat, edit, and remove. Apps that come with Hollo can be removed: they go
back to the Gallery.

| App | What it adds | Shows when |
|---|---|---|
| **Inbox** | Your WhatsApp and Telegram in one place: who is waiting for your reply, what came up in groups you follow, picks from channels, and the files people sent you. A date from a group offers **Calendar + reminder** (one tap puts it on your calendar, on the child the group belongs to when you told Hollo, and sets Hollo's own reminder) or **Just remind me**; a request with no date offers **Remind me**. Reminders are Hollo's own, under Reminders & Routines; a copy in Apple Reminders or Outlook tasks only if you turn on **Group reminders** under Following. One tap acts once: the button shows it is adding, then what was added, and the same is written in the chat with the reminder's card. An event you put on the calendar from chat offers its reminder there too. Open a group or channel card to see why it is there, or to **Stop following** that chat | WhatsApp (macOS) or Telegram is turned on in Messages privacy |
| **Projects** | Your projects with git status, questions about any project, coding jobs | Always; jobs need Claude Code or Codex installed |
| **Meetings** | Records meetings and calls (or takes a recording), transcribes them on this computer, writes notes and action items | Always |
| **Computer apps** | Reading the calendar, reminders, contacts and mail when you ask (Apple's apps on a Mac, Outlook on Windows) | With Computer Control on |
| **Hacker News, Wikipedia** | Search from chat | Added from the Gallery |

An app whose source isn't connected stays hidden and Settings says what it is waiting for.
Turning an app off hides it and keeps its data.

**Inbox** reads your chats on this computer with a local model. It only nudges you about
the people you choose (Settings → Privacy → Messages privacy), never everyone by default.

**Coding jobs**: Projects lists the folders in your projects folder and your GitHub repositories
(through the `gh` tool, if installed). A job runs Claude Code or Codex in a separate copy of the
project (a git worktree under `~/.hollo/worktrees`) on a new branch. Your working folder is never
touched and nothing is pushed. You see each step live, and at the end the list of changes.
**Continue** gives the job another instruction.

**Meetings** (More → Apps → Meetings) turns a meeting or a call into notes:

- **Record**: give it a title if you like and press **Start recording**. Hollo records your
  microphone and, on the computer, its own sound (the other people in a Zoom, Meet or Teams call).
  A red **REC** dot stays at the top of every screen until you stop, and the menu bar (macOS) shows
  ● REC. The first time, Hollo asks you to confirm you'll tell the people you record: recording
  without telling them is illegal in many places. You can also say "Hollo, record this meeting".
- **The computer's sound**: on macOS 13 or later, macOS asks once to allow Hollo under *Privacy &
  Security → Screen & System Audio Recording* (the sound comes through screen capture; Hollo drops
  the picture). On Windows it works without a prompt. Use headphones for the cleanest text.
- **While it records**, every ~25 seconds a piece is turned into text by local Whisper, so a long
  meeting is ready minutes after it ends. If Hollo closes mid-meeting, it finishes from what was
  saved when it starts again.
- **The notes**: a local model writes a summary, decisions, action items and names. They are saved
  as a note in your Brain folder under `Meetings/` (with the full transcript), and the lasting
  facts go into the Brain's pages, so you can ask "what did we decide about the launch?". On macOS,
  tick action items and press **Add to Reminders**; elsewhere **Copy the list**.
- **Import**: drop a recording on the screen or press **Choose file** (m4a, mp3, wav, ogg and
  more). A **watched folder** (Settings on the Meetings screen) imports new recordings by itself:
  point it at an iCloud Drive or Dropbox folder your phone saves to.
- **Phone calls**: no app may record a call in the background on iPhone or most Android phones,
  and Hollo doesn't try. On an iPhone with iOS 18.1 or later, record the call in the Phone app
  (both sides hear it announced); the recording lands in Notes → Call Recordings. On a Mac, turn on
  **Calls recorded on your iPhone** and Hollo makes notes from Apple's transcript. Apple doesn't
  transcribe every language (Hebrew, for one): then share the recording from Notes to your watched
  folder and Hollo transcribes it. On Android, use the phone's own recorder where the law allows it
  and sync its folder. Or put the call on speaker next to the computer and record it there.
- **On the phone**, Meetings shows your notes, imports a recording from the phone and records an
  in-person meeting with the phone's microphone (keep the screen on; recording needs Hollo's
  https address).
- **Private by default**: speech recognition is local Whisper, or a speech server you run
  (Settings → Voice). Cloud recognition (Azure, OpenAI) and cloud models
  for the notes are used only if you turn them on in the Meetings settings. The audio is deleted
  once the text is written, unless you choose to keep it.

**Making an app** always shows a review before anything is added. Apps you built or added from a file
are kept in `~/.hollo/plugins`. How to write one by hand is in [PLUGINS.md](PLUGINS.md).

## 9. Connections and MCP

**Connections** lists every connector with its status, sorted into groups (Messages, Mail &
calendar, Music, Movies & TV, News & feeds, Home, Built into Hollo, For developers). The chips at
the top show one group, or **On** for what's connected. Each connector has its own settings, a Test
button and an on/off switch. Setup asks **What do you use?** once, so you can turn on the services you
use right away, or skip it.

| Connector | What it does |
|---|---|
| Mac Control & Hub (PC Control on Windows) | Open apps and pages, timers, find files, system status; on macOS also Notes, Reminders, Shortcuts, volume |
| Live Weather (Open-Meteo) | Forecast for your city, no key needed |
| Live Web Search | Search and read pages for answers |
| YouTube, X & Podcasts | Channels, accounts, podcasts and news for Discover |
| Play music | Play and control music on this computer with YouTube Music, Spotify or Apple Music |
| YouTube Music | Your history, liked songs and playlists; play a playlist. Sign in once in its window (the same sign-in the player uses) |
| Spotify | Recent plays, top songs and artists, playlists, play on your Spotify devices. Needs your own free Spotify app and Premium (below) |
| Apple Music (macOS) | Playlists, recently and most played songs in the Music app; play a playlist |
| Netflix | What you watched and your My List. Sign in once and pick your profile in its window |
| Movies & TV | New and popular on the services you have, where a title streams in your country, titles like one you loved. Free TMDB API key |
| Email (SMTP / Mail) | Send email from your account |
| Google Calendar & Gmail | Upcoming events, search mail, create events |
| Home Assistant | Lights, devices and scenes |
| Telegram Bot | Notifications, and the private chat line (section 11) |
| WhatsApp Bridge | Send messages through the WhatsApp Cloud API or a webhook bridge |
| WhatsApp line | Your own WhatsApp Business number as a line to Hollo; forward it group messages (Mac and Windows, [setup](WHATSAPP_LINE.md)) |
| WhatsApp: chat with Hollo (macOS) | Talk to Hollo in your own "Message yourself" chat: start a message with its name |
| Projects | The Projects plugin's actions |
| Meetings | Search your meeting notes from chat; start or stop a recording |

**Spotify setup.** Spotify only lets apps in with a Client ID of your own: open
[developer.spotify.com](https://developer.spotify.com/dashboard) → **Create app**, add the redirect
URI `http://127.0.0.1:43821/callback`, tick *Web API*, and paste the app's **Client ID** in
Connections → Spotify. Press **Sign in with Spotify**, allow access in the browser, and Hollo keeps the
sign-in. Since 2026 Spotify requires Premium for these apps (up to five people per app).

**Movies & TV setup.** Create a free account at [themoviedb.org](https://www.themoviedb.org), open
Settings → API and copy the API key (or the read access token). List the services you pay for (for
example `Netflix, Apple TV+, Amazon Prime Video`) and your country code, so "what's new" only shows
what you can watch.

YouTube Music and Netflix have no public API: Hollo reads their pages in a window on this computer
that you signed in to, and nothing leaves the computer except the requests those sites see anyway.
If a site changes its layout, a read can stop working until Hollo is updated.

**MCP servers** (Model Context Protocol): press **Add MCP server**, choose *stdio* (a command,
such as `npx -y @modelcontextprotocol/server-github`) or *HTTP* (a URL), add environment variables
or headers for keys, and press **Discover tools**. The tools become actions Hollo can use, each
with your OK. Ready-made shortcuts add GitHub and local files.

## 10. Hollo on your phone

Hollo serves its own interface to your phone. Nothing is installed from an app store and nothing
is opened to the internet: the phone talks straight to your computer.

### At home (Wi-Fi)

1. Settings → **Phone pairing** → turn on **Allow my phone to connect**.
2. Scan the QR code with the phone (same Wi-Fi), or type the *Home Wi-Fi* address.
3. Enter the 6-digit **PIN** shown on the computer. The phone stays paired after that.
4. iPhone: in Safari, **Share → Add to Home Screen**, and Hollo opens full-screen like an app.
   Android: Chrome's menu → **Add to Home screen**.

### Anywhere, with Tailscale

[Tailscale](https://tailscale.com) is a free private network between your own devices. With it,
the phone reaches Hollo from anywhere, and still nothing is exposed to the internet.

1. Install Tailscale on the computer and on the phone, and sign in to both **with the same
   account**.
2. Settings → Phone pairing shows a **Tailscale** address (`http://<computer>.<tailnet>.ts.net:4321`)
   as soon as Tailscale is running. Pair with it the same way.
3. **Voice on the phone** needs a secure (HTTPS) address, because browsers only allow the
   microphone there. Under **Voice on the phone**, press **Turn on voice**: Hollo runs `tailscale serve` to give
   your computer an HTTPS address that only your devices can reach. The first time, Tailscale may
   ask you to turn on **HTTPS Certificates** for your network (Tailscale admin → DNS); Hollo shows
   the link. Then use the **Tailscale + voice (HTTPS)** address on the phone.
4. Turn on **Start Hollo when this computer starts** if the computer is always on.

### Security

- Every request needs the pairing cookie from the PIN. Rotating the PIN signs out every phone.
- Only your computer's own addresses are accepted (this blocks DNS rebinding), requests must come
  from Hollo's own page, and PIN guesses are rate limited.
- Keys are never sent to the phone, and settings that set keys or run commands can only be changed
  on the computer. From the phone, every action waits for your OK.
- Features that only work on the computer (for example the Mac apps) are hidden on the phone.

## 11. Telegram: a private line to Hollo

Your own Telegram bot can become a private chat with Hollo, with the same chat, tools and Brain.
It answers only the chat you pair.

1. In Telegram, open **@BotFather**, send `/newbot`, and copy the token.
2. Connections → **Telegram Bot**: paste the token, turn on **Chat with Hollo through this bot**,
   and turn the connector on.
3. Send your bot `/pair` followed by the code shown in Connections → Telegram.

Actions that need your OK arrive as Yes/No buttons, coding jobs report back when they finish, and
voice notes are transcribed on your computer. Hollo asks Telegram for new messages, so nothing on
your computer is opened to the internet.

**Forward messages to it.** Forward one or more messages from any group to your bot and Hollo
finds the dates, reminders, tasks and payments in them, each with a Yes/No button. Messages
forwarded together are read together; words you add right after them are your note ("only the
trip").

**WhatsApp line.** Most groups are on WhatsApp. To forward from WhatsApp directly, on a Mac or on
Windows, set up your own WhatsApp Business number as a line to Hollo: Connections → **WhatsApp
line**, step by step in [WHATSAPP_LINE.md](WHATSAPP_LINE.md). It needs a second number, a free
Meta developer app and a free relay in your own Cloudflare account.

## 12. Settings, section by section

Settings has seven groups. A group with more than one section shows them as a strip on top.

| Group | Section | What is there |
|---|---|---|
| **You** | **Profile** | Your name, city, language, teams, stocks and interests; the people and accounts you follow; a portrait of what Hollo knows about you |
| | **Personality** | The companion's name, style (Companion, Butler, Friendly, Minimal), humour, reply length, what it calls you |
| | **Character** | Your companion: ready-made and your own characters, then Body, Face, Clothes (shirts in any colour) and Accessories (hats, a baseball cap in any colour, glasses, scarves). The figure stays in view while you change parts. **New** opens the character maker (below) |
| | **Appearance** | Light / dark / by time of day / follow the system, accent colours, text size, density, card roundness, reduced motion, weather around the companion |
| **Brain** | **Brain & learning** | Learn from conversations, the interview, the Brain and projects folders, the daily tending hour, imports |
| | **Suggestions** | How much Hollo brings up on its own (Off, Only important, Balanced, Lots); every kind by where it comes from (Hollo, each plugin, each helper) with Always / Normal / Less / Never; hours; hold during do not disturb; what Hollo learned, with Undo |
| **Voice** | **Voice** | Speaking voice and provider (with keys and tests), speed, listening engine, speech server, end of speech in calls, interrupting, "Hey <name>" |
| **AI models** | **AI models** | Local models (LM Studio, Ollama), cloud keys, command-line tools and their paths |
| | **Routing** | The strategy (Balanced, Local first, Best quality, Cost saver), a model per kind of request, cloud permission, fallbacks, the route simulator |
| **Privacy** | **Permissions** | What Hollo may do, line by line: **Allow**, **Ask me** or **Never**, with Careful / Balanced / Hands-free as starting points |
| | **Messages privacy** | Turning on WhatsApp (macOS) and Telegram, notifications and quiet hours. Which chats Inbox follows, and what it does with their files, is set chat by chat in Inbox → Following. Read by local models only |
| | **Features** | Every feature, core ones too: **On**, **Hidden** (works from chat, no screen) or **Off** (nothing runs, its chat tools refuse); **Tabs on top**: how many tabs fit (computer 2 to 7, phone 2 to 5, More included) |
| **Devices** | **Phone pairing** | On/off, addresses, QR code, PIN, paired phones, Tailscale and voice on the phone, start with the computer |
| | **This computer** | CPU, memory, storage, battery, network, busiest apps; LM Studio and Ollama status; permissions (microphone, and on macOS automation); Hollo's data folder and voice cache; the floating widget |
| **About & updates** | **About & updates** | This version (also shown under the menu), Check now, What's new, get updates on their own, Stable or Beta, Go back to the version before, backups of your settings |

The apps you have are turned on and off, and their settings opened, from the ··· menu on their tile in
More → Apps, not from Settings.
On the phone, AI models, Routing, Messages privacy, This computer and About & updates are changed on the
computer.

### Make your own character or something to wear

Settings → Character → **New** (or **Make something to wear** under Clothes and Accessories)
opens the character maker. It comes with Hollo and works in the installed app on macOS and
Windows: nothing you make changes the app, it is saved as a small file in `~/.hollo/characters`.

- **A character**: describe it ("a sleepy teal fox with a warm scarf") and press **Make it**, or
  **Surprise me** for a random one. An AI model picks the parts; then change any part, give it a
  name and a line about who it is, and **Save and use**. It is drawn by the same 3D figure as
  Hollo, so it has the soft shadow, the light, the animations and the talking mouth.
- **Something to wear**: a tee, a basketball jersey or a baseball cap. Describe it ("a green
  jersey, number 7, TURTLES") or start from one, then pick colours and what is printed on the
  front and back: symbols, words, a number, an emoji or **your own picture** for a logo.
- **Which model**: picking parts works with any model, local ones included. For new designs and
  logos a cloud model does much better: Claude, ChatGPT or Gemini (Settings → AI models).
- Things you make stay on your computer. To use them on another one, copy the files in
  `~/.hollo/characters`.

### Features and permissions

**Settings → Privacy → Features** lists everything Hollo has, the core included. Each one is:

- **On**: it runs and has its screen.
- **Hidden**: its screen is gone from the tabs and More, but it still works when you ask in chat.
- **Off**: nothing runs in the background (no routines, watches, helpers, reminders going off,
  morning brief, learning or "Hey Hollo", depending on the feature), and its chat tools refuse.
  Chats, Usage and Help can only be hidden.

**Settings → Permissions** lists what Hollo may do: look into your files, delete files and apps,
open apps, run Shortcuts and scripts, run coding agents, use the microphone, read and send messages,
look up contacts, see and change your calendar, add notes and tasks, control your home, remember
things about you, search the web, and run actions from plugins made by others. Each one is:

- **Allow**: Hollo just does it.
- **Ask me**: Hollo shows you exactly what it will do and waits for your OK.
- **Never**: refused everywhere: in chat, routines, helpers, plugin screens and from the phone.
  Hollo isn't offered the tool at all, and if you ask, it tells you where to switch it on.

Even with **Allow**, Hollo still asks when the request came from your phone, or after it read text
someone else wrote (a web page, a feed, an MCP tool), so nothing written by others can send or
delete in your name. Hollo can never give itself a permission: these switches change only here, on
the computer (the phone shows them read-only). Everything Hollo did is listed in Usage → Actions.

## 13. Your data and privacy

| What | Where |
|---|---|
| Settings, chats, keys | The app's data folder: `~/Library/Application Support/Hollo` (macOS), `%APPDATA%\Hollo` (Windows). Settings → This computer opens it. |
| The Brain | The folder you chose (default `Documents/Hollo Brain`) |
| Your plugins, coding-job worktrees, local Whisper | `~/.hollo` |
| Characters and clothes you made | `~/.hollo/characters` (one file each; `wardrobe/` holds shirts and caps) |
| Meetings: transcripts (and audio, while it is needed or if you keep it) | `~/.hollo/meetings`; the notes are in the Brain folder under `Meetings/` |

- Nothing is sent anywhere except to the models and services you connect.
- Private messages and private conversations are handled by local models only.
- What Hollo may do is yours to set in Settings → Permissions (below). By default, sending
  messages, deleting and other people's plugins wait for your OK, every time.
- To start over, quit Hollo and delete the data folder. Your Brain folder is yours and is not
  deleted with it.

## 14. Troubleshooting

**"No model is available"**: start LM Studio or Ollama (Settings → This computer can start LM
Studio), or add a cloud key in Settings → AI models.

**Hollo can't hear me**: check the microphone permission (Settings → This computer →
Permissions). On macOS: System Settings → Privacy & Security → Microphone. On Windows: Settings →
Privacy & security → Microphone, and allow desktop apps. A muted headset sends silence; Hollo
names the microphone it is listening to.

**Local Whisper says not installed**: press **Download** under Settings → Voice → Listening
(see [Voice](#5-voice)).

**The phone can't connect**: the computer and the phone must be on the same Wi-Fi, or both
signed in to Tailscale with the same account. Check that Phone pairing is on and the address
matches the one in Settings.

**No microphone on the phone**: use the *Tailscale + voice (HTTPS)* address. Plain `http://`
addresses can't use the microphone in mobile browsers.

**A command-line tool isn't found** (claude, codex, gh): install it, then set its path in
Settings → AI models if Hollo still can't find it. On Windows, tools installed with npm are found
in `%APPDATA%\npm`.

**A plugin doesn't appear**: More → Apps (the ··· menu on its tile) shows whether it is off, waiting for a source, or
couldn't be loaded, and why.
