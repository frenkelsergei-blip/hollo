# What Hollo sends where

Hollo has no telemetry and no server of its own. It talks to three kinds of places.

## 1. The AI models you set up

Your messages go to the model that answers them: a local model (Ollama, LM Studio) on your
computer, or a cloud model whose key you added (Anthropic, OpenAI, Google Gemini, OpenRouter).
Settings → AI models and Routing decide which.

These always stay on local models, whatever the routing says:

- WhatsApp and Telegram messages, and what helpers that read your chats report
- Mail, files, notes, contacts, the clipboard and meeting notes Hollo reads to answer you, and the
  rest of that conversation after it
- Anything that looks like a key, a password or a card number

If no local model is available, Hollo says so instead of sending them to the cloud.

## 2. The services you connect

Only after you connect them, and only for what you ask: Google (Gmail, Calendar), Microsoft 365,
Telegram, Spotify, Home Assistant, Netflix and YouTube Music sign-ins, ElevenLabs or Azure voices,
MCP servers and plugins you add (each plugin only reaches the sites it declares).

## 3. Public services, for public information

They receive the question, never your data:

| What | Service | Sent |
| --- | --- | --- |
| Weather | Open-Meteo (forecast, place names) | the city or coordinates |
| Your rough location for weather, when no city is set | get.geojs.io, then ipwho.is or ipapi.co | your IP address (any website sees it) |
| Place lookup | OpenStreetMap Nominatim, Photon | the place name |
| Web search | DuckDuckGo, Wikipedia; Tavily if you add a key | the search words |
| Reading pages that need a browser | Jina Reader (r.jina.ai) | the public page address |
| Fetching a page you or a search named | that website | nothing else; addresses on your computer or home network are refused |
| News, podcasts, videos | Google News, the feeds you add, Apple Podcasts search, YouTube | the topic or feed |
| Sports | TheSportsDB | team or league names |
| Prices | Yahoo Finance, CoinGecko, Frankfurter | the symbol or currency |
| What to watch | TMDB | the title |
| Parcel tracking, only when you ask about a package | Cainiao | the tracking number |
| Updates | GitHub Releases | the app version |

## On your computer

Settings, chats and keys are in the app's data folder (keys sealed with the system keychain), the
Brain in a folder you choose, plugins in `~/.hollo`. Voice logs record timings, never words.
