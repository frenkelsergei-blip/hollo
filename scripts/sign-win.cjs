// electron-builder calls this for every Windows file it signs (package.json → build.win.signtoolOptions.sign):
// Hollo.exe, the DLLs and .node modules next to it and in app.asar.unpacked, the installer and the
// uninstaller (build.win.signExts adds .dll and .node to the .exe files it signs by default).
//
// Windows Smart App Control runs an app it doesn't know yet only when every file it loads carries a
// valid signature from a certificate authority Windows trusts. A self-signed certificate doesn't
// count. So the certificate has to come from a real CA, with its key on a hardware or cloud token
// (Certum SimplySign, SSL.com eSigner, a USB token...). The token puts the certificate in the
// Windows certificate store; this finds it there by its SHA-1 thumbprint and signs with signtool.
//
//   WIN_SIGN_SHA1            thumbprint of the certificate in the store (no thumbprint → no signing)
//   WIN_SIGN_TIMESTAMP_URL   RFC 3161 timestamp server (default: Certum's)
//   WIN_SIGN_REQUIRED=1      stop the build instead of leaving files unsigned (release.yml sets it
//                            once a certificate is configured)
//   SIGNTOOL                 path to signtool.exe if it isn't found in the Windows SDK
//
// Files that already carry a valid signature (Microsoft's, for example) keep it.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_TIMESTAMP = 'http://time.certum.pl';
let warned = false;

/** signtool.exe from SIGNTOOL or the newest x64 Windows 10/11 SDK */
function findSigntool() {
  if (process.env.SIGNTOOL) return process.env.SIGNTOOL;
  const root = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Windows Kits', '10', 'bin');
  const versions = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => /^\d+\./.test(d)) : [];
  versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const v of versions) {
    const exe = path.join(root, v, 'x64', 'signtool.exe');
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error('signtool.exe not found: install the Windows SDK or set SIGNTOOL');
}

function hasValidSignature(signtool, file) {
  try {
    execFileSync(signtool, ['verify', '/pa', '/q', file], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** The signtool arguments, apart from the file: kept separate so tests can check them anywhere */
function signArgs({ sha1, timestamp, name, site }) {
  const args = ['sign', '/sha1', sha1, '/fd', 'sha256', '/tr', timestamp, '/td', 'sha256'];
  if (name) args.push('/d', name);
  if (site) args.push('/du', site);
  return args;
}

module.exports = async function sign(configuration) {
  const file = configuration.path;
  // electron-builder asks once per hash; Windows 10 and 11 only need SHA-256
  if (configuration.hash && configuration.hash !== 'sha256') return;
  const sha1 = (process.env.WIN_SIGN_SHA1 || '').replace(/[^0-9a-f]/gi, '');
  if (!sha1) {
    if (process.env.WIN_SIGN_REQUIRED === '1') throw new Error('WIN_SIGN_REQUIRED is set but WIN_SIGN_SHA1 is empty');
    if (!warned) {
      warned = true;
      console.log('  • no Windows signing certificate (WIN_SIGN_SHA1): files stay unsigned, Smart App Control will block them');
    }
    return;
  }
  if (process.platform !== 'win32') throw new Error('Windows files can only be signed on Windows (signtool)');
  const signtool = findSigntool();
  if (hasValidSignature(signtool, file)) return;
  const args = signArgs({
    sha1,
    timestamp: process.env.WIN_SIGN_TIMESTAMP_URL || DEFAULT_TIMESTAMP,
    name: configuration.name,
    site: configuration.site,
  });
  // Timestamp servers drop requests now and then: try three times before giving up
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      execFileSync(signtool, [...args, file], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
      if (!hasValidSignature(signtool, file)) throw new Error('signtool finished, but the signature does not verify');
      return;
    } catch (err) {
      last = String(err.stderr || err.stdout || err.message).trim();
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }
  throw new Error(`Signing ${path.basename(file)} failed: ${last}`);
};
module.exports.signArgs = signArgs;
