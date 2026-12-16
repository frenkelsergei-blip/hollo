// Lists every program file in a Windows build that Smart App Control would refuse: .exe, .dll and .node
// files (and anything else starting with the "MZ" program header) without a valid Authenticode signature.
//
//   node scripts/check-win-signatures.cjs release/win-unpacked "release/Hollo Setup 1.2.33.exe"
//   node scripts/check-win-signatures.cjs --strict release/win-unpacked     exit 1 if anything is unsigned
//
// Runs on Windows (it asks PowerShell's Get-AuthenticodeSignature, the same check Windows makes).
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PROGRAM_EXT = new Set(['.exe', '.dll', '.node', '.sys', '.ocx', '.cpl', '.scr']);

function isProgram(file) {
  if (PROGRAM_EXT.has(path.extname(file).toLowerCase())) return true;
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(2);
    fs.readSync(fd, buf, 0, 2, 0);
    fs.closeSync(fd);
    return buf.toString('latin1') === 'MZ';
  } catch {
    return false;
  }
}

function collect(target, out = []) {
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(target)) collect(path.join(target, name), out);
  } else if (stat.size > 64 && isProgram(target)) {
    out.push(target);
  }
  return out;
}

function signatures(files) {
  const list = path.join(require('node:os').tmpdir(), `hollo-sigcheck-${process.pid}.txt`);
  fs.writeFileSync(list, files.join('\n'), 'utf-16le');
  const script = `$ErrorActionPreference='Stop'; Get-Content -Encoding Unicode -LiteralPath '${list}' | ForEach-Object {
    $s = Get-AuthenticodeSignature -LiteralPath $_
    [pscustomobject]@{ file = $_; status = "$($s.Status)"; signer = "$($s.SignerCertificate.Subject)" }
  } | ConvertTo-Json -Compress`;
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 });
    const parsed = JSON.parse(out || '[]');
    return Array.isArray(parsed) ? parsed : [parsed];
  } finally {
    fs.rmSync(list, { force: true });
  }
}

function main() {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const targets = args.filter((a) => a !== '--strict');
  if (!targets.length) {
    console.error('usage: node scripts/check-win-signatures.cjs [--strict] <folder or file>...');
    process.exit(2);
  }
  if (process.platform !== 'win32') {
    console.error('check-win-signatures runs on Windows only');
    process.exit(2);
  }
  const files = targets.flatMap((t) => collect(path.resolve(t)));
  const results = signatures(files);
  const bad = results.filter((r) => r.status !== 'Valid');
  const signers = new Map();
  for (const r of results) if (r.status === 'Valid') signers.set(r.signer, (signers.get(r.signer) || 0) + 1);
  console.log(`${files.length} program files checked, ${files.length - bad.length} signed, ${bad.length} not`);
  for (const [signer, n] of signers) console.log(`  signed by ${signer}: ${n}`);
  for (const r of bad) console.log(`  NOT SIGNED (${r.status}): ${r.file}`);
  if (strict && bad.length) process.exit(1);
}

if (require.main === module) main();
module.exports = { collect, isProgram };
