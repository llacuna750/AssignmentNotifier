import * as MessengerRepository from "./messenger.repository.js";
import {
  formatPhtSqlDateTime,
  isMessengerWindowOpen,
  parsePhtSqlDateTime,
} from "./messenger.time.js";

const reminderIntervalMilliseconds = 60_000;
const oneDayMilliseconds = 24 * 60 * 60 * 1000;
const dueDateFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  dateStyle: "medium",
  timeStyle: "short",
});

let isRunning = false;

function isMessengerSendingConfigured() {
  return Boolean(
    process.env.META_MESSENGER_PAGE_ID &&
    process.env.META_MESSENGER_PAGE_ACCESS_TOKEN,
  );
}

function createReminderText(assignment) {
  const dueInstant = parsePhtSqlDateTime(assignment.due_date);
  const dueLabel = dueInstant ? dueDateFormatter.format(dueInstant) : `${assignment.due_date} PHT`;
  const subjectTitle = assignment.subject_title ? `${assignment.subject_title}: ` : "";
  return `Assignment reminder: ${subjectTitle}${assignment.title} is due ${dueLabel} PHT.`;
}

async function sendReminder(assignment) {
  const pageId = process.env.META_MESSENGER_PAGE_ID;
  const pageAccessToken = process.env.META_MESSENGER_PAGE_ACCESS_TOKEN;
  const apiVersion = process.env.META_GRAPH_API_VERSION || "v27.0";
  if (String(assignment.messenger_page_id) !== String(pageId)) return false;
  if (!isMessengerWindowOpen(assignment.messenger_last_inbound_at)) return false;

  const dueInstant = parsePhtSqlDateTime(assignment.due_date);
  const now = new Date();
  if (!dueInstant || dueInstant.getTime() <= now.getTime() || dueInstant.getTime() > now.getTime() + oneDayMilliseconds) {
    return false;
  }

  const endpoint = new URL(
    `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(pageId)}/messages`,
  );
  endpoint.searchParams.set("access_token", pageAccessToken);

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
      `Messenger reminder failed for assignment ${assignment.id} (HTTP ${response.status}):`,
      result?.error?.message || "Meta returned an error without a message.",
    );
    return false;
  }

  const marked = await MessengerRepository.markReminderSent({
    assignmentId: assignment.id,
    dueDate: assignment.due_date,
    sentAt: formatPhtSqlDateTime(),
  });
  if (!marked) {
    console.warn(
      `Messenger sent assignment ${assignment.id}, but its reminder marker was not updated; check for a due-date change.`,
    );
  }
  return marked;
}

async function runReminderCheck() {
  if (isRunning || !isMessengerSendingConfigured()) return;
  isRunning = true;

  try {
    const now = new Date();
    const candidates = await MessengerRepository.findReminderCandidates({
      pageId: process.env.META_MESSENGER_PAGE_ID,
      nowPht: formatPhtSqlDateTime(now),
      dueByPht: formatPhtSqlDateTime(new Date(now.getTime() + oneDayMilliseconds)),
      windowSincePht: formatPhtSqlDateTime(new Date(now.getTime() - oneDayMilliseconds)),
    });

    for (const assignment of candidates) {
      try {
        await sendReminder(assignment);
      } catch (error) {
        console.error(
          `Messenger reminder worker failed for assignment ${assignment.id}:`,
          error.message,
        );
      }
    }
  } catch (error) {
    console.error("Messenger reminder check failed:", error.message);
  } finally {
    isRunning = false;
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
  console.info("Messenger reminder worker started; it checks eligible assignments once per minute.");
}

export { startMessengerReminderWorker };
