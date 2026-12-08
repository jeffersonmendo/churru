import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { ModeToggle } from "../components/mode-toggle";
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
}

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
