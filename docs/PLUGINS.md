# Extending Hollo

Hollo is a small core plus apps. The core is what everyone uses: the companion and chat, the
Brain, voice, model routing, Settings and the connector layer. Everything else is an app: one you
add from the Gallery, one you make yourself, or one someone sent you. In the app they all live in
one place, **More → Apps**, with two tabs: **My apps** (everything you have) and **Gallery** (apps you
can add). Under the hood an app is a plugin, so the files and folders below still say plugin, and
an app whose source isn't connected stays out of sight.

There are four ways to add to Hollo, from the lightest to the most powerful:

| Way | You write | Good for | Runs code? |
|---|---|---|---|
| [A plugin manifest](#1-plugin-manifests) | One `plugin.json` (and an optional `screen.html`) | Discover topics; actions on web APIs; records of its own; a screen of its own | No (a screen runs sandboxed) |
| [Make an app](#2-make-an-app) | Three answers | The same, written for you; a coding agent builds the ones that need a screen or code | No, or an MCP server it builds |
| [An MCP server](#3-mcp-servers) | Nothing (use an existing server) or a server in any language | Tools from the MCP ecosystem: GitHub, files, databases, browsers | Yes, as its own process |
| [An extension](#4-extensions-for-your-own-build) | TypeScript and React inside your fork | Screens, dashboard cards, background work, your own connector | Yes, inside the app |

**Contents**

1. [Plugin manifests](#1-plugin-manifests)
2. [Make an app](#2-make-an-app)
3. [MCP servers](#3-mcp-servers)
4. [Extensions for your own build](#4-extensions-for-your-own-build)
5. [How plugins appear and hide](#5-how-plugins-appear-and-hide)
6. [Built-in connectors](#6-built-in-connectors)
7. [Remote access for plugins (Tailscale)](#7-remote-access-for-plugins-tailscale)
8. [Characters and clothes as files](#8-characters-and-clothes-as-files)

---

## 1. Plugin manifests

A plugin you add is a folder in `~/.hollo/plugins` with a `plugin.json` inside:

```
~/.hollo/plugins/
  hacker-news/
    plugin.json
```

(`%USERPROFILE%\.hollo\plugins` on Windows.) The folder is outside the app, so updates never touch
it. an app's settings (··· → **On or off, and settings**) → **Open folder** opens it, and **Reload** reads it again.

### A complete example

This is [docs/examples/plugins/hacker-news/plugin.json](examples/plugins/hacker-news/plugin.json):

```json
{
  "apiVersion": 1,
  "id": "hacker-news",
  "name": "Hacker News",
  "description": "Search Hacker News from chat, and add startup and programming stories to Discover.",
  "version": "1.0.0",
  "discoverTopics": [
    "Startups",
    { "label": "Programming", "query": "programming language release OR open source project", "terms": ["programming", "rust", "python", "typescript", "open source"] }
  ],
  "http": {
    "baseUrl": "https://hn.algolia.com/api/v1",
    "healthEndpoint": "/search?query=test&hitsPerPage=1",
    "actions": [
      {
        "name": "search",
        "description": "Search Hacker News stories by words; returns titles, links, points and comment counts",
        "method": "GET",
        "path": "/search",
        "paramsSchema": { "query": "string", "tags": "string? (story, comment, ask_hn, show_hn)" }
      },
      {
        "name": "front_page",
        "description": "The stories on the Hacker News front page right now",
        "method": "GET",
        "path": "/search?tags=front_page"
      }
    ]
  }
}
```

Try it:

```bash
mkdir -p ~/.hollo/plugins
cp -R docs/examples/plugins/hacker-news ~/.hollo/plugins/
```

Then, in an app's settings, **Reload**, and turn **Hacker News** on. Ask "what's on the Hacker News
front page?". Hollo shows the call it wants to make and waits for your OK.

### Fields

| Field | Required | What it is |
|---|---|---|
| `apiVersion` | yes | The plugin API it was written for. Today: `1`. |
| `id` | yes | Lowercase letters, digits and dashes, 2 to 41 characters. Must not clash with a built-in plugin. |
| `name` | yes | Shown in Settings and in chat |
| `description` | | One or two sentences; the model reads it too |
| `version` | | Your plugin's own version |
| `icon` | | Its icon, one of the names in `electron/engine/pluginIcons.ts` (`"leaf"`, `"music"`, `"trophy"`…). Users can pick another after installing. |
| `discoverTopics` | one of these | Up to 12 topics for Discover: a known topic name (`"Startups"`, `"Tech"`) or `{ "label", "query", "terms" }` with a search of its own. `terms` are words that mark a story as on-topic. |
| `http` | one of these | Actions on a web API (below): one main site, and up to 3 more if it needs them |
| `data` | one of these | Records of its own, an app that keeps your own records (below) |
| `screen` | one of these | A ready-made screen for an app with records (`"template": "tracker"`, below), or a screen of its own: `{ "label": "League", "file": "screen.html" }`, an HTML page next to `plugin.json`. It runs in a sandbox with no network; it gets data with `await hollo.call("<GET action>", params)` and keeps its own settings (up to 64 KB, deleted on uninstall) with `await hollo.storage.get(key)`, `hollo.storage.set(key, value)`, `hollo.storage.remove(key)` and `hollo.storage.keys()`; `localStorage` doesn't work in the sandbox. Hollo's design kit is in every page: its fonts, `--hollo-*` colours for day and night, and ready classes (`.h-page`, `.h-title`, `.h-card`, `.h-hero`, `.h-grid`, `.h-stat`, `.h-list`, `.h-row`, `.h-button`, `.h-chip`, `.h-muted`…; all listed in `src/components/views/pluginScreenKit.ts`). |
| `capabilities` | no | What its screen may ask beyond reading: `"notify"` lets it show a notification with `await hollo.notify(title, body)` (at most 6 in 10 minutes, never on Telegram); `"remind"` lets it set reminders that come even when the screen is closed, with `await hollo.remind({ text, at: "YYYY-MM-DD HH:mm", repeat, days, until })` (the same options as a reminder in chat), and see or cancel its own with `hollo.reminders.list()` and `hollo.reminders.cancel(id)`. They come in the plugin's name, and they stop when it is uninstalled. `"calendar"` lets it keep calendars of its own in the Hollo calendar: `await hollo.calendar.set("Blazers games", [{ id: "g-401", title: "Blazers vs Lakers", start: "2026-12-12T03:00:00Z", durationMinutes: 150, location: "Moda Center" }])` replaces what it sent before (new games are added, moved ones updated, dropped ones removed; at most 400 events, 5 calendars), `hollo.calendar.list()` returns them and `hollo.calendar.remove(name)` deletes one. You choose whether they show and whether they are copied to Google, Microsoft 365 or the computer's calendar; the app never sees your other events. |

### Apps that keep your own records

An app can keep your own records: a half-marathon tracker, a reading list, a
shopping list. Ask in chat ("build me a tracker for my half-marathon training") and Hollo makes one
in a few seconds, turns it on and opens it; or choose **My own records** in Apps → **Make an app**.
After that you can just tell Hollo ("I ran 8 km today in 46 minutes") and it adds the entry, or ask
("how far did I run this month?") and it answers from the records. The records stay in
`<app home>/plugin-data/<id>.records.json` on your computer.

```json
{
  "apiVersion": 1, "id": "half-marathon", "name": "Half marathon", "icon": "trophy",
  "data": { "collections": [ { "name": "runs", "label": "Runs", "fields": [
    { "name": "date", "type": "date", "default": "today" },
    { "name": "km", "type": "number", "unit": "km", "required": true },
    { "name": "minutes", "type": "number", "unit": "min" },
    { "name": "feeling", "type": "choice", "options": ["great", "ok", "hard"] }
  ] } ] },
  "screen": { "label": "Half marathon", "template": "tracker", "views": [
    { "type": "stat", "collection": "runs", "field": "km", "agg": "max", "goal": 21.1, "label": "Longest run" },
    { "type": "stat", "collection": "runs", "field": "km", "agg": "sum", "period": "week", "label": "Distance" },
    { "type": "chart", "collection": "runs", "field": "km", "agg": "sum", "by": "week" },
    { "type": "table", "collection": "runs" }
  ] }
}
```

| Field | What it is |
|---|---|
| `data.collections[]` | Up to 6 collections, each `{ "name", "label", "fields" }` |
| `…fields[]` | Up to 20: `name` (lowercase and `_`), `type` (`text`, `number`, `date`, `bool`, `choice`), and optionally `label`, `unit`, `required`, `default` (`"today"` for a date), `options` (for a choice) |
| `screen.template` | `"tracker"`: Hollo draws the screen from `views`, so no HTML and no coding agent |
| `screen.views[]` | Up to 12. `stat`: one number (`agg` sum, count, avg, max, min or last; `goal` adds a progress bar; `period` week or month). `chart`: bars by `day`, `week` or `month`. `table`: the entries, newest first, with a form to add one. `checklist`: a collection with a text and a bool field, ticked off in place. Left out: a table for each collection. |

In chat, an app with records brings the actions `list_entries` (read), `add_entry` and `update_entry` (ordinary
writes: from the phone they wait for your OK) and `delete_entry` (always waits for your OK). It calls
nothing on the internet, so an app with records made from chat is installed turned on.

A screen of your own (`"file": "screen.html"`) can use the records too: `await
hollo.data.list("runs", { from, to, limit })` returns `{ entries, total, stats }`, and
`hollo.data.add(collection, values)`, `hollo.data.update(collection, id, values)` and
`hollo.data.remove(collection, id)` change them. `hollo.onChange(fn)` calls `fn` when they change
from chat or another device. Their screens also open on the phone.

### HTTP actions

| Field | What it is |
|---|---|
| `http.baseUrl` | The plugin's main site (`https://…` or `http://…`). Leave it out for a service whose address differs per user (for example one on your own network); the user then enters the address in Connections. |
| `http.sites` | Up to 3 more sites, by a short name: `{ "tsdb": "https://www.thesportsdb.com" }`. For a plugin that needs data from more than one place (for example one sports API for basketball and another for Israeli football). Every site is listed in the review before installing. The API key is only ever sent to the main site. |
| `http.healthEndpoint` | A path checked by the Test button and the status dot |
| `http.images` | Up to 4 `https://` sites its screen may show pictures from (team logos, covers). The screen still has no network: `await hollo.image(url)` asks Hollo, which fetches a picture (up to 400 KB) from those sites only and returns it as a `data:` URL for an `<img>`. |
| `http.headers` | Extra headers. Secrets are refused here: `Authorization`, `Cookie`, `X-API-Key` |
| `http.actions[]` | Up to 20 actions |
| `…name` | Lowercase letters, digits and `_` |
| `…description` | What it does and what it returns. Write it for the model: this is how it decides to use the action. |
| `…method` | `GET`, `POST`, `PUT` or `DELETE` (default `POST`) |
| `…path` | A path on the site, like `/search`. Never a full address, `//` or `..`. `{name}` in it is filled from the parameter of that name, as one path segment: `/teams/{team}/schedule` with `{ "team": "por" }` calls `/teams/por/schedule` (and `team` isn't sent again in the query). |
| `…site` | Which of `http.sites` the action calls; the main site when left out |
| `…paramsSchema` | The parameters, by name, with a short type hint (`"string"`, `"number?"`, `"string? (a, b, c)"`). `GET` sends them in the query string; other methods send them as a JSON body. |

**Keys.** A plugin with HTTP actions gets a settings card in Connections, with an **API key /
token** field. The key is kept with your other keys and sent as `Authorization: Bearer <key>`. It
never goes in `plugin.json`, so a plugin file is always safe to share.

### What a plugin you add can't do

It can add a screen of its own (`screen`), but not dashboard cards or phone methods; it can't use other connectors, call any site but
the ones it names, or run code. Those parts of a manifest are ignored, and Settings says which were left
out. A plugin that breaks a rule (a secret in a header, a path off its site, an `apiVersion` newer
than the app) is listed with the reason and not loaded.

It also starts **turned off**, and every one of its actions waits for your OK in chat.

### Versioning

The core supports the current plugin API and the one before it, so a plugin written today keeps
working while Hollo moves on. The older connector-only format (`id`, `name`, `baseUrl`, `actions`,
no `apiVersion`) still loads.

### Sharing an app

See [Share an app in the Gallery](#share-an-app-in-the-gallery) below.

### Share an app in the Gallery

Only apps you built can be shared: open **My apps**, press **···** on the app and choose **Share…**.

1. **Send it as a file.** Hollo saves one `<id>.hollo-plugin.json` file with the app and its screen,
   without your records. The person you send it to opens **Apps → Gallery → Add from a file someone
   shared**, sees the same review as the wizard, and the app joins their My apps (*From a file*).
2. **Put it in the Gallery.** The Gallery is its own public repository,
   [hollo-gallery](https://github.com/frenkelsergei-blip/hollo-gallery). Anyone can add an app with a
   pull request from their fork; its [CONTRIBUTING.md](https://github.com/frenkelsergei-blip/hollo-gallery/blob/main/CONTRIBUTING.md)
   has the steps and the rules. In short:
   - `node scripts/add-from-file.mjs <the shared file> <your GitHub name> <category>` there turns the
     file into `apps/<id>/` (`plugin.json`, `screen.html`, `listing.json`, `README.md`). Or write the
     folder by hand; `schema/plugin.schema.json` and `schema/listing.schema.json` help your editor.
   - **Checks run on every pull request**, with Hollo's own checker (`npm run check:app` here):
     only those files, no keys or passwords, Hollo installs it, its sites answer, and its screen runs
     without errors in the same sandboxed page Hollo uses, day and night, phone and computer size
     (pictures come with the run). An update must raise `version`.
   - **A maintainer reviews and merges.** Only maintainers merge, and `main` is protected.
   - **On merge** the Gallery's list (`registry.json`) is rebuilt and **signed**. Hollo reads it from
     `https://frenkelsergei-blip.github.io/hollo-gallery/`, uses it only when the signature matches
     the key built into Hollo (`electron/engine/gallery.ts`), and adds an app only when its file
     matches the list. It shows under **Gallery → From the community**; a newer version shows under
     **Updates**. An app taken out of the Gallery (`blocked.json` there) is turned off where it was
     added, with the reason.

   The Gallery takes apps without code of their own (a manifest and a page). An extension with its
   own code (section 4) runs with Hollo's full access, so share it as a file with people who trust you.

### Check an app

```
npm run check:app -- path/to/app-folder            # files, keys, installs, screen runs (offline)
npm run check:app -- path/to/app-folder --live     # also calls its sites
npm run check:app -- path/to/app-folder --gallery --live --shots shots   # what the Gallery runs
```

The screen check needs Playwright (`npm i --no-save playwright && npx playwright install chromium`).

## 2. Make an app

More → Apps → **Make an app** (or Help → Make an app). Anything you make shows in My apps with a purple **Built by you** line; only those can be edited and shared:

1. Answer three questions: what it should do ("show Premier League results", "look up words in the
   Free Dictionary API"), what it connects to (a site or API, or nothing), and whether it gets a
   screen of its own and how that looks. **My own records** makes an app that keeps your records (above).
2. The AI on your computer (a local model first; a cloud model only if your routing allows it)
   writes the manifest.
3. A review shows what the plugin adds, which site it may call with which actions, and the file
   itself, which you can edit. The review updates as you type.
4. Nothing is installed until you press **Install**.

The **Apps** page (More → Apps) has **My apps** (everything you have; open one, pin it as a tab, or
use its ··· menu to share it or turn it off) and **Gallery** (apps you can add, and **Add from a
file someone shared**). On the phone, Make an app works too: the build runs on the computer.

### Built by a coding agent

When the plugin needs a screen or code, the wizard starts a coding job (Claude Code,
Codex, Antigravity or a local model) in the plugin workshop, a git repository at
`~/.hollo/plugin-workshop` with the instructions in `WORKSHOP.md`. The agent writes either
`plugins/<id>/plugin.json` or, when the plugin needs code, a dependency-free MCP server in
`servers/<id>/` with an `mcp.json` (`name`, `description`, `entry`, `env`). Hollo shows the result:
a plugin file opens the same review as above; a server is copied to `~/.hollo/mcp-servers/<id>` and
added under Connections → MCP servers, run by the Node.js inside Hollo (so nothing else needs
installing, on macOS or Windows). Keys it needs are filled in there.

You don't have to wait on the page. When the job ends, Hollo shows a notification, and the job's
card (in the chat and on Apps) shows what the plugin adds and which sites it calls, with
**Install and open**: it installs the plugin, turns it on and opens its screen.

## 3. MCP servers

[Model Context Protocol](https://modelcontextprotocol.io) servers give Hollo tools from a large
ecosystem. Connections → **Add MCP server**:

| Transport | You enter | Example |
|---|---|---|
| stdio | A command and its arguments, plus environment variables for keys | `npx -y @modelcontextprotocol/server-github` with `GITHUB_PERSONAL_ACCESS_TOKEN` |
| HTTP | A URL, plus headers for keys | `http://localhost:3000/mcp` |

Hollo starts the server, lists its tools (`tools/list`) and offers them to the model as actions.
Each call (`tools/call`) waits for your OK. Commands are found on macOS and Windows alike (npm's
`.cmd` shims included). Keys in environment variables and headers are kept with your other keys.

To write your own server, use one of the official SDKs (TypeScript, Python and others) and add it
as above.

## 4. Extensions for your own build

Extensions are for features that need more than a manifest and ship inside a particular build:
your own screens and dashboard cards, a connector with its own logic, background work, extra chat
context. A fork can keep private features this way, next to the public code but never in it.

They live in two folders that git ignores:

```
electron/personal/index.ts   exports  extensions: HolloExtension[]   (main process)
src/personal/index.tsx       exports  extensions: RendererExtension[] (interface)
```

Both are optional. Without them the app works as published; with them, the build picks them up on
its own (the main process loads `./personal` if it is there, and the interface uses an optional
`import.meta.glob`).

### Main process (`electron/extensions.ts`)

An extension can bring, among others:

| Field | What it does |
|---|---|
| `connectors` | Connectors with their own actions, health check and settings (see `electron/connectors/types.ts`) |
| `plugins` | Plugin manifests, so its features appear in More → Apps and hide when off |
| `connectorDefaults`, `stateDefaults` | First-run settings and extra saved state |
| `classifierRules` | Words that route a request to one of its connectors |
| `myDay` | Your day (events and open tasks), used by the morning brief, routines and the Today card |
| `chatContext` | A live context block for a chat turn |
| `widgetData` | Data for its dashboard cards |
| `memorySources` | Sources whose facts go into the Brain |
| `assistantAliases`, `sttFixes` | Other spellings of the assistant's name (`{ nova: ['נובה'] }`) and fixes for words speech recognition mishears |
| `phone` | What a paired phone may read and do for it |
| `start(host)` / `stop()` | Background work. `host` can notify, broadcast state, run connector actions, and `handle(name, fn)` an IPC call that the interface makes with `window.hollo.invokeExtension(name, …)`. From a paired phone that call is refused, unless `handle(name, fn, { handler, files })` gives a handler for the phone; `files` is the add-on's own server on this computer, whose pictures and sounds the phone gets under `/ext/<name>/` |
| `plugins[].suggestions` | What the plugin may bring up in the chat on its own: `[{ "id": "pickup", "label": "Pickups & kids’ schedule", "example": "Ido’s practice ends in 30 min", "importance": "high", "words": ["pickup", "איסוף"] }]`. Each kind gets a row in Settings → Suggestions (Always / Normal / Less / Never), works with the "…" menu on a suggestion, with what Hollo learns, and with "stop suggesting pickups" in chat (that is what `words` are for). Without it, a plugin with `suggests` (one sentence) gets a single row, "Everything from it". |
| `host.suggest(pluginId, { kind, source?, text, title?, sub?, actions?: [{ label, prompt }], importance?, expires? })` | Sends one suggestion. It waits until the person's settings and Hollo's pace allow it (level, the kind's row, what they hid, their hours, do not disturb), and goes away when done, dismissed or expired (a day by default). `source` is what "Nothing from …" hides (a person, a group). Returns false when the plugin is off or told to be quiet. |

### Interface (`src/extensions.ts`)

| Field | What it does |
|---|---|
| `screens` | Screens with a `view` id (`ext:<name>`), label, icon, and whether they are a panel tab |
| `widgets` | Dashboard cards: title, icon, default size, and a React component |
| `connectorLooks`, `sourceLabels` | How its connectors look in Connections and how its sources are named |
| `calendarEvents` | Events for nudges and the day banner |

Dashboard cards can use the shared kit in `src/components/dashboard/kit.tsx` (`useWidgetData`,
`Row`, `Glyph`, `Figure` and more) so they match the rest of the app.

### Extensions in a folder (with the released app)

The released app has no `personal` folders, but it loads the same extensions from a folder on your
computer: `~/.hollo/extensions/<id>/`. App updates never touch that folder. (A computer that ran the
app before it was renamed had `~/.orion`; Hollo moves it to `~/.hollo` once and leaves a link.)

You don't copy anything there by hand. In **Apps → Gallery**, choose **Add from a file someone
shared** for a packed file, or **or a folder** for a folder with `extension.json`. To pack a
folder into one file you can send to someone:

```
npm run build:personal -- path/to/my-hub     # → path/to/my-hub.hollo-plugin
```

Hollo warns that the plugin brings its own code, installs it, keeps the copy it replaces in
`~/.hollo/extensions-previous/`, and asks for a restart. It is listed under Installed as
"Only on this computer"; **Uninstall** there moves its folder to the Trash.

Keep the source of your own extensions in a `personal/` folder at the top of your clone (git
ignores it). `npm run build:personal` runs `personal/build.mjs` if there is one, then packs every
folder it left in `personal/dist/`.

```
extension.json   { "apiVersion": 1, "id": "my-hub", "name": "My hub", "version": "1.0.0",
                   "main": "main.js", "renderer": "renderer.js", "style": "renderer.css",
                   "startOff": false }
main.js          CommonJS: exports.extensions = [HolloExtension…]
renderer.js      a script that calls window.__holloHost.register([RendererExtension…])
renderer.css     optional styles for its screens
```

- `main.js` reaches Hollo's own modules as `require('hollo/electron/<path>')` (for example
  `hollo/electron/store`), so it shares the running app's state and connectors. Bundle everything else.
- `renderer.js` takes React and the screen kit from `window.__holloHost.modules` (the names are in
  `HOST_MODULES`, `src/extensionHost.ts`) instead of bundling its own React.
- `startOff: true` switches its plugins and connectors off the first time Hollo finds it; turn it on in
  Plugins when you want it. A folder whose id the build already has is skipped.
- Restart Hollo after installing or updating one. Problems are written to the log as `[extensions]`.

A fork can turn its `personal` folders into such folders with esbuild: keep imports of the app's
`electron/` files external as `hollo/electron/<path>`, and map `react`, `react/jsx-runtime` and the
app's `src/` files to `window.__holloHost.modules[name]`.

## 5. How plugins appear and hide

Each plugin has two states, and both must be true for it to appear:

- **Enabled**: your choice in More → Apps, from the ··· menu on its tile (the default comes from the manifest).
- **Available**: what it needs is connected (`requires`: any one connector or message source),
  and it supports this operating system (`platforms`, for example `["darwin"]`).

A plugin that is enabled but not available is listed with what it is waiting for. A plugin for
another operating system isn't listed at all. Turning a plugin off hides its screens, cards and
tabs and keeps its data.

Built-in plugins (`electron/engine/plugins.ts`) use the full manifest, which also has `nav`
(screens), `widgets`, `connectors`, `actions` (single actions of a shared connector) and
`phoneMethods`.

## 6. Built-in connectors

Connectors are how Hollo acts. Each one has settings, a health check, and actions with a
permission level: **read** runs freely, **write**, **send** and **destructive** wait for your OK.

The built-in ones are in `electron/connectors/builtin/`: computer control, weather, web search,
feeds (YouTube, X, podcasts, news), music, email (SMTP), Google Calendar and Gmail, Home Assistant,
Telegram, WhatsApp, Projects, Meetings and the MCP bridge. A new built-in connector implements
`HolloConnector` from `electron/connectors/types.ts`:

```ts
export const myConnector: HolloConnector = {
  id: 'my_service',
  name: 'My service',
  category: 'custom',
  tier: 'official',
  description: 'What it does, for Connections and for the model.',
  configSchema: [{ key: 'apiKey', label: 'API key', type: 'password', required: true }],
  actions: [{ name: 'lookup', permission: 'read', description: 'Look something up', paramsSchema: { query: 'string' } }],
  async healthCheck(config) {
    return config.apiKey ? { status: 'online', detail: 'Ready' } : { status: 'configured', detail: 'Add a key' };
  },
  async execute(action, params, config) {
    // …call the service…
    return { ok: true, summary: 'Found 3 results', data: [] };
  },
};
```

Register it in `electron/connectors/registry.ts`. Keep platform differences in
`electron/platform.ts`, and hide actions that can't work on an operating system instead of letting
them fail.

## 7. Remote access for plugins (Tailscale)

Everything a plugin adds works from a paired phone too, through Hollo's own phone server, over
home Wi-Fi or anywhere with [Tailscale](https://tailscale.com) (see the
[user guide](USER_GUIDE.md#10-hollo-on-your-phone)). A few points for authors:

- The phone calls the same handlers as the desktop, but only those on the phone allowlist
  (`electron/engine/phoneAccess.ts`). A built-in plugin adds its own with `phoneMethods`; an
  extension with `phone`.
- From the phone, every write waits for your OK, and keys are never sent.
- A plugin whose service runs on your home network can use its local address in `baseUrl`, since
  the request is made by the computer, not the phone. For a service on another machine in your
  tailnet, use its Tailscale name (`http://nas.<tailnet>.ts.net:8080`).
- Features that only work on the computer should be hidden on the phone (the interface knows it
  is on a phone through the bridge).

## 8. Characters and clothes as files

Characters and things to wear are not plugins: they are plain JSON files the app reads at start, so
they work in the installed app with no code. The character maker (Settings → Character → New)
writes them; you can also write or share them by hand.

- `~/.hollo/characters/<id>.json`: a character, a look built from the 3D companion's parts.

```json
{ "name": "Juniper", "personality": "Calm and a little dreamy.",
  "look": { "shape": "drop", "color": "#4d9e8e", "ears": "cat", "material": "clay", "markings": "spots",
            "iris": "amber", "head": "none", "face": "none", "neck": "scarf", "shirt": "w:rocket-tee" } }
```

- `~/.hollo/characters/wardrobe/<id>.json`: a shirt (`tee`, `jersey`) or a `baseball` cap. A look wears
  it as `"shirt": "w:<id>"` or `"head": "w:<id>"`.

```json
{ "name": "Turtles jersey", "style": "jersey", "color": "#1f6b4f", "trim": "#f7f1e8",
  "print": [ { "type": "text", "value": "TURTLES", "y": 0.04, "size": 0.08, "font": "block", "arc": 0.35 },
             { "type": "number", "value": "7", "y": -0.14, "size": 0.22 } ],
  "back":  [ { "type": "number", "value": "7", "size": 0.32 } ] }
```

Print layers are `logo`, `text` or `number`, placed in body units from the middle of the chest
(`x` right, `y` up, `size` is the height). A logo is `mark:<name>` (hollo, comet, moon, star, heart,
bolt, paw, leaf, sun, wave, crown, note), `emoji:<emoji>`, `path:<SVG path in a 48×48 box>` or
`image:<PNG/JPEG/WebP data URL>` (up to about 300 KB). Fonts: `block`, `serif`, `rounded`, `script`.
The rules are in `electron/engine/characterData.ts`.

