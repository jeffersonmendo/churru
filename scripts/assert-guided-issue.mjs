import { expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

export async function assertGuidedIssue(policyPage, ownerRpc, items, origin) {
  const quote = await ownerRpc("quote_cart", { p_items: items });
  const issueOrder = await ownerRpc("admin_create_manual_order", {
    p_key: randomUUID(),
    p_phone: "+15550000100",
    p_items: items,
    p_quote_fingerprint: quote.fingerprint,
    p_payment_method: "zelle",
    p_tracking_token:
      randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""),
  });
  await ownerRpc("admin_record_zelle_declaration", {
    p_key: randomUUID(),
    p_order: issueOrder.order_id,
    p_amount_cents: quote.total_cents,
    p_payer_name: "Browser Issue Payer",
    p_reason: "Isolated browser test declaration",
  });
  await policyPage.goto(`${origin}/admin/orders/${issueOrder.order_id}`);
  await policyPage
    .getByRole("button", { name: "Report issue", exact: true })
    .click();
  const issueDialog = policyPage.getByRole("dialog", {
    name: "Report order issue",
    exact: true,
  });
  await expect(
    issueDialog.locator(
      '[data-slot="dialog-description"], [data-slot="drawer-description"]',
    ),
  ).toHaveCount(0);
  await expect(
    issueDialog.locator('[data-slot="field-description"]'),
  ).toHaveCount(0);
  const issueSelect = issueDialog.getByRole("combobox", {
    name: "Issue type",
    exact: true,
  });
  const note = issueDialog.getByLabel("Internal note", { exact: false });
  await expect
    .poll(async () =>
      Math.abs(
        (await issueSelect.boundingBox()).width -
          (await note.boundingBox()).width,
      ),
    )
    .toBeLessThan(1);
  await policyPage.screenshot({
    path: "/tmp/churru-compact-issue-desktop.png",
    animations: "disabled",
  });
  const selectIssue = async (name) => {
    await issueDialog
      .getByRole("combobox", { name: "Issue type", exact: true })
      .click();
    await policyPage.getByRole("option", { name, exact: true }).click();
  };
  await selectIssue("Payer Request");
  await expect(
    issueDialog.getByLabel("Customer-facing message", { exact: true }),
  ).toHaveCount(0);
  await expect(
    issueDialog.getByLabel("Total bank amount received (USD)", { exact: true }),
  ).toHaveCount(0);
  await expect(issueDialog.locator("output")).toHaveCount(0);
  await selectIssue("Underpayment");
  const received = issueDialog.getByLabel("Total bank amount received (USD)", {
    exact: true,
  });
  await expect
    .poll(async () =>
      Math.abs(
        (await issueSelect.boundingBox()).y - (await received.boundingBox()).y,
      ),
    )
    .toBeLessThan(1);
  await issueDialog
    .getByLabel("Total bank amount received (USD)", { exact: true })
    .fill(((quote.total_cents - 300) / 100).toFixed(2));
  await expect(issueDialog.locator("output")).toHaveCount(0);
  await issueSelect.click();
  await expect(policyPage.getByRole("option", { name: "Vehicle Color", exact: true })).toHaveCount(0);
  await policyPage.getByRole("option", { name: "Other", exact: true }).click();
  await expect(
    issueDialog.getByLabel("Customer-facing message", { exact: true }),
  ).toBeVisible();
  await issueDialog
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(issueDialog).toBeHidden();
  await policyPage.setViewportSize({ width: 390, height: 844 });
  await policyPage
    .getByRole("button", { name: "Report issue", exact: true })
    .click();
  await selectIssue("Payer Request");
  await expect(
    issueDialog.getByRole("button", { name: "Send report", exact: true }),
  ).toBeInViewport();
  await policyPage.screenshot({
    path: "/tmp/churru-guided-issue.png",
    animations: "disabled",
  });
  await issueDialog
    .getByRole("button", { name: "Send report", exact: true })
    .click();
  await expect(issueDialog).toBeHidden();
  const recordedIssue = await ownerRpc("admin_get_order", {
    p_order: issueOrder.order_id,
  });
  if (
    recordedIssue.issues.length !== 1 ||
    recordedIssue.issues[0].kind !== "payer_request" ||
    recordedIssue.issues[0].internal_note ||
    !recordedIssue.issues[0].public_message.includes(
      "nombre completo del titular",
    )
  )
    throw new Error(
      "Standard issue must submit without custom prose or an internal note",
    );
  await policyPage.setViewportSize({ width: 1440, height: 1000 });
  console.log(
    "PASS: guided issue form conditionally requests amounts/custom prose, omits message previews and submits without typing",
  );
  return issueOrder;
}

export async function assertCompactForms(page, origin) {
  await page.goto(`${origin}/admin/products`);
  await page.getByRole("button", { name: "Add category", exact: true }).click();
  const category = page.getByRole("dialog", {
    name: "Add category",
    exact: true,
  });
  await expect(
    category.locator('[data-slot="dialog-description"]'),
  ).toHaveCount(0);
  const name = category.getByLabel("Name", { exact: true });
  const slug = category.getByLabel("URL slug", { exact: true });
  const sort = category.getByLabel("Display order", { exact: true });
  await expect
    .poll(async () =>
      Math.abs((await name.boundingBox()).y - (await slug.boundingBox()).y),
    )
    .toBeLessThan(1);
  await expect
    .poll(
      async () =>
        (await sort.boundingBox()).width / (await name.boundingBox()).width,
    )
    .toBeGreaterThan(1.9);
  await page.screenshot({
    path: "/tmp/churru-compact-category.png",
    animations: "disabled",
  });
  await category.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(category).toBeHidden();
  await page.getByRole("button", { name: "Add product", exact: true }).click();
  const product = page.getByRole("dialog", {
    name: "Save product",
    exact: true,
  });
  await expect(product.locator('[data-slot="sheet-description"]')).toHaveCount(
    0,
  );
  const productName = product.getByLabel("Name", { exact: true });
  const description = product.getByLabel("Description", { exact: false });
  await expect(productName).not.toHaveAttribute("aria-describedby");
  await expect
    .poll(async () =>
      Math.abs(
        (await productName.boundingBox()).width -
          (await description.boundingBox()).width,
      ),
    )
    .toBeLessThan(1);
  const cost = product.getByLabel("Unit cost (USD)", { exact: true });
  const price = product.getByLabel("Selling price (USD)", { exact: true });
  await expect
    .poll(async () =>
      Math.abs((await cost.boundingBox()).y - (await price.boundingBox()).y),
    )
    .toBeLessThan(1);
  await page.screenshot({
    path: "/tmp/churru-compact-product.png",
    animations: "disabled",
  });
  await product.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(product).toBeHidden();
  console.log(
    "PASS: compact forms omit boilerplate, align paired inputs, and expand orphan fields",
  );
}
