import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const ALGORITHM = "aes-256-gcm";

function encryptionKey(secret) {
  if (!secret) throw new Error("SESSION_ENCRYPTION_KEY is required for public dashboard persistence.");
  return createHash("sha256").update(secret).digest();
}

export function sealSession(session, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(session), "utf8"), cipher.final()]);
  return JSON.stringify({
    version: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64")
  });
}

export function openSession(payload, secret) {
  const envelope = JSON.parse(payload);
  if (envelope.version !== 1) throw new Error("Unsupported owner session version.");
  const decipher = createDecipheriv(ALGORITHM, encryptionKey(secret), Buffer.from(envelope.iv, "base64"));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  return JSON.parse(Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64")),
    decipher.final()
  ]).toString("utf8"));
}

export async function loadSession(path, secret) {
  try {
    return openSession(await readFile(path, "utf8"), secret);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export async function saveSession(path, session, secret) {
  await mkdir(dirname(path), { recursive: true });
  const temporaryPath = `${path}.${process.pid}.tmp`;
  await writeFile(temporaryPath, sealSession(session, secret), { mode: 0o600 });
  await rename(temporaryPath, path);
}
