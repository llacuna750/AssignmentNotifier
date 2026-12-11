import AuthService from "./auth.service.js";
import jwt from "jsonwebtoken";
import { recordAuditEvent } from "../audit/audit.service.js";
import { countRecentByAction } from "../audit/audit.repository.js";

// Intrusion alert rule: 3 failed sign-ins from one IP within 5 minutes.
const intrusionFailureThreshold = 3;
const intrusionWindowMinutes = 5;

async function raiseIntrusionAlertIfNeeded(ipAddress) {
  if (!ipAddress) return;
  const failures = await countRecentByAction({
    action: "auth.login_failed",
    ipAddress,
    minutes: intrusionWindowMinutes,
  });
  if (failures < intrusionFailureThreshold) return;

  // Avoid flooding the audit log: one alert per IP per window.
  const alreadyAlerted = await countRecentByAction({
    action: "security.intrusion_alert",
    ipAddress,
    minutes: intrusionWindowMinutes,
  });
  if (alreadyAlerted > 0) return;

  await recordAuditEvent({
    action: "security.intrusion_alert",
    targetType: "security",
    details: {
      rule: "repeated_failed_login",
      failedAttempts: failures,
      windowMinutes: intrusionWindowMinutes,
    },
    ipAddress,
  });
}

const authCookieName = "accessToken";

function setAuthCookie(res, token) {
  // Keep the browser cookie's lifetime aligned with the JWT's exp claim.
  const expiresAt = jwt.decode(token)?.exp;
  const cookieOptions = {
    httpOnly: true, // Browser JavaScript cannot read the authentication token.
    secure: process.env.NODE_ENV === "production", // HTTPS only in production.
    sameSite: "lax", // Send on same-site requests and reduce cross-site request risk.
    path: "/", // Make the cookie available to all API routes.
  };

  if (expiresAt) {
    cookieOptions.maxAge = Math.max(0, expiresAt * 1000 - Date.now());
  }

  res.cookie(authCookieName, token, cookieOptions);
}

function clearAuthCookie(res) {
  // Cookie path and security attributes should match the ones used when setting it.
  res.clearCookie(authCookieName, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

const signUp = async (req, res, next) => {
  try {
    const result = await AuthService.signUp(req.body);
    setAuthCookie(res, result.token);
    await recordAuditEvent({
      actorUserId: result.user.id,
      action: "auth.signup_succeeded",
      targetType: "user",
      targetId: result.user.id,
      details: { role: result.user.role },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      success: true,
      message: "Account created successfully!",
      // Return the user profile only; the HttpOnly cookie holds the JWT.
      data: { user: result.user },
    });
  } catch (error) {
    next(error);
  }
};

const signIn = async (req, res, next) => {
  try {
    const result = await AuthService.signIn(req.body, req.ip);
    setAuthCookie(res, result.token);
    await recordAuditEvent({
      actorUserId: result.user.id,
      action: "auth.login_succeeded",
      targetType: "user",
      targetId: result.user.id,
      details: {},
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Signed in successfully!!",
      // Return the user profile only; the HttpOnly cookie holds the JWT.
      data: { user: result.user },
    });
  } catch (error) {
    if (error.auditReason) {
      await recordAuditEvent({
        action: error.auditReason === "lockout" ? "auth.login_locked" : "auth.login_failed",
        targetType: "account",
        details: { reason: error.auditReason },
        ipAddress: req.ip,
      });
      try {
        await raiseIntrusionAlertIfNeeded(req.ip);
      } catch (alertError) {
        console.error("Intrusion check failed:", alertError?.code || "unexpected");
      }
    }
    if (error.retryAfterSeconds) {
      res.set("Retry-After", String(error.retryAfterSeconds));
    }
    next(error);
  }
};

const signOut = async (req, res, next) => {
  try {
    clearAuthCookie(res);
    return res.status(200).json({
      success: true,
      message: "Signed out successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export { signUp, signIn, signOut };