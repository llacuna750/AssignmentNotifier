/*
 *
 *
 * Responsibility: Handle business logic and validation.
 *
 *
 */

import * as AssignmentRepository from "./assignment.repository.js";

const appTimeZone = "Asia/Manila";

const createError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;

  return error;
};

function parsePositiveId(value, label) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw createError(`${label} must be a positive integer.`, 400);
  }
  return id;
}

function parseDueDate(value) {
  if (typeof value !== "string") {
    throw createError("A valid due date and time are required.", 400);
  }

  const parts = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (!parts) throw createError("A valid due date and time are required.", 400);

  const [year, month, day, rawHours, rawMinutes, rawSeconds] = parts.slice(1).map((part) => (
    part === undefined ? undefined : Number(part)
  ));
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw createError("A valid due date and time are required.", 400);
  }

  const hasTime = rawHours !== undefined;
  const hours = hasTime ? rawHours : 23;
  const minutes = hasTime ? rawMinutes : 59;
  const seconds = hasTime ? (rawSeconds ?? 0) : 59;
  if (hours > 23 || minutes > 59 || seconds > 59) {
    throw createError("Enter a valid due time.", 400);
  }

  const datePart = `${parts[1]}-${parts[2]}-${parts[3]}`;
  const timePart = [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
  return `${datePart} ${timePart}`;
}

function getLocalNow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    calendar: "gregory",
    numberingSystem: "latn",
    timeZone: appTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second}`;
}

// Retrieve all assignments
async function getAllAssignments(userId) {
  return await AssignmentRepository.findAll(userId, getLocalNow());
}

// Retrieve assignment by ID
async function getAssignmentById(id, userId) {
  const assignment = await AssignmentRepository.findByIdForUser(id, userId);
  return assignment;
}

async function createAssignment(params, userId) {
  const { title: rawTitle, due_date: rawDueDate, subject_id: rawSubjectId } = params || {};
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  if (!title || title.length > 150) {
    throw createError("Title must be between 1 and 150 characters.", 400);
  }
  const dueDate = parseDueDate(rawDueDate);
  const subjectId = parsePositiveId(rawSubjectId, "Subject ID");
  const assignmentCreate = await AssignmentRepository.createForUser(
    title,
    dueDate,
    subjectId,
    userId,
  );

  if (!assignmentCreate) {
    throw createError("Subject not found for this account.", 404);
  }
  return assignmentCreate;
}

async function updateAssignment(params, assignmentId, userId) {
  const { title: rawTitle, due_date: rawDueDate, subject_id: rawSubjectId, status } = params || {};
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  if (!title || title.length > 150) {
    throw createError("Title must be between 1 and 150 characters.", 400);
  }

  const id = parsePositiveId(assignmentId, "Assignment ID");
  const subjectId = parsePositiveId(rawSubjectId, "Subject ID");
  const dueDate = parseDueDate(rawDueDate);
  const allowedStatuses = new Set(["pending", "in_progress", "completed"]);
  if (!allowedStatuses.has(status)) {
    throw createError("Status must be pending, in_progress, or completed.", 400);
  }
  const localNow = getLocalNow(params?.time_zone);

  const updatedAssignment = await AssignmentRepository.updateForUser(
    id,
    title,
    dueDate,
    subjectId,
    status,
    userId,
    localNow,
  );

  if (!updatedAssignment) {
    throw createError("Assignment or subject not found for this account.", 404);
  }

  return updatedAssignment;
}

async function changeAssignmentActivity(params, assignmentId, userId) {
  const id = parsePositiveId(assignmentId, "Assignment ID");
  const action = params?.action;
  if (!["start", "pause", "complete"].includes(action)) {
    throw createError("Activity action must be start, pause, or complete.", 400);
  }

  const localNow = getLocalNow();
  const updatedAssignment = await AssignmentRepository.changeActivityForUser(
    id,
    userId,
    action,
    localNow,
  );

  if (!updatedAssignment) {
    throw createError("Assignment not found for this account.", 404);
  }
  return updatedAssignment;
}

async function deleteAssignmentById(id, userId) {
  const iD = Number(id);
  const isIdExist = (await getAllAssignments(userId)).some(
    (ob) => ob.id === iD,
  );

  if (!isIdExist) {
    throw createError(`ID: ${iD} not found`, 404);
  }

  const assignmentDelete = await AssignmentRepository.deleteByIdForUser(
    id,
    userId,
  );
  return assignmentDelete;
}

export {
  getAllAssignments,
  getAssignmentById,
  createAssignment,
  updateAssignment,
  changeAssignmentActivity,
  deleteAssignmentById,
};
