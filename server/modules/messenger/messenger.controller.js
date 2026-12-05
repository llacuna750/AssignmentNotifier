import * as MessengerService from "./messenger.service.js";

async function getStatus(req, res, next) {
  try {
    const data = await MessengerService.getStatus(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function saveConfig(req, res, next) {
  try {
    const data = await MessengerService.saveConfig(req.user.id, req.body);
    return res.status(200).json({
      success: true,
      message: "Messenger settings saved. Secret values are hidden after saving.",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function testConnection(req, res, next) {
  try {
    const data = await MessengerService.testConnection(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function createLinkChallenge(req, res, next) {
  try {
    const data = await MessengerService.createLinkChallenge(req.user.id);
    return res.status(201).json({
      success: true,
      message: "Send this one-time code to your Messenger Page to link your account.",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

async function updateReminderPreference(req, res, next) {
  try {
    const data = await MessengerService.setRemindersEnabled(
      req.user.id,
      req.body?.enabled,
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function unlinkAccount(req, res, next) {
  try {
    const data = await MessengerService.unlinkAccount(req.user.id);
    return res.status(200).json({
      success: true,
      message: "Messenger has been disconnected.",
      data,
    });
  } catch (error) {
    return next(error);
  }
}

export {
  getStatus,
  saveConfig,
  testConnection,
  createLinkChallenge,
  updateReminderPreference,
  unlinkAccount,
};
