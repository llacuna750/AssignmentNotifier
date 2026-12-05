/**
 *
 *
 * * Responsibility: Receive HTTP requests,
 * * communicate with the service, and return HTTP responses.
 *
 *
 *
 */

import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import * as SubjectServices from "./subject.service.js";
import createError from "../helper/errorNamer.js";
import { recordAuditEvent } from "../audit/audit.service.js";

const controllerDir = path.dirname(fileURLToPath(import.meta.url));
const subjectUploadsDir = path.resolve(controllerDir, "../../uploads/subjects");
const maxLogoBytes = 5 * 1024 * 1024;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function decodeLogo(dataUrl) {
  if (dataUrl == null || dataUrl === "") return null;
  if (typeof dataUrl !== "string") {
    throw createError("The subject logo must be a PNG image.", 400);
  }

  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) {
    throw createError("The subject logo must be uploaded as a PNG image.", 400);
  }

  const imageBuffer = Buffer.from(match[1], "base64");
  if (imageBuffer.length > maxLogoBytes) {
    throw createError("The subject logo must be 5 MB or smaller.", 413);
  }
  if (imageBuffer.length < pngSignature.length || !imageBuffer.subarray(0, 8).equals(pngSignature)) {
    throw createError("The uploaded subject logo is not a valid PNG image.", 400);
  }

  return imageBuffer;
}

function parseSubjectId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw createError("Subject ID must be a positive integer.", 400);
  }
  return id;
}

async function storeLogo(dataUrl) {
  const imageBuffer = decodeLogo(dataUrl);
  if (!imageBuffer) return null;

  await mkdir(subjectUploadsDir, { recursive: true });
  const filename = `${randomUUID()}.png`;
  const filePath = path.join(subjectUploadsDir, filename);
  await writeFile(filePath, imageBuffer, { flag: "wx" });

  return {
    filePath,
    logoPath: `/uploads/subjects/${filename}`,
  };
}

function getStoredLogoFilePath(logoPath) {
  const match = /^\/uploads\/subjects\/([a-f0-9-]{36}\.png)$/i.exec(logoPath || "");
  return match ? path.join(subjectUploadsDir, match[1]) : null;
}

async function removeStoredLogo(logoPath) {
  const filePath = getStoredLogoFilePath(logoPath);
  if (filePath) await unlink(filePath).catch(() => {});
}

async function getSubjects(req, res, next) {
  try {
    const data = await SubjectServices.getUserSubjects(req.user.id);
    return res
      .status(200)
      .json({ success: true, message: "Your available subjects", data });
  } catch (error) {
    return next(error);
  }
}

async function createSubjects(req, res, next) {
  let storedLogo;
  try {
    storedLogo = await storeLogo(req.body?.logo_data_url);

    const result = await SubjectServices.addAssignment({
      ...req.body,
      user: req.user.id,
      logoPath: storedLogo?.logoPath ?? null,
    });
    const subject = Array.isArray(result) ? result[0] : result;
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "subject.created",
      targetType: "subject",
      targetId: subject?.id,
      details: { hasLogo: Boolean(storedLogo) },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      success: true,
      message: "Subject created successfully.",
      data: subject,
    });
  } catch (error) {
    if (storedLogo?.filePath) await unlink(storedLogo.filePath).catch(() => {});
    return next(error);
  }
}

async function updateSubject(req, res, next) {
  let storedLogo;
  try {
    const id = parseSubjectId(req.params.id);
    storedLogo = await storeLogo(req.body?.logo_data_url);

    const result = await SubjectServices.updateSubject(id, {
      ...req.body,
      user: req.user.id,
      logoPath: storedLogo?.logoPath ?? null,
    });

    if (result.previousLogoPath) {
      await removeStoredLogo(result.previousLogoPath);
    }
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "subject.updated",
      targetType: "subject",
      targetId: id,
      details: {
        fields: Object.keys(req.body || {}).filter((field) =>
          ["title", "instructor", "logo_data_url"].includes(field),
        ),
      },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Subject updated successfully.",
      data: result.subject,
    });
  } catch (error) {
    if (storedLogo?.filePath) await unlink(storedLogo.filePath).catch(() => {});
    return next(error);
  }
}

async function deleteSubject(req, res, next) {
  try {
    const id = parseSubjectId(req.params.id);
    const subject = await SubjectServices.deleteSubject(id, req.user.id);
    await removeStoredLogo(subject.logo_path);
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "subject.deleted",
      targetType: "subject",
      targetId: id,
      details: {},
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Subject deleted successfully.",
    });
  } catch (error) {
    return next(error);
  }
}

export { getSubjects, createSubjects, updateSubject, deleteSubject };
