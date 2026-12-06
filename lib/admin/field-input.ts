import type { InputHTMLAttributes } from "react";
import type { FieldSpec } from "./operations";

type InputAttributes = Pick<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "inputMode" | "min" | "max" | "step"
>;

/** React Aria includes seconds; our wall-time adapter deliberately accepts minute precision. */
export function calendarInputValue(
  value: { toString(): string } | null,
  dateTime = false,
) {
  const iso = value?.toString() ?? "";
  return dateTime ? iso.slice(0, 16) : iso;
}

/** Keep browser units aligned with validation: money is entered as dollars, not cents. */
export function fieldInputAttributes(field: FieldSpec): InputAttributes {
  switch (field.kind) {
    case "integer":
      return {
        type: "number",
        inputMode: "numeric",
        step: 1,
        min: field.min ?? -2147483647,
        max: field.max ?? 2147483647,
      };
    case "money":
      return {
        type: "number",
        inputMode: "decimal",
        step: "0.01",
        min: (field.min ?? 0) / 100,
        max: 21474836.47,
      };
    case "percent":
      return {
        type: "number",
        inputMode: "decimal",
        step: field.key === "tax_rate_bps" ? "0.001" : "0.01",
        min: field.min ?? 0,
        max: field.max ?? 100,
      };
    case "datetime":
      return { type: "datetime-local" };
    case "date":
    case "time":
    case "email":
    case "tel":
    case "url":
      return { type: field.kind };
    default:
      return { type: "text" };
  }
}

/** Numeric inputs allow editing signs/decimals, but not exponent notation or pasted words. */
export function acceptsNumericInput(field: FieldSpec, value: string): boolean {
  if (field.kind === "integer")
    return (field.min ?? -2147483647) < 0
      ? /^-?\d*$/.test(value)
      : /^\d*$/.test(value);
  if (
    (field.kind === "percent" || field.kind === "money") &&
    (field.min ?? 0) < 0
  )
    return /^-?\d*(\.\d*)?$/.test(value);
  if (field.kind === "money" || field.kind === "percent")
    return /^\d*(\.\d*)?$/.test(value);
  return true;
}
