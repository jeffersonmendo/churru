import type { Json } from "@/lib/database.types";
export type Row = { [key: string]: Json | undefined };
export function record(value: unknown): Row {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
}
export function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.map(record) : [];
}
export function text(value: unknown, fallback = "—"): string {
  return typeof value === "string" && value
    ? value
    : typeof value === "number"
      ? String(value)
      : fallback;
}
export function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
export function money(value: unknown, locale = "en-US") {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
  }).format(number(value) / 100);
}
export function label(value: unknown) {
  return text(value)
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
export function dateTime(value: unknown, locale = "en-US") {
  if (typeof value !== "string") return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : new Intl.DateTimeFormat(locale, {
        timeZone: "America/Los_Angeles",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(d);
}
export function businessDate(value = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}
export function parseMoney(value: string): number {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value.trim()))
    throw new Error(
      "Enter a nonnegative amount with at most two decimal places.",
    );
  const [whole, fraction = ""] = value.trim().split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents > 2147483647)
    throw new Error("Amount is too large.");
  return cents;
}
export function dollars(value: unknown) {
  return (number(value) / 100).toFixed(2);
}
export function parseSignedMoney(value: string): number {
  const trimmed = value.trim();
  return (
    parseMoney(trimmed.replace(/^-/, "")) * (trimmed.startsWith("-") ? -1 : 1)
  );
}
export function csvCell(value: unknown) {
  let content =
    typeof value === "object" && value !== null
      ? JSON.stringify(value)
      : String(value ?? "");
  if (typeof value === "string" && /^[\s]*[=+\-@]/.test(content))
    content = "'" + content;
  return '"' + content.replaceAll('"', '""') + '"';
}

export function nextDate(date: string) {
  return new Date(Date.parse(date + "T12:00:00Z") + 86400000)
    .toISOString()
    .slice(0, 10);
}
export function californiaMidnight(date: string) {
  const target = Date.parse(date + "T00:00:00Z");
  let result = target;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(result)).map((p) => [p.type, p.value]),
    );
    const local = Date.UTC(
      +parts.year,
      +parts.month - 1,
      +parts.day,
      +parts.hour,
      +parts.minute,
      +parts.second,
    );
    result = target - (local - result);
  }
  return new Date(result).toISOString();
}

export function californiaInput(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
export function californiaTimeToISO(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))
    throw new Error("Use a valid California date and time.");
  const target = Date.parse(value + ":00Z");
  if (Number.isNaN(target)) throw new Error("Invalid date and time.");
  let result = target;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  for (let i = 0; i < 4; i++) {
    const p = Object.fromEntries(
      formatter.formatToParts(new Date(result)).map((p) => [p.type, p.value]),
    );
    result =
      target -
      (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) -
        result);
  }
  const iso = new Date(result).toISOString();
  if (californiaInput(iso) !== value)
    throw new Error(
      "This California local time does not exist. Choose a time outside the daylight-saving transition.",
    );
  return iso;
}
