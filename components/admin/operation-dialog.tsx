"use client";
import {
  useState,
  useTransition,
  useRef,
  useEffect,
  type ReactNode,
} from "react";
import { executeOperation } from "@/app/admin/actions";
import { operationSpec, type Operation } from "@/lib/admin/operations";
import { businessDate, record, rows, text, type Row } from "@/lib/admin/format";
import { FormField } from "./controls";
import { CompositeFields } from "./composite-fields";
import { ImageUpload } from "./image-upload";
import { uploadImage } from "@/lib/admin/upload-image";
import {
  FieldGroup,
  FieldSet,
  FieldLegend,
  FieldDescription,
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
  usesSheet,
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
export function OperationDialog({
  operation,
  initial = {},
  configuration = {},
  label,
  variant = "outline",
  components = [],
}: {
  operation: Operation;
  initial?: Record<string, unknown>;
  configuration?: Row;
  label?: ReactNode;
  variant?: "default" | "outline" | "ghost" | "destructive";
  components?: Row[];
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const spec = operationSpec(operation);
  const content = (
    <OperationForm
      key={open ? "open" : "closed"}
      operation={operation}
      initial={initial}
      configuration={configuration}
      components={components}
      onClose={() => setOpen(false)}
      onPendingChange={setSaving}
    />
  );
  return (
    <FormOverlay
      open={open}
      onOpenChange={setOpen}
      pending={saving}
      long={usesSheet(operation, initial)}
      title={spec.title}
      description={spec.description}
      trigger={
        <Button variant={variant}>
          <HugeiconsIcon
            icon={operationIcon(operation)}
            data-icon="inline-start"
            aria-hidden="true"
          />
          {label ?? spec.title}
        </Button>
      }
    >
      {open && content}
    </FormOverlay>
  );
}

function OperationForm({
  operation,
  initial,
  configuration,
  components,
  onClose,
  onPendingChange,
}: {
  operation: Operation;
  initial: Record<string, unknown>;
  configuration: Row;
  components: Row[];
  onClose: () => void;
  onPendingChange: (value: boolean) => void;
}) {
  const spec = operationSpec(operation);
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
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [imageFiles, setImageFiles] = useState<Record<string, File | null>>({});
  const uploadedImages = useRef<Record<string, { file: File; url: string }>>(
    {},
  );
  const [busy, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [validationAttempt, setValidationAttempt] = useState(0);
  const focusedAttempt = useRef(0);
  const showError = (description: string) =>
    toast.add({ type: "error", title: "Unable to save", description });
  const [warning, setWarning] = useState<Row[]>([]);
  const [confirm, setConfirm] = useState(false);
  const fields = visibleFields(operation, initial);
  const form = useRef<HTMLFormElement>(null);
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
        : operationFeedback(operation, parsed.error.issues).fields;
      return Object.fromEntries([
        ...Object.entries(previous).filter(([key]) => !belongs(key)),
        ...Object.entries(updated).filter(([key]) => belongs(key)),
      ]);
    });
  };
  const run = () =>
    startTransition(async () => {
      onPendingChange(true);
      setErrors({});
      try {
        const input = { ...values };
        for (const field of spec.fields) {
          const file = imageFiles[field.key];
          if (field.kind !== "image" || !file) continue;
          try {
            if (!field.image)
              throw new Error(
                "Image storage is not configured for this field.",
              );
            if (uploadedImages.current[field.key]?.file !== file) {
              const url = await uploadImage(file, field.image.bucket);
              uploadedImages.current[field.key] = { file, url };
            }
            // Reuse each uploaded URL on RPC retries, preserving command idempotency.
            input[field.key] = uploadedImages.current[field.key].url;
          } catch (error) {
            const message =
              error instanceof Error
                ? error.message
                : "Unable to upload the image. Retry before saving.";
            setErrors({ [field.key]: message });
            setValidationAttempt((attempt) => attempt + 1);
            showError(message);
            return;
          }
        }
        const result = await executeOperation(operation, key, input);
        if (!result.ok) {
          if (result.error) showError(result.error);
          else if (!result.errors) showError("Unable to save.");
          setErrors(result.errors ?? {});
          if (result.errors) setValidationAttempt((attempt) => attempt + 1);
          return;
        }
        const data = record(result.data);
        if (data.requires_duplicate_review) {
          setWarning(rows(data.matches));
          showError(
            "Matching bank transfers exist. Check the bank before acknowledging a legitimate separate transfer.",
          );
          return;
        }
        toast.add({
          type: "success",
          title: "Changes saved",
          description: "The workspace now reflects the updated operation.",
        });
        onClose();
      } catch {
        showError(
          "Connection interrupted. Retry without changing the form to reuse the same request key.",
        );
      } finally {
        onPendingChange(false);
      }
    });
  const products = rows(configuration.products);
  return (
    <>
      <form
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const prerequisite = operationPrerequisite(
            operation,
            configuration,
            components,
          );
          const parsed = validateOperation(operation, values);
          if (!parsed.success) {
            const feedback = operationFeedback(operation, parsed.error.issues);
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
            if (prerequisite) showError(prerequisite);
            else if (feedback.workflow.length) showError(feedback.workflow[0]);
            return;
          }
          if (prerequisite) {
            showError(prerequisite);
            return;
          }
          setErrors({});
          if (spec.confirm) setConfirm(true);
          else run();
        }}
        className="flex min-h-0 flex-1 flex-col overflow-clip"
      >
        <FormOverlayBody>
          <FieldSet disabled={busy} className="@container/field-group">
            <FieldLegend className="sr-only">{spec.title}</FieldLegend>
            {Object.keys(errors).length > 0 && (
              <FieldDescription role="status" aria-live="polite">
                Review the highlighted fields. Your changes have not been saved.
              </FieldDescription>
            )}
            {operation === "advance" && Boolean(initial.p_target) && (
              <p className="text-sm">
                Next stage: <strong>{String(initial.p_target)}</strong>
              </p>
            )}
            <FieldGroup className="@md/field-group:grid @md/field-group:grid-cols-2">
              {fields.map((field) => {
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
                      components={components}
                    />
                  );
                return (
                  <FormField
                    key={field.key}
                    spec={field}
                    value={values[field.key]}
                    className={
                      ["textarea", "reason", "boolean", "url", "tags"].includes(
                        field.kind ?? "",
                      )
                        ? "@md/field-group:col-span-2"
                        : undefined
                    }
                    onChange={(value) => change(field.key, value)}
                    options={options}
                    error={errors[field.key]}
                  />
                );
              })}
            </FieldGroup>
            {warning.length > 0 && (
              <Alert>
                <AlertTitle>Potential matching transfers</AlertTitle>
                <AlertDescription>
                  <ul>
                    {warning.map((m, i) => (
                      <li key={i}>
                        Receipt {text(m.receipt_id)} · reference{" "}
                        {text(m.bank_reference)}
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
            Cancel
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
            {busy ? "Saving…" : "Save changes"}
          </Button>
        </FormOverlayFooter>
      </form>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm this operation</AlertDialogTitle>
            <AlertDialogDescription>
              {spec.description} This action is recorded in the activity log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction onClick={run}>Confirm</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
