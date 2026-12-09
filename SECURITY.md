# Security

Hollo reads your mail, messages, files and calendar, and can act on your computer and your smart
home. A security problem in it can hurt the person using it, so please report one privately.

## Reporting a vulnerability

Use GitHub's private reporting: **Security → Report a vulnerability** on this repository
([direct link](https://github.com/frenkelsergei-blip/hollo/security/advisories/new)).
Please don't open a public issue for it.

Helpful to include: what an attacker can do, the steps to reproduce it, the version (Settings →
Updates) and the operating system.

You'll get an answer within a few days. Once a fix is released, the advisory is published with
credit to you, unless you'd rather not be named.

## Supported versions

Only the latest release gets security fixes. The app updates itself (Settings → Updates).

## What counts

Anything that lets text Hollo reads (a web page, an email, a message, a file, a plugin) make it act
without your OK, reach your data, or send private data to a cloud model or another service that
Hollo's settings say it should not. Also: the phone connection, plugins and MCP servers escaping
their limits, secrets stored or sent in the clear, and the updater.
