"use client";
import {
  useState,
  useTransition,
  useRef,
  useEffect,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { executeOperation } from "@/app/admin/actions";
import { operationSpec, type Operation } from "@/lib/admin/operations";
import { businessDate, record, rows, text, type Row } from "@/lib/admin/format";
import { FormField } from "./controls";
import { CompositeFields } from "./composite-fields";
import { FieldGroup, FieldError } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  FormOverlay,
  FormOverlayBody,
  FormOverlayFooter,
} from "./form-overlay";
import { formSteps, usesSheet } from "@/lib/admin/form-steps";
import { validateOperation } from "@/lib/admin/validation";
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
      onSuccess={() => setOpen(false)}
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
      trigger={<Button variant={variant}>{label ?? spec.title}</Button>}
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
  onSuccess,
  onPendingChange,
}: {
  operation: Operation;
  initial: Record<string, unknown>;
  configuration: Row;
  components: Row[];
  onSuccess: () => void;
  onPendingChange: (value: boolean) => void;
}) {
  const router = useRouter();
  const spec = operationSpec(operation);
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(
      spec.fields.map((field) => [
        field.key,
        initial[field.key] ??
          field.default ??
          (field.key === "p_id"
            ? crypto.randomUUID()
            : field.kind === "date"
              ? field.required
                ? businessDate()
                : ""
              : [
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
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [warning, setWarning] = useState<Row[]>([]);
  const [confirm, setConfirm] = useState(false);
  const steps = formSteps(operation, initial);
  const [step, setStep] = useState(0);
  const current = Math.min(step, steps.length - 1);
  const stepStatus = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    stepStatus.current?.focus({ preventScroll: true });
    stepStatus.current
      ?.closest('[data-slot="form-overlay-body"]')
      ?.scrollTo({ top: 0 });
  }, [current]);
  const next = () => {
    const result = validateOperation(operation, values);
    const issues = result.success
      ? []
      : result.error.issues.filter((issue) =>
          steps[current].fields.some((f) => f.key === issue.path[0]),
        );
    if (issues.length) {
      setErrors(
        Object.fromEntries(issues.map((i) => [String(i.path[0]), i.message])),
      );
      return;
    }
    setError("");
    setStep(current + 1);
  };
  const change = (field: string, value: unknown) => {
    setValues((v) => ({ ...v, [field]: value }));
    setKey(crypto.randomUUID());
    setErrors((v) => ({ ...v, [field]: "" }));
  };
  const run = () =>
    startTransition(async () => {
      onPendingChange(true);
      setError("");
      setErrors({});
      try {
        const result = await executeOperation(operation, key, values);
        if (!result.ok) {
          setError(result.error ?? "Unable to save.");
          setErrors(result.errors ?? {});
          const failed = steps.findIndex((s) =>
            s.fields.some((f) => result.errors?.[f.key]),
          );
          if (failed >= 0) setStep(failed);
          return;
        }
        const data = record(result.data);
        if (data.requires_duplicate_review) {
          setWarning(rows(data.matches));
          setError(
            "Matching bank transfers exist. Check the bank before acknowledging a legitimate separate transfer.",
          );
          return;
        }
        toast.add({
          type: "success",
          title: "Changes saved",
          description: "The workspace now reflects the updated operation.",
        });
        router.refresh();
        onSuccess();
      } catch {
        setError(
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
        onSubmit={(e) => {
          e.preventDefault();
          if (current < steps.length - 1) {
            next();
            return;
          }
          if (spec.confirm) setConfirm(true);
          else run();
        }}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        <FormOverlayBody>
          <fieldset disabled={busy} className="flex min-w-0 flex-col gap-6">
            {steps.length > 1 && (
              <p
                ref={stepStatus}
                tabIndex={-1}
                className="sr-only"
                aria-live="polite"
                data-slot="form-step-status"
              >
                Step {current + 1} of {steps.length}: {steps[current].title}
              </p>
            )}
            {operation === "advance" && Boolean(initial.p_target) && (
              <p className="text-sm">
                Next stage: <strong>{String(initial.p_target)}</strong>
              </p>
            )}
            <FieldGroup>
              {steps[current].fields.map((field) => {
                const options = field.source
                  ? rows(configuration[field.source]).map((r) => ({
                      value: text(r.id),
                      label: text(r.name),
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
                    <div key={field.key}>
                      <CompositeFields
                        operation={operation}
                        kind={field.kind!}
                        value={values[field.key]}
                        onChange={(value) => change(field.key, value)}
                        products={products}
                        components={components}
                      />
                      {errors[field.key] && (
                        <FieldError>{errors[field.key]}</FieldError>
                      )}
                    </div>
                  );
                return (
                  <FormField
                    key={field.key}
                    spec={field}
                    value={values[field.key]}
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
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </fieldset>
        </FormOverlayBody>
        <FormOverlayFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy || current === 0}
            onClick={() => {
              setError("");
              setStep(current - 1);
            }}
          >
            Back
          </Button>
          <Button type="submit" disabled={busy}>
            {busy && <Spinner data-icon="inline-start" />}
            {current < steps.length - 1
              ? "Next"
              : busy
                ? "Saving…"
                : "Save changes"}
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
