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
  await expect(issueDialog.locator("output")).toContainText(
    "nombre completo del titular",
  );
  await selectIssue("Underpayment");
  await issueDialog
    .getByLabel("Total bank amount received (USD)", { exact: true })
    .fill(((quote.total_cents - 300) / 100).toFixed(2));
  await expect(issueDialog.locator("output")).toContainText(
    "Quedan $3.00 pendientes",
  );
  await selectIssue("Vehicle Color");
  await expect(
    issueDialog.getByLabel("Total bank amount received (USD)", { exact: true }),
  ).toHaveCount(0);
  await expect(issueDialog.locator("output")).toContainText(
    "color de tu vehículo",
  );
  await selectIssue("Other");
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
    recordedIssue.issues[0].internal_note
  )
    throw new Error(
      "Standard issue must submit without custom prose or an internal note",
    );
  await policyPage.setViewportSize({ width: 1440, height: 1000 });
  console.log(
    "PASS: guided issue form conditionally requests amounts/custom prose, previews instructions and submits without typing",
  );
  return issueOrder;
}
