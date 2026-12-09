// Encryption for secrets stored in the database (Google refresh tokens). AES-256-GCM with a random 12-byte IV;
// the key is TOKEN_ENCRYPTION_KEY (32 bytes, base64). Stored as "v1:" + base64(iv | authTag | ciphertext).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const VERSION = 'v1:';

function key(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY ?? '';
  const k = Buffer.from(raw, 'base64');
  if (k.length !== 32) {
    throw Object.assign(new Error('TOKEN_ENCRYPTION_KEY must be 32 random bytes in base64 (see README → Google Calendar).'), { statusCode: 500 });
  }
  return k;
}

export const encryptionConfigured = (): boolean => Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? '', 'base64').length === 32;

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return VERSION + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function decrypt(stored: string): string {
  if (!stored.startsWith(VERSION)) throw new Error('Unknown encrypted value format');
  const buf = Buffer.from(stored.slice(VERSION.length), 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}
