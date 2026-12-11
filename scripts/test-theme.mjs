// Read-only browser checks: no staff login, database fixtures, or submitted forms.
import { chromium, expect } from "@playwright/test";

const origin = process.env.THEME_TEST_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw new Error("Refusing non-local app URL.");

const browser = await chromium.launch({ headless: true });
try {
  for (const locale of ["en", "es"]) {
    const context = await browser.newContext({
      colorScheme: "dark",
      viewport:
        locale === "es"
          ? { width: 390, height: 844 }
          : { width: 1440, height: 1000 },
    });
    await context.addCookies([
      { name: "NEXT_LOCALE", value: locale, url: origin },
    ]);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        /hydrat|Encountered a script tag/i.test(message.text())
      )
        errors.push(message.text());
    });
    const toggleName = locale === "es" ? "Cambiar tema" : "Change theme";
    const choose = async (name) => {
      await page.bringToFront();
      await page.getByRole("button", { name: toggleName, exact: true }).click();
      await page.getByRole("menuitemradio", { name, exact: true }).click();
      // Wait for the closing animation before interacting with the trigger again.
      await expect(
        page.locator('[data-slot="dropdown-menu-content"]'),
      ).toHaveCount(0);
    };
    const root = page.locator("html");
    await page.goto(`${origin}/login`);
    await expect(root).toHaveClass(/dark/);
    await expect(root).toHaveCSS("color-scheme", "dark");
    const darkBackground = await page
      .locator("body")
      .evaluate((el) => getComputedStyle(el).backgroundColor);

    await choose(locale === "es" ? "Claro" : "Light");
    await expect(root).not.toHaveClass(/dark/);
    await expect(root).toHaveCSS("color-scheme", "light");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("theme")))
      .toBe("light");
    expect(
      await page
        .locator("body")
        .evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe(darkBackground);
    await page.reload();
    await expect(root).not.toHaveClass(/dark/);

    await choose(locale === "es" ? "Oscuro" : "Dark");
    await expect(root).toHaveClass(/dark/);
    await page.reload();
    await expect(root).toHaveClass(/dark/);

    const secondPage = await context.newPage();
    await secondPage.goto(`${origin}/login`);
    await expect(secondPage.locator("html")).toHaveClass(/dark/);
    await choose(locale === "es" ? "Sistema" : "System");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("theme")))
      .toBe("system");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(root).not.toHaveClass(/dark/);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(root).toHaveClass(/dark/);
    await choose(locale === "es" ? "Claro" : "Light");
    await expect(secondPage.locator("html")).not.toHaveClass(/dark/);
    // Changing root locale remounts the provider on the client. Theme switching
    // alone used to pass while the executable bootstrap script warned here.
    await page.locator('a[href="/"]').click();
    await page.waitForURL(`${origin}/`);
    await page.locator(".store-header nav button").first().click();
    await expect(root).toHaveAttribute("lang", locale === "es" ? "en" : "es");
    expect(errors).toEqual([]);
    console.log(
      `Theme switching, persistence, system preference, and cross-tab sync passed (${locale}).`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}
