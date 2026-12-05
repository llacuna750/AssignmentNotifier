import UserService from "./user.service.js";
import { recordAuditEvent } from "../audit/audit.service.js";
import AuthService from "../auth/auth.service.js";

const getUsers = async (req, res, next) => {
  try {
    const users = await UserService.showAll();

    res.status(200).json({
      success: true,
      data: users,
    });
  } catch (error) {
    next(error);
  }
};

const getUser = async (req, res, next) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({
      success: false,
      message: "User ID must be a positive integer.",
    });
  }

  if (req.user.role !== "admin" && id !== Number(req.user.id)) {
    return res.status(403).json({
      success: false,
      message: "You can only access your own account.",
    });
  }

  try {
    const user = await UserService.findUserbyID(id);

    return res.status(200).json({
      success: true,
      message: "User is found🔥",
      data: user,
    });
  } catch (error) {
    next(error);
  }
};

const getMe = (req, res) =>
  res.status(200).json({
    success: true,
    data: req.user,
  });

const updateRole = async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({
      success: false,
      message: "User ID must be a positive integer.",
    });
  }

  try {
    const user = await UserService.changeRole(id, req.body?.role);
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "user.role_changed",
      targetType: "user",
      targetId: user.id,
      details: { role: user.role },
      ipAddress: req.ip,
    });
    return res.status(200).json({
      success: true,
      message: `Role updated to ${user.role === "admin" ? "Admin" : "Staff"}.`,
      data: user,
    });
  } catch (error) {
    return next(error);
  }
};

const changePassword = async (req, res, next) => {
  try {
    await AuthService.changePassword(
      req.user.id,
      req.body?.currentPassword,
      req.body?.newPassword,
    );
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "auth.password_changed",
      targetType: "user",
      targetId: req.user.id,
      details: {},
      ipAddress: req.ip,
    });
    return res.status(200).json({
      success: true,
      message: "Password changed successfully.",
    });
  } catch (error) {
    return next(error);
  }
};

export { getUsers, getUser, getMe, updateRole, changePassword };
