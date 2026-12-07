# Example plugins

Plugins you add yourself live outside the app, in `~/.hollo/plugins/<id>/plugin.json`, so updates
never touch them. See [docs/PLUGINS.md](../../PLUGINS.md) for the full manifest.

## Try the example

```bash
mkdir -p ~/.hollo/plugins
cp -R docs/examples/plugins/hacker-news ~/.hollo/plugins/
```

Then open **Settings → Plugins → Installed**, press **Reload**, and turn **Hacker News** on.

- Discover gets two more topics: Startups and Programming.
- In chat, ask "what's on the Hacker News front page?" or "search Hacker News for local LLMs".
  Hollo shows the call it wants to make and waits for your OK, as it does for every action of a
  plugin you added.

## What a plugin you add can do

- Add **Discover topics**: a known topic name (`"Startups"`) or a search of its own
  (`{ "label", "query", "terms" }`).
- Add **HTTP actions** on the one site in `http.baseUrl`. Paths stay on that site; a plugin can't
  call anywhere else. Keys go in the plugin's settings in Connections (sent as a Bearer token),
  never in `plugin.json`.

It can't add screens, dashboard cards or phone methods, use other connectors, or run code. A
plugin that breaks these rules, or needs a newer plugin API, is listed in Settings with the reason
and not loaded.
