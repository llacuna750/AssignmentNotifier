// Feature 6 demo: shows AES-256-GCM encryption used for Messenger secrets.
// Run from the project folder:  node server/aes-demo.js
import dotenv from "dotenv";
import {
  decryptMessengerSecret,
  encryptMessengerSecret,
} from "./modules/messenger/messenger.crypto.js";

dotenv.config();

const context = "demo-user-1:page-access-token";
const secret = "EAAG-demo-page-access-token-12345";

console.log("1. Plaintext secret :", secret);

const encrypted = encryptMessengerSecret(secret, context);
console.log("2. Encrypted (stored in the database):");
console.log("  ", encrypted);
console.log("   Format: version.iv.authTag.ciphertext (AES-256-GCM, random IV each time)");

const again = encryptMessengerSecret(secret, context);
console.log("3. Same secret encrypted again gives a different result:", again !== encrypted);

console.log("4. Decrypted with the right key:", decryptMessengerSecret(encrypted, context));

try {
  decryptMessengerSecret(encrypted, "another-user:page-access-token");
  console.log("5. Wrong context: DECRYPTED (this should not happen)");
} catch {
  console.log("5. Wrong context (another user): rejected");
}

try {
  const parts = encrypted.split(".");
  parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("AA") ? "BB" : "AA");
  decryptMessengerSecret(parts.join("."), context);
  console.log("6. Tampered data: DECRYPTED (this should not happen)");
} catch {
  console.log("6. Tampered ciphertext: rejected (GCM detects changes)");
}