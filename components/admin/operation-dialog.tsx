"use client";
import { useCopy } from "@/i18n/use-copy";

import { useAdminFormat } from "@/i18n/use-admin-format";
import { useTranslations } from "next-intl";
import {
  useState,
  useTransition,
  useRef,
  useEffect,
  useContext,
  type ReactNode,
} from "react";
import { executeOperation } from "@/app/admin/actions";
import { operationSpec, type Operation } from "@/lib/admin/operations";
import {
  businessDate,
  parseMoney,
  record,
  rows,
  text,
  type Row,
} from "@/lib/admin/format";
import { FormField } from "./controls";
import { CompositeFields } from "./composite-fields";
import { ComboPriceAdjustment } from "./combo-price-adjustment";
import { ImageUpload } from "./image-upload";
import { uploadImage } from "@/lib/admin/upload-image";
import {
  Field,
  FieldLabel,
  FieldGroup,
  FieldSet,
  FieldLegend,
  FieldDescription,
  FieldContent,
} from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  FormOverlay,
  FormOverlayBody,
  FormOverlayFooter,
} from "./form-overlay";
import {
  visibleFields,
  fieldRows,
  usesLongForm,
  operationPrerequisite,
} from "@/lib/admin/form-layout";
import { validateOperation, operationFeedback } from "@/lib/admin/validation";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  CheckmarkCircle02Icon,
  Cancel01Icon,
} from "@hugeicons/core-free-icons";
import { operationIcon } from "./select-icons";
import { toast } from "@/components/ui/toast";
import { OrderWorkflowContext } from "./order-workflow-context";
import { OrderConfirmation } from "./order-confirmation";
export function OperationDialog({
  operation,
  initial = {},
  configuration = {},
  label,
  variant = "outline",
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
  className,
}: {
  operation: Operation;
  initial?: Record<string, unknown>;
  configuration?: Row;
  label?: ReactNode;
  variant?: "default" | "outline" | "ghost" | "destructive";
  open?: boolean;
  onOpenChange?: (value: boolean) => void;
  hideTrigger?: boolean;
  className?: string;
}) {
  const copy = useCopy();
  const workflow = useContext(OrderWorkflowContext);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;
  const [saving, setSaving] = useState(false);
  const spec = operationSpec(operation, copy);
  if (workflow && !hideTrigger)
    return (
      <Button
        variant={variant}
        className={className}
        onClick={() =>
          workflow.begin({
            operation,
            initial,
            label: typeof label === "string" ? label : spec.title,
          })
        }
      >
        <HugeiconsIcon
          icon={operationIcon(operation)}
          data-icon="inline-start"
          aria-hidden="true"
        />
        {label ?? spec.title}
      </Button>
    );
  const content = (
    <OperationForm
      key={`${operation}:${String(initial.p_order ?? initial.p_customer ?? initial.p_id ?? "")}`}
      operation={operation}
      initial={initial}
      configuration={configuration}
      onClose={() => setOpen(false)}
      onPendingChange={setSaving}
    />
  );
  return (
    <FormOverlay
      open={open}
      onOpenChange={setOpen}
      pending={saving}
      long={usesLongForm(operation, initial)}
      title={spec.title}
      description={spec.description}
      trigger={
        hideTrigger ? undefined : (
          <Button variant={variant} className={className}>
            <HugeiconsIcon
              icon={operationIcon(operation)}
              data-icon="inline-start"
              aria-hidden="true"
            />
            {label ?? spec.title}
          </Button>
        )
      }
    >
      {open && content}
    </FormOverlay>
  );
}

