import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/**
 * Local AES-256-GCM secret sealing backed by a user-only (0600) random keyfile in userData.
 * Used on macOS (where open-source / self-signed builds cannot persist Keychain ACLs across
 * updates without prompting on every release) and as a fallback when OS safeStorage is
 * unavailable. Windows continues to use DPAPI via Electron safeStorage silently.
 */
export const LOCAL_SECRET_PREFIX = 'local1:';

function loadOrCreateLocalKey(keyPath: string): Buffer {
  try {
    if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf-8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        try { fs.chmodSync(keyPath, 0o600); } catch { /* ignore on platforms without POSIX modes */ }
        return Buffer.from(hex, 'hex');
      }
    }
  } catch { /* fall through and create a fresh key */ }
  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  const key = crypto.randomBytes(32);
  const tmp = `${keyPath}.tmp`;
  fs.writeFileSync(tmp, key.toString('hex') + '\n', { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmp, keyPath);
  try { fs.chmodSync(keyPath, 0o600); } catch { /* ignore */ }
  return key;
}

export function encryptLocalSecrets(plaintext: string, keyPath: string): string {
  const key = loadOrCreateLocalKey(keyPath);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return LOCAL_SECRET_PREFIX + Buffer.concat([iv, tag, ciphertext]).toString('base64');
}

export function decryptLocalSecrets(sealed: string, keyPath: string): string | null {
  if (!sealed.startsWith(LOCAL_SECRET_PREFIX)) return null;
  if (!fs.existsSync(keyPath)) return null;
  const hex = fs.readFileSync(keyPath, 'utf-8').trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  const raw = Buffer.from(sealed.slice(LOCAL_SECRET_PREFIX.length), 'base64');
  if (raw.length < 28) return null;
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(hex, 'hex'), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
