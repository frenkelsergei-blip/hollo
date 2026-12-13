# WhatsApp line: your own WhatsApp number for Hollo

Forward a message from any WhatsApp group (the kindergarten group, the building committee) to a
WhatsApp number of your own, and Hollo on your computer finds the dates, reminders, tasks and
payments in it. It answers in WhatsApp with what it found, and each item waits for your **Yes**.
You can also simply write to it ("remind me to call the plumber at 5") or send a voice note.

It works the same on a Mac and on Windows, because Hollo doesn't need to read WhatsApp on the
computer. On a Mac you can also talk to Hollo in "Message yourself" (Connections → WhatsApp: chat
with Hollo), and the Telegram line (User guide, section 11) understands forwarded messages too.

## Before you start: what it takes

Everything belongs to you. The Hollo project runs no server and never sees your messages.

| You need | Cost | Why |
| --- | --- | --- |
| A second phone number for WhatsApp Business, or the free test number Meta gives your app | An eSIM or spare SIM, or free | A number can't be on your personal WhatsApp and on the API at once |
| A Meta developer app with the WhatsApp use case | Free | Meta's official WhatsApp Cloud API |
| A Cloudflare account (free plan) | Free | A tiny relay that receives messages while your computer is off |

Answers Hollo sends within 24 hours of your last message are free. Hollo only answers you, so it
stays inside that window.

**Meta's rules.** Since January 2026 Meta's WhatsApp Business terms limit general-purpose AI
assistants on business numbers, except where the law requires otherwise. A line that only answers
its owner is a personal setup that the terms don't clearly cover, and Meta could restrict the
number. You run it on your own number and make that call yourself.

## How it works

```
your phone ─► your business number ─► Meta ─► your relay (Cloudflare, your account)
                                                     ▲
Hollo on your computer asks the relay every few seconds ┘ and answers through Meta directly
```

Meta delivers messages to a public web address, which your computer isn't. The relay receives
each message, checks Meta's signature, and keeps it until Hollo picks it up; Hollo then deletes it
from the relay. Anything not picked up is deleted after 7 days. Delivery and read receipts are
never stored. Hollo answers only messages from the number you enter as your own; anyone else who
writes to the business number gets no answer.

## Set it up (about 20 minutes)

1. **Meta app.** At [developers.facebook.com/apps](https://developers.facebook.com/apps/) create an
   app and add the WhatsApp use case. In **WhatsApp → API Setup** add your second number (or keep
   the test number and add your own number as a recipient). Copy the **Phone number ID**.
2. **Permanent token.** In Business settings, create a **System user**, give it the app with
   `whatsapp_business_messaging` and `whatsapp_business_management`, and generate a token that
   doesn't expire. The token on the API Setup page expires within a day.
3. **App secret.** App settings → Basic → **App secret**.
4. In Hollo, **Connections → WhatsApp line**: enter your own WhatsApp number, the phone number ID,
   the token and the app secret, and turn it on.
5. **Relay.** In Cloudflare, create an API token with the **Edit Cloudflare Workers** template.
   Paste it in Connections → WhatsApp line and press **Set up my relay**. Hollo uses the token once
   to put the relay (`hollo-whatsapp-relay`) in your account and doesn't keep it.
6. **Webhook.** In the Meta app → **WhatsApp → Configuration**, paste the **Callback URL** and
   **Verify token** (Copy buttons in Connections), press Verify and save, then subscribe to the
   **messages** field.
7. From your own WhatsApp, write "hi" to the business number. Save it as a contact (for example
   "Hollo") so forwarding to it is quick.

### Setting up the relay yourself

If you'd rather not paste a Cloudflare token into Hollo, deploy the relay with Wrangler. The
source is `electron/engine/whatsappRelayWorker.ts` (the `RELAY_WORKER_SOURCE` string): save it as
`worker.js`, and next to it a `wrangler.toml`:

```toml
name = "hollo-whatsapp-relay"
main = "worker.js"
compatibility_date = "2025-01-01"

[[durable_objects.bindings]]
name = "BOX"
class_name = "Box"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["Box"]
```

Then `npx wrangler deploy`, and add three secrets with `npx wrangler secret put`: `APP_SECRET`
(your Meta app secret), and `VERIFY_TOKEN` and `RELAY_SECRET` (the **Copy Verify token** and
**Copy relay secret** buttons in Connections → WhatsApp line, shown once the line is turned on).
Paste the worker's address in **Relay address** and save.

## Using it

- **Forward** one or more messages from any chat. Messages forwarded together are read together.
  Add a few words right after them ("only the trip") and Hollo takes them as your note.
- Hollo replies with what it found, then one **Yes / No** card per item (calendar event, reminder,
  task). Nothing is saved until you press Yes.
- **Voice notes** are transcribed on your computer (needs ffmpeg).
- Pictures and files: Hollo reads their caption. Add a few words to tell it what matters.
- Your computer must be on for answers; messages sent while it's off wait in your relay and are
  answered when Hollo starts, within Meta's 24-hour window.

## Troubleshooting

| Connections shows | What to do |
| --- | --- |
| Next: set up your relay | Step 5 |
| Relay: refused Hollo's secret | Press **Set up again**: the relay and Hollo have different secrets |
| A Callback URL and Verify token to paste | Step 6, then write to the number |
| Meta says the callback couldn't be verified | Check the Verify token; the relay must be set up first |
| Test message doesn't arrive | Write to the business number first: Meta lets it answer only within 24 hours of your last message |
