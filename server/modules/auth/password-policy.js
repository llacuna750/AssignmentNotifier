const strongPasswordPattern =
  /^(?=.*\p{Lu})(?=.*\p{Ll})(?=.*\p{N})(?=.*[^\p{L}\p{N}\s])[\s\S]{12,}$/u;

const passwordStrengthError =
  "Use at least 12 characters with an uppercase letter, a lowercase letter, a number, and a special character.";

function getPasswordPolicyError(password) {
  if (typeof password !== "string") return "Password is required.";
  if (Buffer.byteLength(password, "utf8") > 72) {
    return "Password must be no longer than 72 UTF-8 bytes.";
  }
  if (!strongPasswordPattern.test(password)) return passwordStrengthError;
  return null;
}

export { strongPasswordPattern, passwordStrengthError, getPasswordPolicyError };