export function OperationForm({
  operation,
  initial,
  configuration,
  onClose,
  onPendingChange,
  onSuccess,
  workflow,
}: {
  operation: Operation;
  initial: Record<string, unknown>;
  configuration: Row;
  onClose: () => void;
  onPendingChange: (value: boolean) => void;
  onSuccess?: () => void | Promise<void>;
  workflow?: { order: Row; label: string };
}) {
  const copy = useCopy();
  const t = useTranslations("App");
  const spec = operationSpec(operation, copy);
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(
      spec.fields.map((field) => [
        field.key,
        initial[field.key] ??
          field.default ??
          (field.kind === "date"
            ? field.required
              ? businessDate()
              : ""
            : [
                  "tags",
                  "groups",
                  "consumables",
                  "purchase-items",
                  "hours",
                  "exceptions",
                ].includes(field.kind ?? "")
              ? []
              : field.kind === "boolean"
                ? false
                : ""),
      ]),
    ),
  );
  const { money } = useAdminFormat();
  const products = rows(configuration.products);
  const [comboAdjustmentMode, setComboAdjustmentMode] = useState<
    "percent" | "usd"
  >((Number(initial.price_adjustment_cents) || 0) !== 0 ? "usd" : "percent");
  const [editingTransferAmount, setEditingTransferAmount] = useState(false);
  let transferAmount: number | undefined;
  try {
    transferAmount = parseMoney(String(values.p_amount_cents ?? ""));
  } catch {
    /* Invalid amounts remain editable and are validated before submission. */
  }
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [imageFiles, setImageFiles] = useState<Record<string, File | null>>({});
  const uploadedImages = useRef<Record<string, { file: File; url: string }>>(
    {},
  );
  const [busy, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [validationAttempt, setValidationAttempt] = useState(0);
  const focusedAttempt = useRef(0);
  const [submitError, setSubmitError] = useState("");
  const showError = (description: string) => {
    setSubmitError(description);
    if (!workflow)
      toast.add({ type: "error", title: t("unableToSave"), description });
  };
  const [warning, setWarning] = useState<Row[]>([]);
  const directConfirmation = Boolean(
    workflow && ["advance", "manualCash"].includes(operation),
  );
  const [confirm, setConfirm] = useState(directConfirmation);
  const submitting = useRef(false);
  const fields = visibleFields(operation, { ...initial, ...values }).map(
    (field) => ({
      ...(spec.fields.find((localized) => localized.key === field.key) ??
        field),
      required: field.required,
      ...(operation === "issue" && field.key === "p_kind"
        ? {
            options: (
              spec.fields.find((localized) => localized.key === field.key)
                ?.options ?? []
            ).filter((option) =>
              field.options?.some((allowed) => allowed.value === option.value),
            ),
          }
        : {}),
    }),
  );
  const layout = fieldRows(
    fields.filter(
      (field) =>
        operation !== "combo" || field.key !== "price_adjustment_cents",
    ),
  );
  const form = useRef<HTMLFormElement>(null);
  const inOrderWorkflow = Boolean(workflow);
  useEffect(() => {
    if (!inOrderWorkflow) return;
    const frame = requestAnimationFrame(() => {
      form.current
        ?.querySelector<HTMLElement>(
          confirm ? "button" : "input:not([type=hidden]), textarea, button",
        )
        ?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [confirm, inOrderWorkflow]);
  useEffect(() => {
    if (
      busy ||
      !validationAttempt ||
      focusedAttempt.current === validationAttempt ||
      !Object.keys(errors).length
    )
      return;
    const frame = requestAnimationFrame(() => {
      const invalid = form.current?.querySelector<HTMLElement>(
        '[data-field-path][aria-invalid="true"]',
      );
      focusedAttempt.current = validationAttempt;
      (
        invalid?.querySelector<HTMLElement>('[contenteditable="true"]') ??
        invalid
      )?.focus();
      invalid?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [errors, busy, validationAttempt]);
  const change = (field: string, value: unknown) => {
    const next = { ...values, [field]: value };
    if (operation === "issue" && field === "p_kind") {
      next.p_public_message = "";
      next.p_received_cents = "";
      setErrors({});
    }
    setValues(next);
    setKey(crypto.randomUUID());
    // After a failed submission, keep the edited field's errors accurate while fixing it.
    setErrors((previous) => {
      const belongs = (key: string) =>
        key === field || key.startsWith(`${field}.`);
      if (!Object.keys(previous).some(belongs)) return previous;
      const parsed = validateOperation(operation, next);
      const updated = parsed.success
        ? {}
        : operationFeedback(operation, parsed.error.issues, copy).fields;
      return Object.fromEntries([
        ...Object.entries(previous).filter(([key]) => !belongs(key)),
        ...Object.entries(updated).filter(([key]) => belongs(key)),
      ]);
    });
  };
  const run = () => {
    if (submitting.current) return;
    submitting.current = true;
    startTransition(async () => {
      onPendingChange(true);
      setSubmitError("");
      setErrors({});
      try {
        const input = { ...values };
        for (const field of spec.fields) {
          const file = imageFiles[field.key];
          if (field.kind !== "image" || !file) continue;
          try {
            if (!field.image)
              throw new Error(t("imageStorageIsNotConfiguredForThisField"));
            if (uploadedImages.current[field.key]?.file !== file) {
              const url = await uploadImage(file, field.image.bucket);
              uploadedImages.current[field.key] = { file, url };
            }
            // Reuse each uploaded URL on RPC retries, preserving command idempotency.
            input[field.key] = uploadedImages.current[field.key].url;
          } catch (error) {
            const message =
              error instanceof Error
                ? copy(error.message)
                : t("unableToUploadTheImageRetryBeforeSaving");
            setErrors({ [field.key]: message });
            setValidationAttempt((attempt) => attempt + 1);
            showError(message);
            return;
          }
        }
        const result = await executeOperation(operation, key, input);
        if (!result.ok) {
          if (result.error) showError(result.error);
          else if (!result.errors) showError(t("unableToSave2"));
          setErrors(result.errors ?? {});
          if (result.errors) setValidationAttempt((attempt) => attempt + 1);
          return;
        }
        const data = record(result.data);
        if (data.requires_duplicate_review) {
          setWarning(rows(data.matches));
          showError(
            t("matchingBankTransfersExistCheckTheBankBeforeAcknowledging"),
          );
          return;
        }
        // Order workflows close on success; errors stay inline without covering the action footer.
        if (!workflow)
          toast.add({
            type: "success",
            title: t("changesSaved"),
            description: t("theWorkspaceNowReflectsTheUpdatedOperation"),
          });
        if (onSuccess) await onSuccess();
        else onClose();
      } catch {
        showError(t("connectionInterruptedRetryWithoutChangingTheFormToReuse"));
      } finally {
        submitting.current = false;
        onPendingChange(false);
      }
    });
  };
  if (workflow && confirm)
    return (
      <form
        ref={form}
        className="flex min-h-0 flex-1 flex-col overflow-clip"
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        <FormOverlayBody>
          <div className="flex flex-col gap-5" data-order-confirmation>
            <OrderConfirmation
              order={workflow.order}
              operation={operation}
              input={{ ...initial, ...values }}
            />
            {submitError && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{submitError}</AlertDescription>
              </Alert>
            )}
          </div>
        </FormOverlayBody>
        <FormOverlayFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => (directConfirmation ? onClose() : setConfirm(false))}
          >
            {t("goBack")}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? <Spinner data-icon="inline-start" /> : null}
            {busy
              ? t("saving")
              : t("confirmOrderAction", { action: workflow.label })}
          </Button>
        </FormOverlayFooter>
      </form>
    );
  return (
    <>
      <form
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const prerequisite = operationPrerequisite(operation, configuration);
          const parsed = validateOperation(operation, values);
          if (!parsed.success) {
            const feedback = operationFeedback(
              operation,
              parsed.error.issues,
              copy,
            );
            const fields = Object.fromEntries(
              Object.entries(feedback.fields).filter(([path]) => {
                const field = spec.fields.find(
                  (field) => field.key === path.split(".")[0],
                );
                return (
                  !field?.source || rows(configuration[field.source]).length > 0
                );
              }),
            );
            setErrors(fields);
            if (Object.keys(fields).length) {
              setValidationAttempt((attempt) => attempt + 1);
              return;
            }
            if (prerequisite) showError(copy(prerequisite));
            else if (feedback.workflow.length) showError(feedback.workflow[0]);
            return;
          }
          if (prerequisite) {
            showError(copy(prerequisite));
            return;
          }
          setErrors({});
          if (spec.confirm || workflow) setConfirm(true);
          else run();
        }}
        className="flex min-h-0 flex-1 flex-col overflow-clip"
      >
        <FormOverlayBody>
          <FieldSet disabled={busy} className="@container/field-group">
            <FieldLegend className="sr-only">{spec.title}</FieldLegend>
            {Object.keys(errors).length > 0 && (
              <FieldDescription role="status" aria-live="polite">
                {t("reviewTheHighlightedFieldsYourChangesHaveNotBeen")}{" "}
              </FieldDescription>
            )}
            {submitError && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{submitError}</AlertDescription>
              </Alert>
            )}
            {workflow && (
              <p className="text-sm text-muted-foreground">
                {t("orderActionReview")}
              </p>
            )}
            {!workflow &&
              operation === "advance" &&
              Boolean(initial.p_target) && (
                <p className="text-sm">
                  {t("nextStage")} <strong>{String(initial.p_target)}</strong>
                </p>
              )}
            <FieldGroup>
              {layout.map((row) => (
                <FieldGroup
                  key={row[0].key}
                  className={
                    row.length === 2
                      ? "@md/field-group:grid @md/field-group:grid-cols-2 @md/field-group:items-start @md/field-group:gap-x-5 @md/field-group:gap-y-3"
                      : undefined
                  }
                >
                  {row.map((field) => {
                    const pairedClass =
                      row.length === 2
                        ? "@md/field-group:row-span-2 @md/field-group:grid @md/field-group:grid-rows-subgrid"
                        : undefined;
                    if (
                      operation === "combo" &&
                      field.key === "price_adjustment_bps"
                    ) {
                      const adjustmentField =
                        comboAdjustmentMode === "usd"
                          ? spec.fields.find(
                              (f) => f.key === "price_adjustment_cents",
                            )!
                          : field;
                      return (
                        <ComboPriceAdjustment
                          key={field.key}
                          spec={adjustmentField}
                          mode={comboAdjustmentMode}
                          value={values[adjustmentField.key]}
                          error={errors[adjustmentField.key]}
                          onChange={(value) =>
                            change(adjustmentField.key, value)
                          }
                          onModeChange={(mode) => {
                            if (mode === comboAdjustmentMode) return;
                            setComboAdjustmentMode(mode);
                            setValues((previous) => ({
                              ...previous,
                              price_adjustment_bps: "0.00",
                              price_adjustment_cents: "0.00",
                            }));
                            setKey(crypto.randomUUID());
                            setErrors((previous) => {
                              const next = { ...previous };
                              delete next.price_adjustment_bps;
                              delete next.price_adjustment_cents;
                              return next;
                            });
                          }}
                        />
                      );
                    }
                    if (
                      operation === "declareZelle" &&
                      field.key === "p_amount_cents" &&
                      !editingTransferAmount &&
                      transferAmount !== undefined &&
                      transferAmount > 0
                    )
                      return (
                        <Field key={field.key} className={pairedClass}>
                          <FieldLabel>{t("transferAmount")}</FieldLabel>
                          <FieldContent className="gap-3">
                            <output
                              aria-label={t("transferAmount")}
                              className="text-lg font-semibold"
                            >
                              {money(transferAmount)}
                            </output>
                            <FieldDescription>
                              {t("transferAmountFromOrder")}
                            </FieldDescription>
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setEditingTransferAmount(true)}
                            >
                              {t("changeTransferAmount")}
                            </Button>
                          </FieldContent>
                        </Field>
                      );
                    if (field.kind === "image")
                      return (
                        <ImageUpload
                          key={field.key}
                          spec={field}
                          value={String(values[field.key] ?? "")}
                          onChange={(file) => {
                            setImageFiles((previous) => ({
                              ...previous,
                              [field.key]: file,
                            }));
                            delete uploadedImages.current[field.key];
                            change(field.key, file ? values[field.key] : "");
                          }}
                          error={errors[field.key]}
                          disabled={busy}
                        />
                      );
                    const options = field.source
                      ? rows(configuration[field.source]).map((row) => ({
                          value: text(row.id),
                          label: text(row.name),
                        }))
                      : undefined;
                    if (
                      [
                        "groups",
                        "consumables",
                        "purchase-items",
                        "hours",
                        "exceptions",
                      ].includes(field.kind ?? "")
                    )
                      return (
                        <CompositeFields
                          key={field.key}
                          operation={operation}
                          kind={field.kind!}
                          name={field.key}
                          label={field.label}
                          description={field.help}
                          errors={errors}
                          validationAttempt={validationAttempt}
                          value={values[field.key]}
                          onChange={(value) => change(field.key, value)}
                          products={products}
                        />
                      );
                    return (
                      <FormField
                        key={field.key}
                        spec={field}
                        value={values[field.key]}
                        className={pairedClass}
                        onChange={(value) => change(field.key, value)}
                        options={options}
                        error={errors[field.key]}
                      />
                    );
                  })}
                </FieldGroup>
              ))}
            </FieldGroup>
            {warning.length > 0 && (
              <Alert>
                <AlertTitle>{t("potentialMatchingTransfers")}</AlertTitle>
                <AlertDescription>
                  <ul>
                    {warning.map((m, i) => (
                      <li key={i}>
                        {t("receiptValueReferenceValue", {
                          v0: text(m.receipt_id),
                          v1: text(m.bank_reference),
                        })}
                      </li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}
          </FieldSet>
        </FormOverlayBody>
        <FormOverlayFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onClose}
          >
            <HugeiconsIcon
              icon={Cancel01Icon}
              data-icon="inline-start"
              aria-hidden="true"
            />
            {t("cancel")}{" "}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                data-icon="inline-start"
                aria-hidden="true"
              />
            )}
            {busy
              ? t("saving")
              : operation === "issue"
                ? copy("Send report")
                : t("saveChanges")}
          </Button>
        </FormOverlayFooter>
      </form>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirmThisOperation")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("valueThisActionIsRecordedInTheActivityLog", {
                v0: spec.description,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("goBack")}</AlertDialogCancel>
            <AlertDialogAction onClick={run}>{t("confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
