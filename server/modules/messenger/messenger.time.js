const messengerTimeZone = "Asia/Manila";
const phtDateTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  calendar: "gregory",
  numberingSystem: "latn",
  timeZone: messengerTimeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function formatPhtSqlDateTime(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid PHT date-time value.");

  const parts = Object.fromEntries(
    phtDateTimeFormatter.formatToParts(date).map(({ type, value: part }) => [type, part]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export function parsePhtSqlDateTime(value) {
  const match = String(value ?? "").match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/,
  );
  if (!match) return null;

  const [, year, month, day, hour, minute, second] = match;
  const instant = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`);
  return Number.isFinite(instant.getTime()) ? instant : null;
}

export function isMessengerWindowOpen(lastInboundAt, now = new Date()) {
  const lastInbound = parsePhtSqlDateTime(lastInboundAt);
  if (!lastInbound) return false;
  const elapsedMilliseconds = now.getTime() - lastInbound.getTime();
  return elapsedMilliseconds >= 0 && elapsedMilliseconds < 24 * 60 * 60 * 1000;
}
