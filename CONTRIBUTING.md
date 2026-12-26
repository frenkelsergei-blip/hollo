# Contributing to Hollo

Thanks for helping. Hollo is a personal assistant that people trust with their messages, mail and
files, so changes are reviewed with care, but every kind of help is welcome: a bug report, an idea,
a fix, a translation, a plugin.

## Who can do what

This is how most open-source projects on GitHub work, and Hollo works the same way:

| | Anyone with a GitHub account | Maintainers |
|---|---|---|
| Open an issue (a bug, an idea, a question) | ✓ | ✓ |
| Comment on issues and pull requests | ✓ | ✓ |
| Fork the repository and open a pull request | ✓ | ✓ |
| Label issues, review and **merge** pull requests | | ✓ |
| Publish a release | | ✓ |

You don't need to ask for permission or be added to the project to contribute: fork it, change your
copy, and open a pull request. `main` is protected: changes reach it only through pull requests,
and a pull request is merged only when:

- the checks pass on **Windows and macOS** (type check, every test, a build), and
- a maintainer has reviewed it.

The first time you open a pull request, a maintainer approves running the checks on it. That is a
GitHub safety setting for public repositories, not a judgement of your change.

Security problems are the exception: report them privately, as [SECURITY.md](SECURITY.md) explains,
never in an issue.

## Issues

- **A bug**: use the *Bug report* form. Say what you did, what you expected, what happened, the
  version (Settings → About & updates) and the system (macOS or Windows). Leave out personal data:
  names, messages and keys from your chats don't belong in a public issue.
- **An idea**: use the *Idea* form. Describe the problem first, then the change you'd like.
- **Before a large pull request**, open an issue to agree on the direction. It saves you work if the
  change doesn't fit.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Set it up: `npm install`, then `npm run dev` (hot reload) or `npm start`.
3. Make the change. Keep a pull request to one subject.
4. Run the checks that CI runs:

   ```bash
   npm run typecheck
   npm run test:model-routing
   npm run test:coding
   npm run test:help
   npm run test:update
   npm run test:voice
   npm run test:meetings
   npm run test:characters
   npm run test:tab-bar
   npm run build
   ```

5. Open the pull request to `main` and fill in the template.

What makes a pull request easy to accept:

- **Both systems.** Hollo must work the same on macOS and Windows: paths, shell commands and anything
  that uses the system need a version for each, or are hidden where they can't work.
- **Privacy first.** Private reads (messages, mail, files, notes) stay on local models; sending,
  deleting and anything that can't be undone waits for the user's OK. Don't weaken these; the
  [security policy](SECURITY.md) lists what counts.
- **No personal data or secrets** in code, tests, fixtures or screenshots. Use made-up data (the dev
  mock has some).
- **Plain English** in the interface and the docs: short sentences, the words a user would use.
- **Docs with the feature.** A change people will notice updates the [README](README.md), the
  [user guide](docs/USER_GUIDE.md) and the in-app Help (`electron/engine/helpCenter.ts`; its guide
  links are checked by `npm run test:help`). If it changes the website, edit `docs/index.html`.
  The guide pages on the site are built from the Markdown: `node site/build-docs.mjs docs`.
- **Tests** for logic that can be tested without a window (most of `electron/engine/` is pure).

By contributing you agree that your work is released under the project's [MIT license](LICENSE). The
characters are the exception: a change to them is made under
[LICENSE-CHARACTERS.md](LICENSE-CHARACTERS.md), and by sending one you let the Hollo authors use it, change
it and license it in Hollo and in their other products.

The characters themselves (`src/components/avatar/companion`, every file whose first line says so) are made in
the private engine that the Hollo games share, and copied here with `npm run engine`. Send a change to them as
usual; a maintainer brings it into the engine.

## Plugins: built-in and from the community

There are two kinds of plugins, and they are added in different places:

- **Built-in plugins** come with Hollo and are part of this repository: the character maker, Inbox,
  Projects, Meetings and the others. Changing one is an ordinary pull request here.
- **Community plugins** are made by anyone, and don't need a change to the app. A plugin is a
  `plugin.json` (and an optional `screen.html`) that follows the schema in
  [docs/PLUGINS.md](docs/PLUGINS.md):
  - **In the app**: describe it in **Make a Space** (or ask in chat), review it, and share it as a
    file.
  - **As code**: write the manifest yourself, starting from the
    [example](docs/examples/plugins/hacker-news/plugin.json), and load it from `~/.hollo/plugins`.
  - **For everyone**: plugins for every Hollo user are listed in the Gallery, which has its own
    public repository, [hollo-gallery](https://github.com/frenkelsergei-blip/hollo-gallery), with
    its own contributing guide, the schema an app must follow, and the automated checks it must
    pass. An app that doesn't match the schema, or doesn't load and run in Hollo, isn't listed. See
    also [Share an app in the Gallery](docs/PLUGINS.md#share-an-app-in-the-gallery).

## Being kind

Be patient and respectful with everyone here: people new to open source, people whose English is a
second language, and people who disagree with you. Maintainers may hide comments or block accounts
that harass others.
