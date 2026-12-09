# Microsoft 365 in Hollo

Hollo can read and change your Microsoft 365 calendar, Microsoft To Do and Outlook mail through
Microsoft Graph. This is the way in on Windows with the **new Outlook** (which can't be scripted),
and for anyone whose calendar lives in a work, school or personal Microsoft account.

Hollo is open source and has no Microsoft app of its own, so you make a small one, once. It takes
about five minutes and costs nothing.

## 1. Make the app

1. Open [entra.microsoft.com](https://entra.microsoft.com) (or portal.azure.com) and sign in with
   the account you will use, or any Microsoft account.
2. Go to **Identity → Applications → App registrations → New registration**.
3. Name: `Hollo`. Supported account types: **Accounts in any organizational directory and personal
   Microsoft accounts**. Leave Redirect URI empty. Press **Register**.
4. Copy the **Application (client) ID** from the Overview page.
5. Open **Authentication**. Under *Advanced settings*, set **Allow public client flows** to **Yes**,
   then **Save**. Hollo signs in with a code (the device-code flow) and keeps no secret.

You don't need to add API permissions by hand. Hollo asks for these when you sign in, and you agree
to them on Microsoft's page: `User.Read`, `Calendars.ReadWrite`, `Tasks.ReadWrite`, `Mail.Read` and
`offline_access` (to stay signed in).

## 2. Connect Hollo

1. In Hollo, open **Connections → Microsoft 365**. Paste the Client ID and turn it on. Leave
   *Tenant* empty, unless your organization tells you its tenant id.
2. In chat, say "sign in to Microsoft 365". Hollo shows a code. Open
   [microsoft.com/devicelogin](https://microsoft.com/devicelogin), enter the code and sign in.
3. Hollo tells you when it's connected.

## What Hollo can do

- Calendar: read the day or the week, add an event, move one, and delete one (deleting always asks
  you first). Repeating events are left to Outlook, so a whole series is never changed by mistake.
- To Do: read open tasks, add one with a due day or time, and mark one done.
- Mail: read the newest messages in the inbox. Mail is answered by a model on your computer only.

The sign-in is kept with your other settings on this computer. To disconnect, turn Microsoft 365
off in Connections and remove Hollo under *My apps* at
[myapps.microsoft.com](https://myapps.microsoft.com) or *Privacy → Apps and services* in your
Microsoft account.

Some organizations block the device-code sign-in. If Microsoft says so, ask your IT team, or use the
Outlook app on Windows (classic Outlook) or Apple Calendar on a Mac instead.
