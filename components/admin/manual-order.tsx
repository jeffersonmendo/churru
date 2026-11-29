"use client";
import { useState, useTransition, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { createManualOrder, quoteManualOrder } from "@/app/admin/actions";
import {
  rows,
  record,
  text,
  number,
  money,
  type Row,
} from "@/lib/admin/format";
import { Choice, FormField } from "./controls";
import {
  FormOverlay,
  FormOverlayBody,
  FormOverlayFooter,
} from "./form-overlay";
import { Button } from "@/components/ui/button";
import { PhoneInput } from "./phone-input";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldSet,
  FieldLegend,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
type CartLine = {
  id: string;
  combo_id: string;
  quantity: number;
  slots: Record<string, string[]>;
};
export function ManualOrder({ configuration }: { configuration: Row }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  return (
    <FormOverlay
      open={open}
      onOpenChange={setOpen}
      pending={saving}
      long
      title="New manual order"
      description="Enter the customer and combo selections together, then review the exact quote before creating the order."
      trigger={
        <Button>
          <HugeiconsIcon
            icon={Add01Icon}
            data-icon="inline-start"
            aria-hidden="true"
          />
          New manual order
        </Button>
      }
    >
      {open && (
        <Composer
          configuration={configuration}
          onComplete={() => setOpen(false)}
          onPendingChange={setSaving}
        />
      )}
    </FormOverlay>
  );
}
function ComboLineEditor({
  line,
  combos,
  products,
  onChange,
}: {
  line: CartLine;
  combos: Row[];
  products: Row[];
  onChange: (line: CartLine) => void;
}) {
  const [section, setSection] = useState("combo");
  const [page, setPage] = useState(0);
  const combo = combos.find((c) => c.id === line.combo_id);
  const groups = rows(combo?.groups).filter(
    (g) => g.selection_mode === "customer",
  );
  const group = groups.find((g) => g.id === section);
  const slots = line.slots[section] ?? [];
  const sections = [
    { value: "combo", label: "Combo type & quantity" },
    ...groups.map((g) => ({
      value: text(g.id),
      label: `${text(g.name)} · ${(line.slots[text(g.id)] ?? []).filter(Boolean).length}/${number(g.quantity)} selected`,
    })),
  ];
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Configure this combo</FieldLabel>
        <Choice
          label="Combo section"
          options={sections}
          value={group ? section : "combo"}
          onChange={(v) => {
            setSection(v);
            setPage(0);
          }}
        />
      </Field>
      {!group ? (
        <>
          <Field>
            <FieldLabel>Combo type</FieldLabel>
            <Choice
              label="Combo type"
              value={line.combo_id}
              options={combos.map((c) => ({
                value: text(c.id),
                label: `${text(c.name)} · ${money(c.base_price_cents)}`,
              }))}
              onChange={(id) => {
                const c = combos.find((c) => c.id === id);
                onChange({
                  ...line,
                  combo_id: id,
                  slots: Object.fromEntries(
                    rows(c?.groups)
                      .filter((g) => g.selection_mode === "customer")
                      .map((g) => [
                        text(g.id),
                        Array(number(g.quantity)).fill(""),
                      ]),
                  ),
                });
                setSection("combo");
              }}
            />
          </Field>
          <FormField
            spec={{
              key: "quantity",
              label: "Number of identical combos",
              kind: "integer",
              required: true,
              min: 1,
              max: 50,
            }}
            value={line.quantity}
            onChange={(value) => onChange({ ...line, quantity: Number(value) })}
          />
          {groups.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setSection(text(groups[0].id))}
            >
              Choose {text(groups[0].name).toLowerCase()}
            </Button>
          )}
          {rows(combo?.groups)
            .filter((g) => g.selection_mode === "fixed")
            .map((g) => (
              <p key={text(g.id)} className="text-sm text-muted-foreground">
                {number(g.quantity)} × {text(g.name)} included automatically
              </p>
            ))}
        </>
      ) : (
        <FieldSet>
          <FieldLegend variant="label" className="sr-only">
            {text(group.name)}
          </FieldLegend>
          <FieldDescription>
            {group.allow_repeats
              ? "Repeated flavors are allowed."
              : "Choose different options in this group."}
          </FieldDescription>
          <FieldGroup>
            {slots.slice(page * 4, page * 4 + 4).map((value, i) => {
              const slot = page * 4 + i;
              return (
                <Field key={slot}>
                  <FieldLabel>
                    {text(group.name)} {slot + 1}
                  </FieldLabel>
                  <Choice
                    label={`${text(group.name)} ${slot + 1}`}
                    value={value}
                    options={rows(group.options)
                      .map((o) => products.find((p) => p.id === o.product_id))
                      .filter(
                        (p): p is Row => !!p && !!p.active && !p.archived_at,
                      )
                      .map((p) => ({ value: text(p.id), label: text(p.name) }))}
                    onChange={(id) =>
                      onChange({
                        ...line,
                        slots: {
                          ...line.slots,
                          [section]: slots.map((v, index) =>
                            index === slot ? id : v,
                          ),
                        },
                      })
                    }
                  />
                </Field>
              );
            })}
            {slots.length > 4 && (
              <div className="flex items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={page === 0}
                  onClick={() => setPage(page - 1)}
                >
                  Previous options
                </Button>
                <span className="text-sm">
                  {page + 1} / {Math.ceil(slots.length / 4)}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  disabled={(page + 1) * 4 >= slots.length}
                  onClick={() => setPage(page + 1)}
                >
                  Next options
                </Button>
              </div>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const index = groups.findIndex((g) => g.id === section);
                setSection(
                  index < groups.length - 1
                    ? text(groups[index + 1].id)
                    : "combo",
                );
                setPage(0);
              }}
            >
              {groups.findIndex((g) => g.id === section) < groups.length - 1
                ? "Next selection group"
                : "Back to combo details"}
            </Button>
          </FieldGroup>
        </FieldSet>
      )}
    </FieldGroup>
  );
}
function Composer({
  configuration,
  onComplete,
  onPendingChange,
}: {
  configuration: Row;
  onComplete: () => void;
  onPendingChange: (value: boolean) => void;
}) {
  const router = useRouter();
  const combos = rows(configuration.combos).filter(
    (c) => c.active && !c.archived_at,
  );
  const products = rows(configuration.products);
  const methods = rows(configuration.payment_methods).filter((m) => m.enabled);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [phone, setPhone] = useState("");
  const [method, setMethod] = useState(text(methods[0]?.code, ""));
  const [quote, setQuote] = useState<Row>({});
  const [approved, setApproved] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (Object.keys(errors).length)
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [errors]);
  const showError = (description: string) =>
    toast.add({
      type: "error",
      title: "Unable to complete the order",
      description,
    });
  const [pending, startTransition] = useTransition();
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [phase, setPhase] = useState(0);
  const [lineIndex, setLineIndex] = useState(0);
  const [reviewPage, setReviewPage] = useState(0);
  const stepStatus = useRef<HTMLParagraphElement>(null);
  const [token] = useState(() =>
    btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", ""),
  );
  useEffect(() => {
    stepStatus.current?.focus({ preventScroll: true });
    stepStatus.current
      ?.closest('[data-slot="form-overlay-body"]')
      ?.scrollTo({ top: 0 });
  }, [phase]);
  const changed = () => {
    setQuote({});
    setApproved(false);
    setKey(crypto.randomUUID());
  };
  const items = () =>
    lines.map((line) => ({
      combo_id: line.combo_id,
      quantity: line.quantity,
      selections: Object.entries(line.slots).flatMap(([group_id, slots]) =>
        Object.entries(
          slots.reduce<Record<string, number>>((a, id) => {
            if (id) a[id] = (a[id] ?? 0) + 1;
            return a;
          }, {}),
        ).map(([product_id, quantity]) => ({ group_id, product_id, quantity })),
      ),
    }));
  const review = () =>
    startTransition(async () => {
      setApproved(false);
      setQuote({});
      try {
        const result = await quoteManualOrder(items());
        if (!result.ok) {
          showError(
            result.error ?? "Complete every combo and selection group.",
          );
          return;
        }
        setQuote(record(result.data));
        setReviewPage(0);
        setPhase(1);
      } catch {
        showError("Unable to load a current quote. Try again.");
      }
    });
  const save = () =>
    startTransition(async () => {
      onPendingChange(true);
      try {
        const result = await createManualOrder(key, {
          p_phone: phone,
          p_items: items(),
          p_payment_method: method,
          p_quote_fingerprint: quote.fingerprint,
          p_tracking_token: token,
        });
        if (!result.ok) {
          showError(result.error ?? "Unable to create the order.");
          if (result.error?.includes("Quote changed")) {
            setApproved(false);
            setQuote({});
            setPhase(0);
          }
          return;
        }
        toast.add({
          type: "success",
          title: "Order created",
          description:
            "Cash requires acceptance. Zelle still requires bank verification.",
        });
        router.push(`/admin/orders/${text(record(result.data).order_id)}`);
        onComplete();
      } catch {
        showError(
          "Connection interrupted. Retry this unchanged order to reuse the same request key.",
        );
      } finally {
        onPendingChange(false);
      }
    });
  const active = Math.min(lineIndex, Math.max(0, lines.length - 1));
  const line = lines[active];
  const quoteItems = rows(quote.items);
  return (
    <form
      ref={form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (phase === 0) {
          const nextErrors: Record<string, string> = {};
          if (!/^\+[1-9][0-9]{7,14}$/.test(phone))
            nextErrors.phone =
              "Enter a valid phone number for the selected country.";
          if (methods.length && !method)
            nextErrors.method = "Choose an enabled payment method.";
          setErrors(nextErrors);
          if (Object.keys(nextErrors).length) return;
          if (!lines.length) {
            showError("Add at least one combo and complete its selections.");
            return;
          }
          if (!methods.length) {
            showError(
              "Enable a payment method in Settings before creating an order.",
            );
            return;
          }
          if (!combos.length) {
            showError(
              "Activate a complete combo in Combos before creating an order.",
            );
            return;
          }
          review();
        } else if (approved) save();
      }}
      className="flex min-h-0 flex-1 flex-col overflow-clip"
    >
      <FormOverlayBody>
        <fieldset disabled={pending} className="flex min-w-0 flex-col gap-5">
          <p
            ref={stepStatus}
            tabIndex={-1}
            className="sr-only"
            aria-live="polite"
            data-slot="form-step-status"
          >
            Step {phase + 1} of 2:{" "}
            {["Order details", "Review & approval"][phase]}
          </p>
          {phase === 0 && (
            <FieldGroup>
              <Field data-invalid={!!errors.phone}>
                <FieldLabel htmlFor="manual-phone">WhatsApp phone</FieldLabel>
                <PhoneInput
                  id="manual-phone"
                  name="p_phone"
                  aria-invalid={!!errors.phone}
                  aria-describedby={`manual-phone-help${errors.phone ? " manual-phone-error" : ""}`}
                  value={phone}
                  onChange={(value) => {
                    setPhone(value);
                    if (errors.phone && /^\+[1-9][0-9]{7,14}$/.test(value))
                      setErrors(({ phone: _phone, ...remaining }) => remaining);
                    changed();
                  }}
                  required
                />
                <FieldDescription id="manual-phone-help">
                  Choose the country code, then enter the national phone number.
                  You can also paste a full international number.
                </FieldDescription>
                {errors.phone && (
                  <FieldError id="manual-phone-error">
                    {errors.phone}
                  </FieldError>
                )}
              </Field>
              <FieldSet>
                <FieldLegend id="manual-method-label" variant="label">
                  Payment method
                </FieldLegend>
                <FieldDescription id="manual-method-help">
                  Cash is collected at pickup; Zelle requires verification
                  against actual received funds.
                </FieldDescription>
                <RadioGroup
                  aria-labelledby="manual-method-label"
                  aria-invalid={!!errors.method}
                  aria-describedby={`manual-method-help${errors.method ? " manual-method-error" : ""}`}
                  value={method}
                  onValueChange={(value) => {
                    setMethod(value);
                    changed();
                  }}
                >
                  {methods.map((m) => (
                    <Field key={text(m.code)} orientation="horizontal">
                      <RadioGroupItem
                        value={text(m.code)}
                        id={`manual-${text(m.code)}`}
                      />
                      <FieldLabel htmlFor={`manual-${text(m.code)}`}>
                        {m.code === "zelle" ? "Zelle" : "Cash at pickup"}
                      </FieldLabel>
                    </Field>
                  ))}
                </RadioGroup>
                {errors.method && (
                  <FieldError id="manual-method-error">
                    {errors.method}
                  </FieldError>
                )}
              </FieldSet>

              {lines.length > 0 && (
                <Field>
                  <FieldLabel>
                    Editing combo {active + 1} of {lines.length}
                  </FieldLabel>
                  <Choice
                    label="Choose combo to edit"
                    value={String(active)}
                    options={lines.map((line, index) => ({
                      value: String(index),
                      label: `${index + 1}. ${text(combos.find((c) => c.id === line.combo_id)?.name, "New combo")} × ${line.quantity}`,
                    }))}
                    onChange={(value) => setLineIndex(Number(value))}
                  />
                </Field>
              )}
              {line && (
                <>
                  <ComboLineEditor
                    key={line.id}
                    line={line}
                    combos={combos}
                    products={products}
                    onChange={(next) => {
                      setLines((all) =>
                        all.map((l, i) => (i === active ? next : l)),
                      );
                      changed();
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setLines((all) => all.filter((_, i) => i !== active));
                      setLineIndex(Math.max(0, active - 1));
                      changed();
                    }}
                  >
                    Remove this combo
                  </Button>
                </>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={!combos.length}
                onClick={() => {
                  setLines((all) => [
                    ...all,
                    {
                      id: crypto.randomUUID(),
                      combo_id: "",
                      quantity: 1,
                      slots: {},
                    },
                  ]);
                  setLineIndex(lines.length);
                  changed();
                }}
              >
                Add combo
              </Button>
              <FieldDescription>
                Complete each combo and its selection groups before reviewing
                the current total.
              </FieldDescription>
            </FieldGroup>
          )}
          {phase === 1 && (
            <FieldGroup>
              <p className="text-sm">
                {phone} · {method.toUpperCase()}
              </p>
              {quoteItems
                .slice(reviewPage * 2, reviewPage * 2 + 2)
                .map((item, index) => (
                  <div
                    key={index}
                    className="flex flex-col gap-2 rounded-lg border p-4"
                  >
                    <p className="font-medium">
                      {number(item.quantity)} × {text(item.name)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {rows(item.selections)
                        .map((s) => `${number(s.quantity)} × ${text(s.name)}`)
                        .join(" · ")}
                    </p>
                    <p className="text-sm">
                      {money(
                        number(item.quantity) * number(item.unit_price_cents),
                      )}
                    </p>
                  </div>
                ))}
              {quoteItems.length > 2 && (
                <div className="flex justify-between gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={reviewPage === 0}
                    onClick={() => setReviewPage(reviewPage - 1)}
                  >
                    Previous combos
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={(reviewPage + 1) * 2 >= quoteItems.length}
                    onClick={() => setReviewPage(reviewPage + 1)}
                  >
                    Next combos
                  </Button>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span>Total including tax</span>
                <Badge>{money(quote.total_cents)}</Badge>
              </div>
              <Field orientation="horizontal">
                <Checkbox
                  id="approve-manual"
                  checked={approved}
                  onCheckedChange={(value) => setApproved(Boolean(value))}
                />
                <FieldLabel htmlFor="approve-manual">
                  The customer approved this exact selection and total.
                </FieldLabel>
              </Field>
            </FieldGroup>
          )}
        </fieldset>
      </FormOverlayBody>
      <FormOverlayFooter>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => {
            if (phase === 0) {
              onComplete();
              return;
            }
            setApproved(false);
            setPhase(0);
          }}
        >
          {phase === 0 ? "Cancel" : "Back to order"}
        </Button>
        <Button type="submit" disabled={pending || (phase === 1 && !approved)}>
          {pending && <Spinner data-icon="inline-start" />}
          {phase === 0
            ? "Review current total"
            : "Create order and reserve inventory"}
        </Button>
      </FormOverlayFooter>
    </form>
  );
}
