import { test } from "node:test";
import assert from "node:assert/strict";
import { isTextIssue, issueActionTitle, issueAcknowledgement, issueResolutionText, issueResponsePrompt, validPaymentSearchResponse } from "../bot/issues";
import { issuePreview } from "../lib/order-issues";
import type { Order } from "../bot/types";

export const issueKinds = ["payer_request", "payer_mismatch", "payment_missing", "underpayment", "overpayment", "possible_duplicate", "late_payment", "review_overdue", "vehicle_color", "vehicle_model", "vehicle_details", "order_delay", "preparation_issue", "packing_issue", "pickup_issue", "other"];
const order = (patch: Partial<Order> = {}): Order => ({
  id: "order", order_number: 29, total_cents: 1800, received_cents: 0,
  refunded_cents: 0, balance_due_cents: 1800, status: "payment_review", payment_status: "review", ...patch,
} as Order);

test("all report types distinguish direct text, a payment acknowledgement and information", () => {
  for (const kind of issueKinds) {
    const text = ["payer_request", "payer_mismatch", "payment_missing", "vehicle_color", "vehicle_model", "vehicle_details"].includes(kind);
    assert.equal(isTextIssue(kind), text, kind);
    assert.equal(!!issueActionTitle(kind), text || kind === "underpayment", kind);
    assert.doesNotMatch(issueActionTitle(kind) ?? "", /Responder solicitud/);
  }
  assert.equal(isTextIssue("toString"), false);
});

test("correction requests and public previews ask only for the relevant data with an example", () => {
  for (const kind of ["payer_request", "payer_mismatch", "vehicle_color", "vehicle_model", "vehicle_details"]) {
    for (const text of [issueResponsePrompt(kind, 29), issuePreview(kind, 29, 1500)]) {
      assert.match(text, /Escribe solo/);
      assert.match(text, /Ejemplo:/);
      if (kind === "vehicle_color") assert.doesNotMatch(text, /marca|modelo/i);
      if (kind === "vehicle_model") assert.doesNotMatch(text, /color/i);
      if (kind.startsWith("payer")) assert.match(text, /No hagas otra transferencia/);
    }
  }
});

test("payment searches require the name, a positive amount and an approximate valid time", () => {
  for (const value of ["Jefferson López; $18.00; 9:30 p. m.", "Alex Smith\n18,50\n21:30", "Alex Smith; 18; 9pm"])
    assert.equal(validPaymentSearchResponse(value), true, value);
  for (const value of ["Jefferson López", "Alex; $18", "Alex; $0; 9pm", "Alex; $18; 25:99", "1234; $18; 9pm", "Alex; -18; 9pm"])
    assert.equal(validPaymentSearchResponse(value), false, value);
});

test("every manual resolution is specific, warm and never replays the old generic notice", () => {
  const bodies = issueKinds.map((kind) => issueResolutionText(kind, order()));
  assert.equal(new Set(bodies).size, issueKinds.length);
  for (const body of bodies) {
    assert.match(body, /Pedido #00029/);
    assert.doesNotMatch(body, /Resolvimos la incidencia|Puedes consultar el estado actualizado/);
    assert.doesNotMatch(body, /Tu pago está completo|Tu pago está verificado|Ya localizamos y verificamos/);
  }
  assert.match(issueResolutionText("vehicle_color", order()), /color/);
  assert.match(issueResolutionText("vehicle_model", order()), /marca y el modelo/);
  assert.match(issueResolutionText("vehicle_details", order()), /datos de tu vehículo/);
});

test("financial closure messages require ledger facts, not just an operator closing the issue", () => {
  const paid = order({ received_cents: 1800, balance_due_cents: 0, payment_status: "paid" });
  assert.match(issueResolutionText("underpayment", paid), /Tu pago está completo/);
  assert.match(issueResolutionText("payment_missing", paid), /Ya localizamos y verificamos/);
  assert.match(issueResolutionText("underpayment", order({ received_cents: 1200, balance_due_cents: 600 })), /\$6\.00/);
  for (const invalid of [order({ payment_status: "paid" }), order({ received_cents: 1800 }), order({ received_cents: 1800, payment_status: "refunded", refunded_cents: 1800 })])
    assert.doesNotMatch(issueResolutionText("underpayment", invalid), /Tu pago está completo/);
  for (const kind of ["overpayment", "possible_duplicate"]) {
    assert.doesNotMatch(issueResolutionText(kind, paid), /Reembolsos registrados|devolvimos/);
    assert.match(issueResolutionText(kind, order({ refunded_cents: 200 })), /Reembolsos registrados.*\$2\.00/);
  }
  assert.match(issueResolutionText("late_payment", order({ status: "cancelled" })), /Cancelado/);
});

test("payer correction acknowledgements reuse the ordinary correction flow", () => {
  assert.equal(issueAcknowledgement("payer_request"), issueAcknowledgement("payer_mismatch"));
  assert.match(issueAcknowledgement("payer_request"), /Actualizamos el titular para revisión/);
});


test("delay closure retains the reporting stage without claiming an unrecorded kitchen transition", () => {
  const messages = ["queued", "preparing", "packing", "ready"].map((stage) => issueResolutionText("order_delay", order(), stage));
  assert.equal(new Set(messages).size, 4);
  for (const message of messages) assert.doesNotMatch(message, /ya está listo|ya está en preparación/i);
});


test("operational closure shows the actual kitchen stage without repeating unrelated payment instructions", () => {
  const message = issueResolutionText("order_delay", order({ status: "confirmed", kitchen_status: "ready" }), "queued");
  assert.match(message, /espera antes de la preparación/);
  assert.match(message, /Estado del pedido: \*Listo para recoger\*/);
  assert.doesNotMatch(message, /Pago:|transferir/);
});
