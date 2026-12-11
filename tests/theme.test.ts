import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { ModeToggle, ThemeMenuItems } from "../components/mode-toggle";
import { DropdownMenu } from "../components/ui/dropdown-menu";
import { ThemeProvider } from "../components/theme-provider";
import en from "../messages/en.json";
import es from "../messages/es.json";

for (const [locale, messages] of Object.entries({ en, es })) {
  test(`theme selector has a translated accessible name during SSR (${locale})`, () => {
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        timeZone: "America/Los_Angeles",
        children: createElement(ModeToggle),
      }),
    );
    assert.ok(html.includes(`aria-label="${messages.App.toggleTheme}"`));
    assert.ok(html.includes('aria-haspopup="menu"'));
  });

  test(`shared theme options expose all three translated choices (${locale})`, () => {
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        timeZone: "America/Los_Angeles",
        children: createElement(DropdownMenu, {
          children: createElement(ThemeMenuItems),
        }),
      }),
    );
    assert.equal((html.match(/role="menuitemradio"/g) ?? []).length, 3);
    for (const key of [
      "appearance",
      "themeLight",
      "themeDark",
      "themeSystem",
    ] as const)
      assert.ok(html.includes(messages.App[key]), key);
  });
}

test("admin account menu hosts the shared theme options in an appearance submenu", () => {
  const source = readFileSync(
    new URL("../components/admin/account-menu.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /<DropdownMenuSubTrigger>[\s\S]*?t\("appearance"\)/);
  assert.match(source, /<DropdownMenuSubContent[^>]*>\s*<ThemeMenuItems \/>/);
});

test("theme provider emits the initial theme script without hiding its children", () => {
  const html = renderToStaticMarkup(
    createElement(ThemeProvider, {
      attribute: "class",
      defaultTheme: "system",
      enableSystem: true,
      disableTransitionOnChange: true,
      children: createElement("main", null, "Workspace"),
    }),
  );
  assert.ok(html.includes("<script"));
  assert.ok(html.includes("prefers-color-scheme"));
  assert.ok(html.includes("<main>Workspace</main>"));
});

test("client provider remount makes the already-executed bootstrap inert without hiding content", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    value: {},
    configurable: true,
  });
  try {
    const html = renderToStaticMarkup(
      createElement(ThemeProvider, {
        attribute: "class",
        defaultTheme: "system",
        enableSystem: true,
        scriptProps: { nonce: "test-nonce" },
        children: createElement("main", null, "Workspace"),
      }),
    );
    assert.ok(html.includes('type="application/x-next-themes"'));
    assert.ok(html.includes("prefers-color-scheme"));
    assert.ok(html.includes("<main>Workspace</main>"));
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
