const businessErrors = {
  "Combo adjustment exceeds total": "comboAdjustmentExceedsTotal",
  "Customer is blocked": "customerBlocked",
  "Business is not accepting orders": "manualOrderBusinessNotAccepting",
  "Payment method unavailable": "manualOrderPaymentUnavailable",
  "Insufficient inventory": "manualOrderInsufficientInventory",
  "Kitchen wait limit reached": "manualOrderKitchenAtCapacity",
  "Selection quantity does not match combo group":
    "manualOrderSelectionQuantity",
  "Repeated selections are not allowed": "manualOrderRepeatedSelections",
  "Combo unavailable": "manualOrderComboUnavailable",
  "Selected product unavailable": "manualOrderProductUnavailable",
  "Product selling price is not configured": "manualOrderProductPriceMissing",
  "Order total must be positive": "manualOrderPositiveTotalRequired",
  "Required consumable unavailable": "manualOrderProductUnavailable",
} as const;

export function manualOrderErrorKey(error: { code: string; message: string }) {
  if (
    error.code === "22023" &&
    error.message === "Quote changed; customer approval required"
  )
    return "manualOrderQuoteChanged";
  // Only expose known business failures, never raw database errors or details.
  if (error.code === "P0001" && Object.hasOwn(businessErrors, error.message))
    return businessErrors[error.message as keyof typeof businessErrors];
  return "requestFailed";
}

const operationErrors = {
  "Resolve open order issues before advancing": "resolveIssuesBeforeAdvancing",
  "Issue type is not available for this order": "issueTypeChanged",
  "Received amount does not match issue type": "issueReceivedMismatch",
  "Received amount is less than recorded payments": "issueReceivedBelowLedger",
  "Pending declaration required": "issuePendingDeclarationRequired",
  "Matching bank transfer requires payment review":
    "issueDuplicateRequiresReview",
  "Customer has not arrived for pickup": "issuePickupRequired",
  "Order is no longer active": "issueOrderInactive",
  "Zelle issue requires a Zelle order": "issueZelleRequired",
  "Order is not confirmed": "orderNotConfirmed",
  "Order is not queued": "orderStageChanged",
  "Invalid kitchen transition": "orderStageChanged",
  "Collect outstanding payment before delivery": "collectBeforeDelivery",
  "A declaration is already pending": "transferAlreadyPending",
  "Zelle declaration is not allowed": "transferNotAllowed",
  "Future estimate required": "futureEstimateRequired",
  "Customer unavailable": "customerUnavailable",
} as const;
export function operationErrorKey(error: { code: string; message: string }) {
  if (error.code === "P0001" && Object.hasOwn(operationErrors, error.message))
    return operationErrors[error.message as keyof typeof operationErrors];
  if (error.code === "23514")
    return "thisChangeViolatesABusinessRuleCheckQuantitiesRequired";
  return manualOrderErrorKey(error);
}
