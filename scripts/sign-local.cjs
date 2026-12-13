// electron-builder runs this after packaging a Mac app (package.json → build.afterPack).
//
// macOS ties permissions (Full Disk Access, Automation, Microphone) to an app's signature. Without a
// certificate every build gets a new one, so every update loses them. GitHub releases are signed by
// release.yml; this gives a build made on your own Mac the same fixed signature, from the same free
// self-signed certificate in ~/.hollo-signing (docs/RELEASING.md). No Apple account, nothing to trust
// and no password prompt: the certificate is only opened in a throwaway keychain.
//
// No certificate on this computer → the build stays as it was. A certificate that doesn't work stops
// the build, so an app that would lose its permissions is never installed by mistake.
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });

/** The rule macOS remembers the app by: the same for every build signed with this certificate */
function requirement(appId, sha1) {
  return `identifier "${appId}" and certificate leaf = H"${sha1.toLowerCase()}"`;
}

function signApp(app, { appId, entitlements, dir }) {
  const p12 = path.join(dir, 'hollo-signing.p12');
  const password = fs.readFileSync(path.join(dir, 'password.txt'), 'utf-8').trim();
  const sha1 = new crypto.X509Certificate(fs.readFileSync(path.join(dir, 'cert.pem'))).fingerprint.replace(/:/g, '');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hollo-sign-'));
  const keychain = path.join(tmp, 'sign.keychain-db');
  const secret = crypto.randomBytes(16).toString('hex');
  try {
    run('security', ['create-keychain', '-p', secret, keychain]);
    run('security', ['unlock-keychain', '-p', secret, keychain]);
    run('security', ['import', p12, '-k', keychain, '-P', password, '-T', '/usr/bin/codesign']);
    run('security', ['set-key-partition-list', '-S', 'apple-tool:,apple:', '-s', '-k', secret, keychain]);
    run('codesign', ['--force', '--deep', '--options', 'runtime', '--timestamp=none', '--entitlements', entitlements, '--keychain', keychain, '-s', sha1, app]);
  } catch (err) {
    // execFileSync puts the whole command, passwords too, in its message: pass on only what it printed
    throw new Error(`Signing ${path.basename(app)} with the certificate in ${dir} failed: ${String(err.stderr || 'unknown error').trim()}`);
  } finally {
    try { run('security', ['delete-keychain', keychain]); } catch { /* never created */ }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  run('codesign', ['--verify', '--deep', '--strict', app]);
  const got = run('codesign', ['-d', '-r-', app]);
  const want = requirement(appId, sha1);
  if (!got.includes(want)) throw new Error(`${path.basename(app)} was signed, but not as ${want}`);
  return want;
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  // GitHub, or any build given a certificate: electron-builder signs it itself
  if (process.env.CSC_LINK || process.env.CSC_NAME || process.env.CI) return;
  const dir = process.env.HOLLO_SIGNING_DIR || path.join(os.homedir(), '.hollo-signing');
  if (!fs.existsSync(path.join(dir, 'hollo-signing.p12'))) {
    console.log('  • no local signing certificate: macOS will ask for Hollo’s permissions again after installing this build');
    return;
  }
  const { packager, appOutDir } = context;
  signApp(path.join(appOutDir, `${packager.appInfo.productFilename}.app`), {
    appId: packager.appInfo.macBundleIdentifier,
    entitlements: path.join(__dirname, '..', 'resources', 'entitlements.mac.plist'),
    dir,
  });
  console.log('  • signed with the local certificate, so macOS keeps Hollo’s permissions');
};
module.exports.requirement = requirement;
module.exports.signApp = signApp;
