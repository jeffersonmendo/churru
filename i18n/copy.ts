import type { createTranslator } from "next-intl";
import keys from "./copy-keys.json";

/** Only use for app-owned descriptors, never product names or customer-entered content. */
export type Copy = (
  message: string,
  values?: Record<string, string | number>,
) => string;
export const originalCopy: Copy = (message, values) =>
  message.replace(/\{(v\d+)\}/g, (token, key) =>
    String(values?.[key] ?? token),
  );

export function createCopy(t: ReturnType<typeof createTranslator>): Copy {
  return (message, values) => {
    const key = keys[message as keyof typeof keys];
    return key ? t(key, values) : message;
  };
}
