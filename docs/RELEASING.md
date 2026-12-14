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

- **Windows**: works unsigned (SmartScreen warns on the first install). With a code-signing
  certificate, the updater also checks the publisher of every download.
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
