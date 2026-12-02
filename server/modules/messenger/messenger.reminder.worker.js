import * as MessengerRepository from "./messenger.repository.js";
import {
  formatPhtSqlDateTime,
  isMessengerWindowOpen,
  parsePhtSqlDateTime,
} from "./messenger.time.js";

const reminderIntervalMilliseconds = 10_000;
const oneDayMilliseconds = 24 * 60 * 60 * 1000;
const dueDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  month: "short",
  day: "numeric",
  year: "numeric",
});
const dueTimeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h12",
});
const loggedDueReminderTimes = new Map();

function isMessengerSendingConfigured() {
  return Boolean(
    process.env.META_MESSENGER_PAGE_ID &&
    process.env.META_MESSENGER_PAGE_ACCESS_TOKEN,
  );
}

function formatDueDate(value) {
  const dueInstant = parsePhtSqlDateTime(value);
  if (!dueInstant) return `${value} PHT`;
  return `${dueDateFormatter.format(dueInstant)} • ${dueTimeFormatter.format(dueInstant)} PHT`;
}

function formatTimeLeft(dueInstant, now = new Date()) {
  const deltaMilliseconds = dueInstant.getTime() - now.getTime();
  const totalMinutes = Math.ceil(Math.abs(deltaMilliseconds) / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  let duration;

  if (days) duration = hours ? `${days}d ${hours}h` : `${days}d`;
  else if (hours) duration = `${hours}h ${minutes}m`;
  else duration = `${minutes}m`;

  return deltaMilliseconds < 0 ? `Overdue by ${duration}` : duration;
}

function createReminderText(assignment, now = new Date()) {
  const dueInstant = parsePhtSqlDateTime(assignment.due_date);
  if (!dueInstant) throw new Error("The assignment deadline is invalid.");
  return [
    `⏰ Due Soon: ${assignment.title}`,
    `- Subject: ${assignment.subject_title || "Unknown subject"}`,
    `- Deadline: ${formatDueDate(assignment.due_date)}`,
    `- Time Left: ${formatTimeLeft(dueInstant, now)}`,
  ].join("\n");
}

async function sendReminder(assignment, database) {
  const pageId = process.env.META_MESSENGER_PAGE_ID;
  const pageAccessToken = process.env.META_MESSENGER_PAGE_ACCESS_TOKEN;
  const apiVersion = process.env.META_GRAPH_API_VERSION || "v27.0";
  if (String(assignment.messenger_page_id) !== String(pageId)) return false;
  if (!isMessengerWindowOpen(assignment.messenger_last_inbound_at)) return false;

  const dueInstant = parsePhtSqlDateTime(assignment.due_date);
  if (!dueInstant) return false;

  const endpoint = new URL(
    `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(pageId)}/messages`,
  );
  endpoint.searchParams.set("access_token", pageAccessToken);
  console.info(
    `[Messenger reminders] Dispatch started: assignment ${assignment.assignment_id}, slot ${assignment.slot_number}, reminder ${assignment.reminder_id} (due ${assignment.remind_at} PHT).`,
  );

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: { id: assignment.messenger_psid },
      messaging_type: "UPDATE",
      message: { text: createReminderText(assignment) },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    console.error(
      `Messenger reminder ${assignment.reminder_id} for assignment ${assignment.assignment_id} failed (HTTP ${response.status}):`,
      result?.error?.message || "Meta returned an error without a message.",
    );
    return false;
  }

  const sentAt = formatPhtSqlDateTime();
  const marked = await MessengerRepository.markReminderSent({
    reminderId: assignment.reminder_id,
    assignmentId: assignment.assignment_id,
    remindAt: assignment.remind_at,
    sentAt,
  }, database);
  if (!marked) {
    console.warn(
      `Messenger sent reminder ${assignment.reminder_id} for assignment ${assignment.assignment_id}, but its sent marker was not updated.`,
    );
  }
  return marked ? { sentAt } : false;
}

async function dispatchReminder(reminder) {
  let lock;
  try {
    lock = await MessengerRepository.acquireReminderLock(
      reminder.assignment_id,
      reminder.reminder_id,
    );
    if (!lock) return;

    const currentNow = new Date();
    const currentAssignment = await MessengerRepository.findReminderCandidateById({
      reminderId: reminder.reminder_id,
      assignmentId: reminder.assignment_id,
      pageId: process.env.META_MESSENGER_PAGE_ID,
      nowPht: formatPhtSqlDateTime(currentNow),
      windowSincePht: formatPhtSqlDateTime(new Date(currentNow.getTime() - oneDayMilliseconds)),
    }, lock.connection);
    const sent = currentAssignment
      ? await sendReminder(currentAssignment, lock.connection)
      : false;
    if (sent) {
      await lock.connection.commit();
      console.info(
        `[Messenger reminders] sent_at updated: assignment ${reminder.assignment_id}, slot ${reminder.slot_number}, reminder ${reminder.reminder_id} at ${sent.sentAt} PHT.`,
      );
    } else {
      await lock.connection.rollback();
    }
    lock.transactionOpen = false;
  } catch (error) {
    console.error(
      `Messenger reminder worker failed for reminder ${reminder.reminder_id} (assignment ${reminder.assignment_id}):`,
      error.message,
    );
  } finally {
    await MessengerRepository.releaseReminderLock(lock);
  }
}

async function runReminderCheck() {
  if (!isMessengerSendingConfigured()) return;

  try {
    const now = new Date();
    const nowPht = formatPhtSqlDateTime(now);
    const candidates = await MessengerRepository.findReminderCandidates({
      nowPht,
    });

    const dueReminderIds = new Set(candidates.map((reminder) => reminder.reminder_id));
    for (const loggedReminderId of loggedDueReminderTimes.keys()) {
      if (!dueReminderIds.has(loggedReminderId)) loggedDueReminderTimes.delete(loggedReminderId);
    }
    for (const reminder of candidates) {
      if (loggedDueReminderTimes.get(reminder.reminder_id) === reminder.remind_at) continue;
      console.info(
        `[Messenger reminders] Due: assignment ${reminder.assignment_id}, slot ${reminder.slot_number}, reminder ${reminder.reminder_id} at ${reminder.remind_at} PHT (detected ${nowPht} PHT).`,
      );
      loggedDueReminderTimes.set(reminder.reminder_id, reminder.remind_at);
    }

    const results = await Promise.allSettled(candidates.map(dispatchReminder));
    for (const result of results) {
      if (result.status === "rejected") {
        console.error("Messenger reminder dispatch failed:", result.reason?.message || result.reason);
      }
    }
  } catch (error) {
    console.error("Messenger reminder check failed:", error.message);
  }
}

function startMessengerReminderWorker() {
  if (!isMessengerSendingConfigured()) {
    console.info("Messenger reminder worker is idle until Page ID and Page access token are configured.");
    return;
  }

  void runReminderCheck();
  const interval = setInterval(() => void runReminderCheck(), reminderIntervalMilliseconds);
  interval.unref?.();
  console.info("Messenger reminder worker started; it checks due reminder slots every 10 seconds.");
}

export { startMessengerReminderWorker };
