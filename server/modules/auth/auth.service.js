import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import UserRepository from "../users/user.repository.js";
import createError from "../helper/errorNamer.js";
import { getPasswordPolicyError } from "./password-policy.js";
import {
  clearFailedAttempts,
  getActiveLockout,
  recordFailedAttempt,
} from "./login-lockout.repository.js";

const fullNamePattern = /^(?=.*\p{L})[\p{L}\p{M} .’'-]+$/u;
const fullNameError =
  "Full name may contain letters, spaces, hyphens, apostrophes, and periods, but cannot include numbers.";
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const genericLoginError = "Unable to sign in with those details. Check your email and password.";
const dummyPasswordHashPromise = bcrypt.hash(randomBytes(32).toString("hex"), 12);

function createAuthError(message, statusCode, auditReason, retryAfterSeconds = null) {
  const error = createError(message, statusCode);
  error.auditReason = auditReason;
  if (retryAfterSeconds !== null) error.retryAfterSeconds = retryAfterSeconds;
  return error;
}

function createLockoutError(remainingSeconds) {
  const minutes = Math.max(1, Math.ceil(remainingSeconds / 60));
  const unit = minutes === 1 ? "minute" : "minutes";
  return createAuthError(
    `Unable to sign in with those details. Try again in about ${minutes} ${unit}.`,
    429,
    "lockout",
    remainingSeconds,
  );
}

async function signUp(userData) {
  const { name, email, password } = userData ?? {};
  const normalizedName = typeof name === "string" ? name.trim() : "";

  if (!normalizedName || !fullNamePattern.test(name)) {
    throw createError(fullNameError, 400);
  }

  const passwordError = getPasswordPolicyError(password);
  if (passwordError) throw createError(passwordError, 400);

  if (typeof email !== "string") {
    throw createError("A valid email is required.", 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail.length > 254 || !emailPattern.test(normalizedEmail)) {
    throw createError("A valid email is required.", 400);
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const userId = await UserRepository.create({
    name: normalizedName,
    email: normalizedEmail,
    password_hash: passwordHash,
  });

  const role = "staff";
  const token = jwt.sign({ userId, role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "1d",
  });

  return {
    token,
    user: {
      id: userId,
      name: normalizedName,
      email: normalizedEmail,
      role,
    },
  };
}

async function signIn(userData, ipAddress) {
  const email = typeof userData?.email === "string"
    ? userData.email.trim().toLowerCase()
    : "";
  const password = typeof userData?.password === "string"
    ? userData.password
    : "";

  const remainingSeconds = await getActiveLockout(email, ipAddress);
  if (remainingSeconds > 0) throw createLockoutError(remainingSeconds);

  const user = email ? await UserRepository.findByEmail(email) : null;
  const passwordHash = user?.password_hash || await dummyPasswordHashPromise;
  const passwordMatches = await bcrypt.compare(password, passwordHash);

  if (!user || !passwordMatches || !emailPattern.test(email)) {
    const lockoutSeconds = await recordFailedAttempt(email, ipAddress);
    if (lockoutSeconds > 0) throw createLockoutError(lockoutSeconds);
    throw createAuthError(genericLoginError, 401, "invalid_credentials");
  }

  await clearFailedAttempts(email, ipAddress);

  const role = user.role === "admin" ? "admin" : "staff";
  const token = jwt.sign({ userId: user.id, role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "1d",
  });

  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role,
    },
  };
}

async function changePassword(userId, currentPassword, newPassword) {
  if (typeof currentPassword !== "string" || !currentPassword) {
    throw createError("Enter your current password.", 400);
  }

  const passwordRecord = await UserRepository.findPasswordHashById(userId);
  if (!passwordRecord) throw createError("User account not found.", 404);

  const currentPasswordMatches = await bcrypt.compare(
    currentPassword,
    passwordRecord.password_hash,
  );
  if (!currentPasswordMatches) {
    throw createError("Current password is incorrect.", 400);
  }

  const passwordError = getPasswordPolicyError(newPassword);
  if (passwordError) throw createError(passwordError, 400);

  if (await bcrypt.compare(newPassword, passwordRecord.password_hash)) {
    throw createError("Choose a new password that differs from your current password.", 400);
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await UserRepository.updatePasswordHash(userId, passwordHash);
  return true;
}

async function signOut() {}

export default { signUp, signIn, changePassword, signOut };
