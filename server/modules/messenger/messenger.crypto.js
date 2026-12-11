import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  scryptSync,
} from "node:crypto";

const keyPurpose = "AssignmentNotifier/Messenger credentials/v1";
let cachedEncryptionKey;
let cachedKeySource;

function getEncryptionKey() {
  const keySource = process.env.ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!keySource) {
    throw new Error("Messenger credential encryption requires ENCRYPTION_KEY or JWT_SECRET.");
  }

  if (keySource !== cachedKeySource) {
    cachedEncryptionKey = scryptSync(keySource, keyPurpose, 32);
    cachedKeySource = keySource;
  }
  return cachedEncryptionKey;
}

function encryptMessengerSecret(value, context) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error("Messenger credentials must be non-empty strings.");
  }
  if (typeof context !== "string" || !context) throw new Error("Messenger credential context is required.");

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

function decryptMessengerSecret(encryptedValue, context) {
  try {
    const [version, encodedIv, encodedTag, encodedCiphertext] = String(encryptedValue).split(".");
    if (version !== "v1" || !encodedIv || !encodedTag || !encodedCiphertext || !context) throw new Error();

    const decipher = createDecipheriv(
      "aes-256-gcm",
      getEncryptionKey(),
      Buffer.from(encodedIv, "base64url"),
    );
    decipher.setAAD(Buffer.from(context, "utf8")); 
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(encodedCiphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error("Saved Messenger credentials cannot be decrypted. Check the configured encryption key.");
  }
}

function hashMessengerVerifyToken(value) {
  return createHmac("sha256", getEncryptionKey())
    .update("verify-token\0", "utf8")
    .update(value, "utf8")
    .digest("hex");
}

export {
  decryptMessengerSecret,
  encryptMessengerSecret,
  hashMessengerVerifyToken,
};
