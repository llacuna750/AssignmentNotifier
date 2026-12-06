/*
 *
 *
 * Responsibility: Handle business logic and validation.
 *
 *
 */

import * as AssignmentRepository from "./assignment.repository.js";

const appTimeZone = "Asia/Manila";
const standardTaskTypes = new Set(["Assignment", "Activity", "PIT"]);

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
    year < 1000 ||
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

function parseRemindAt(value) {
  if (value === null || value === "") return null;
  if (typeof value !== "string") {
    throw createError("Enter a valid reminder date and time.", 400);
  }

  const parts = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!parts) throw createError("Enter a valid reminder date and time.", 400);

  const [, rawYear, rawMonth, rawDay, rawHours, rawMinutes, rawSeconds] = parts;
  const year = Number(rawYear);
  const month = Number(rawMonth);
  const day = Number(rawDay);
  const hours = Number(rawHours);
  const minutes = Number(rawMinutes);
  const seconds = Number(rawSeconds ?? "0");
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  if (
    year < 1000 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    hours > 23 || minutes > 59 || seconds > 59
  ) {
    throw createError("Enter a valid reminder date and time.", 400);
  }

  return `${rawYear}-${rawMonth}-${rawDay} ${rawHours}:${rawMinutes}:${String(seconds).padStart(2, "0")}`;
}

function assertReminderBeforeDue(remindAt, dueDate) {
  if (remindAt && remindAt > dueDate) {
    throw createError("The reminder time must be on or before the assignment deadline.", 400);
  }
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function parseTaskType(body, currentTaskType = "Assignment") {
  if (!hasOwn(body, "task_type")) return currentTaskType || "Assignment";

  const taskType = body.task_type;
  if (standardTaskTypes.has(taskType)) return taskType;
  if (taskType !== "Other") {
    throw createError("Choose Assignment, Activity, PIT, or Other as the task type.", 400);
  }

  const customTaskType = typeof body.custom_task_type === "string"
    ? body.custom_task_type.trim()
    : "";
  if (
    !customTaskType ||
    customTaskType.length > 80 ||
    /[\u0000-\u001f\u007f]/.test(customTaskType)
  ) {
    throw createError("Specify a task type between 1 and 80 characters.", 400);
  }
  return customTaskType;
}

function parseReminderSchedule(body, dueDate, { allowOmitted = false } = {}) {
  const hasCount = hasOwn(body, "reminder_count");
  const hasReminders = hasOwn(body, "reminders");
  if (!hasCount && !hasReminders) {
    if (hasOwn(body, "remind_at")) {
      const remindAt = parseRemindAt(body.remind_at);
      if (!remindAt) return [];
      assertReminderBeforeDue(remindAt, dueDate);
      return [{ slot_number: 1, remind_at: remindAt }];
    }
    return allowOmitted ? undefined : [];
  }

  if (!hasCount || !hasReminders) {
    throw createError("Reminder count and reminder slots must be provided together.", 400);
  }

  const reminderCount = body.reminder_count;
  if (!Number.isInteger(reminderCount) || reminderCount < 0 || reminderCount > 3) {
    throw createError("Reminder count must be 0, 1, 2, or 3.", 400);
  }
  if (!Array.isArray(body.reminders) || body.reminders.length !== reminderCount) {
    throw createError("The number of reminder slots must match the reminder count.", 400);
  }

  const remindersBySlot = new Map();
  for (const reminder of body.reminders) {
    const slotNumber = reminder?.slot_number;
    if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > reminderCount) {
      throw createError("Reminder slots must be numbered from 1 through the selected count.", 400);
    }
    if (remindersBySlot.has(slotNumber)) {
      throw createError("Each reminder slot number can only be used once.", 400);
    }

    const remindAt = parseRemindAt(reminder.remind_at);
    if (!remindAt) throw createError(`Set a date and time for reminder ${slotNumber}.`, 400);
    assertReminderBeforeDue(remindAt, dueDate);
    remindersBySlot.set(slotNumber, { slot_number: slotNumber, remind_at: remindAt });
  }

  return Array.from({ length: reminderCount }, (_, index) => {
    const slotNumber = index + 1;
    const reminder = remindersBySlot.get(slotNumber);
    if (!reminder) {
      throw createError("Reminder slots must be numbered from 1 through the selected count.", 400);
    }
    return reminder;
  });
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
  const taskType = parseTaskType(params || {});
  const reminders = parseReminderSchedule(params || {}, dueDate);
  const subjectId = parsePositiveId(rawSubjectId, "Subject ID");
  const assignmentCreate = await AssignmentRepository.createForUser(
    title,
    taskType,
    dueDate,
    subjectId,
    userId,
    reminders,
  );

  if (!assignmentCreate) {
    throw createError("Subject not found for this account.", 404);
  }
  return assignmentCreate;
}

async function updateAssignment(params, assignmentId, userId, partial = false) {
  const body = params || {};
  const id = parsePositiveId(assignmentId, "Assignment ID");
  const current = await AssignmentRepository.findByIdForUser(id, userId);
  if (!current) throw createError("Assignment not found for this account.", 404);

  const rawTitle = hasOwn(body, "title") ? body.title : partial ? current.title : undefined;
  const rawDueDate = hasOwn(body, "due_date") ? body.due_date : partial ? current.due_date : undefined;
  const rawSubjectId = hasOwn(body, "subject_id") ? body.subject_id : partial ? current.subject_id : undefined;
  const taskType = parseTaskType(body, current.task_type);
  const status = hasOwn(body, "status") ? body.status : partial ? current.status : undefined;
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  if (!title || title.length > 150) {
    throw createError("Title must be between 1 and 150 characters.", 400);
  }

  const subjectId = parsePositiveId(rawSubjectId, "Subject ID");
  const dueDate = parseDueDate(rawDueDate);
  const reminders = parseReminderSchedule(body, dueDate, { allowOmitted: true });
  const allowedStatuses = new Set(["pending", "in_progress", "completed"]);
  if (!allowedStatuses.has(status)) {
    throw createError("Status must be pending, in_progress, or completed.", 400);
  }
  const localNow = getLocalNow(body.time_zone);

  const updatedAssignment = await AssignmentRepository.updateForUser(
    id,
    title,
    taskType,
    dueDate,
    reminders,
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
