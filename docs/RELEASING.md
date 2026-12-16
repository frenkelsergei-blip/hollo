# Releasing Hollo

Installed copies of Hollo update themselves from this repository's GitHub releases
(`electron/appUpdater.ts`, rules in `electron/engine/appUpdate.ts`). A release reaches users only
when a maintainer publishes it.

## Steps

1. Raise `version` in `package.json` (semver: `1.2.0`; a beta is `1.3.0-beta.1`) and merge to `main`.
2. Tag that commit and push the tag: `git tag v1.2.0 && git push origin v1.2.0`.
3. The **Release** workflow builds the installers on Windows and macOS, runs the tests, and uploads
   to a **draft** release: `Hollo-Setup-1.2.0.exe`, the DMGs and zips, `latest.yml`,
   `latest-mac.yml` and `.blockmap` files. The updater needs the `.yml` and `.blockmap` files:
   don't delete them.
4. Open the draft, write what's new in the description (Hollo shows it in Settings → Updates), try
   the installers, and press **Publish**. A tag with a dash is published as a pre-release, and only
   copies on the Beta channel get it.

## Going back

Settings → Updates → **Go back** installs the newest published release older than the running one,
so never delete old releases. To pull a bad release, mark it as a draft again (copies that haven't
updated yet won't get it) and publish a fixed higher version; copies that already have it get the
fix as a normal update.

## Signing

- **Windows**: unsigned builds install with a SmartScreen warning, but **Smart App Control blocks
  them outright** (it is on by default on new Windows 11 PCs). Smart App Control runs an app it
  doesn't know yet only if every .exe, .dll and .node file it loads has a valid signature from a
  certificate authority Windows trusts; a self-signed certificate doesn't count. Signing is ready
  in the build (`scripts/sign-win.cjs`, `build.win.signExts` in package.json) and switches on with
  a certificate:
  - Get a code-signing certificate whose key lives on a token or in the cloud, as all CAs now
    require (for one person outside the US and Canada, Certum's "Open Source Code Signing" with
    SimplySign is the cheapest; Azure Artifact Signing only takes individuals in the US and Canada).
  - Connect the token so the certificate shows up in the Windows certificate store, and copy its
    SHA-1 thumbprint (`certutil -user -store My`).
  - **On your own Windows PC**: `set WIN_SIGN_SHA1=<thumbprint>` then `npm run dist:win`. Every
    file is signed with `signtool` and timestamped (`WIN_SIGN_TIMESTAMP_URL`, Certum's by default).
  - **In the Release workflow**: add the `WIN_SIGN_SHA1` secret only once the runner can reach the
    token too; with it set, a file that can't be signed stops the build.
  - Check a build with `npm run check:win-signatures -- release/win-unpacked "release/Hollo Setup <version>.exe"`
    (Windows only). The Release workflow runs it after every Windows build: it reports unsigned files
    and, once signing is on, fails the run so the draft isn't published.
  - Running from source (`npm run dev`) loads Electron and native modules from `node_modules`, which
    aren't signed with your certificate, so it won't start while Smart App Control is on. Develop on a
    PC with Smart App Control off, or test the signed installer.
  With a signed build, the updater also checks the publisher of every download.
- **macOS**: unsigned builds update in "assisted" mode (Hollo downloads and opens the DMG). With an
  Apple Developer ID, add the secrets `MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD`, `APPLE_ID`,
  `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` to the repository; the workflow then signs and
  notarizes, and signed copies update fully on their own.
- **macOS without a Developer ID**: a self-signed code-signing certificate in `MAC_CERT_P12_BASE64` /
  `MAC_CERT_PASSWORD` (no `APPLE_*` secrets) is trusted on the build machine and signs every
  release. The app's identity then stays the same from one version to the next, so macOS keeps
  "Always Allow" for Keychain ("Hollo Safe Storage") and the privacy permissions after updates,
  instead of asking again each time. Gatekeeper still warns on the first install and updates
  stay "assisted". Use the same certificate for every release; keep its backup off the repo.
  Changing certificates makes macOS ask once more.
- **Builds made on your own Mac** (`npm run dist:mac`): `scripts/sign-local.cjs` signs them with the
  same certificate when `hollo-signing.p12`, `cert.pem` and `password.txt` are in `~/.hollo-signing`
  (or `HOLLO_SIGNING_DIR`). A local build and a GitHub release then count as the same app, so either
  can replace the other without macOS asking again. The build stops if the certificate doesn't work.

## Settings data

The settings file carries `schemaVersion`; every change to its shape is a numbered step in
`migrate()` in `electron/store.ts`, so a newer Hollo can always read an older file. A backup of the
settings is taken before each update (`<data folder>/backups`, newest 5 kept), and going back
restores the one taken while that version was running.
