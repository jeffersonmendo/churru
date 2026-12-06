"use client";

import { useAdminFormat } from "@/i18n/use-admin-format";
import { useTranslations } from "next-intl";
import { useState, useTransition, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  createManualOrder,
  quoteManualOrder,
  getManualOrderCatalog,
  findManualCustomer,
} from "@/app/admin/actions";
import { rows, record, text, number, type Row } from "@/lib/admin/format";
import { SelectionPrice } from "./selection-price";
import { ComboAdjustmentLine } from "./combo-adjustment-line";
import { selectionAmounts } from "@/lib/pricing";
import { OrderComboEditor } from "./order-combo-editor";
import {
  completeLine,
  pricedLineSelections,
  stockShortages,
  type CartLine,
} from "@/lib/admin/cart-inventory";
import {
  Item,
  ItemGroup,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemActions,
} from "@/components/ui/item";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  FormOverlay,
  FormOverlayBody,
  FormOverlayFooter,
} from "./form-overlay";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
export function ManualOrder({
  configuration,
  stayInWorkspace = false,
}: {
  configuration: Row;
  stayInWorkspace?: boolean;
}) {
  const t = useTranslations("App");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  return (
    <FormOverlay
      open={open}
      onOpenChange={setOpen}
      pending={saving}
      long
      title={t("newManualOrder")}
      description={t("manualOrderDescription")}
      trigger={
        <Button>
          <HugeiconsIcon
            icon={Add01Icon}
            data-icon="inline-start"
            aria-hidden="true"
          />
          {t("newManualOrder")}{" "}
        </Button>
      }
    >
      {open && (
        <Composer
          configuration={configuration}
          stayInWorkspace={stayInWorkspace}
          onComplete={() => setOpen(false)}
          onPendingChange={setSaving}
        />
      )}
    </FormOverlay>
  );
}
function Composer({
  configuration,
  stayInWorkspace,
  onComplete,
  onPendingChange,
}: {
  configuration: Row;
  stayInWorkspace: boolean;
  onComplete: () => void;
  onPendingChange: (value: boolean) => void;
}) {
  const { money } = useAdminFormat();
  const t = useTranslations("App");
  const router = useRouter();
  const [catalog, setCatalog] = useState(configuration);
  const [inventoryReady, setInventoryReady] = useState(false);
  const [inventoryError, setInventoryError] = useState(false);
  const [catalogRequest, setCatalogRequest] = useState(0);
  const catalogRevision = useRef("");
  const [draft, setDraft] = useState<CartLine | null>(null);
  const combos = rows(catalog.combos).filter((c) => c.active && !c.archived_at);
  const products = rows(catalog.products);
  const methods = rows(catalog.payment_methods).filter((m) => m.enabled);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [phone, setPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [savedCustomer, setSavedCustomer] = useState<Row>({});
  const [lookupError, setLookupError] = useState(false);
  const nameEdited = useRef(false);
  useEffect(() => {
    if (!/^\+[1-9][0-9]{7,14}$/.test(phone)) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const result = await findManualCustomer(phone);
        if (!active) return;
        setLookupError(!result.ok);
        if (result.ok) {
          const customer = record(result.data);
          setSavedCustomer(customer);
          if (!nameEdited.current) setCustomerName(text(customer.name, ""));
        }
      } catch {
        if (active) setLookupError(true);
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [phone]);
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
      title: t("unableToCompleteTheOrder"),
      description,
    });
  const [pending, startTransition] = useTransition();
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [phase, setPhase] = useState(0);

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
          showError(result.error ?? t("completeEveryComboAndSelectionGroup"));
          return;
        }
        setQuote(record(result.data));
        setPhase(1);
      } catch {
        showError(t("unableToLoadACurrentQuoteTryAgain"));
      }
    });
  const save = () =>
    startTransition(async () => {
      onPendingChange(true);
      try {
        const result = await createManualOrder(key, {
          p_phone: phone,
          p_customer_name:
            nameEdited.current || savedCustomer.id ? customerName : undefined,
          p_items: items(),
          p_payment_method: method,
          p_quote_fingerprint: quote.fingerprint,
          p_tracking_token: token,
        });
        if (!result.ok) {
          showError(result.error ?? t("unableToCreateTheOrder"));
          setCatalogRequest((n) => n + 1);
          if (result.errorCode === "quote_changed") {
            setApproved(false);
            setQuote({});
            setPhase(0);
          }
          return;
        }
        toast.add({
          type: "success",
          title: t("orderCreated"),
          description: t(
            "cashRequiresAcceptanceZelleStillRequiresBankVerification",
          ),
        });
        if (stayInWorkspace) router.refresh();
        else router.push(`/admin/orders/${text(record(result.data).order_id)}`);
        onComplete();
      } catch {
        showError(t("connectionInterruptedRetryThisUnchangedOrderToReuseThe"));
      } finally {
        onPendingChange(false);
      }
    });
  // Form drafts intentionally block route refreshes. Refresh stock independently,
  // preserving customer details and selections while another operator sells stock.
  useEffect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      if (loading || document.visibilityState !== "visible") return;
      loading = true;
      try {
        const result = await getManualOrderCatalog();
        if (!active) return;
        if (!result.ok) throw new Error("Catalog unavailable");
        const next = record(result.data);
        // Stock changes do not change the approved price; catalog changes do.
        const revision = JSON.stringify([
          next.combos,
          next.payment_methods,
          rows(next.products).map(({ available: _stock, ...p }) => p),
        ]);
        if (catalogRevision.current && catalogRevision.current !== revision) {
          setQuote({});
          setApproved(false);
          setPhase(0);
        }
        catalogRevision.current = revision;
        setCatalog(next);
        setInventoryReady(true);
        setInventoryError(false);
      } catch {
        if (active) {
          setInventoryReady(false);
          setInventoryError(true);
        }
      } finally {
        loading = false;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    window.addEventListener("churru:inventory-changed", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("churru:inventory-changed", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [catalogRequest]);
  const shortages = stockShortages(lines, combos, products);
  const totalQuantity = lines.reduce((total, line) => total + line.quantity, 0);
  const orderValid =
    inventoryReady &&
    !savedCustomer.blocked &&
    totalQuantity <= 50 &&
    lines.every((line) => completeLine(line, combos, products)) &&
    !shortages.length;
  const quoteItems = rows(quote.items);
  return (
    <>
      <form
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!inventoryReady || !orderValid || draft) return;
          if (phase === 0) {
            const nextErrors: Record<string, string> = {};
            if (!/^\+[1-9][0-9]{7,14}$/.test(phone))
              nextErrors.phone = t(
                "enterAValidPhoneNumberForTheSelectedCountry",
              );
            if (methods.length && !method)
              nextErrors.method = t("chooseAnEnabledPaymentMethod");
            setErrors(nextErrors);
            if (Object.keys(nextErrors).length) return;
            if (!lines.length) {
              showError(t("addAtLeastOneComboAndCompleteItsSelections"));
              return;
            }
            if (!methods.length) {
              showError(t("enableAPaymentMethodInSettingsBeforeCreatingAn"));
              return;
            }
            if (!combos.length) {
              showError(t("activateACompleteComboInCombosBeforeCreatingAn"));
              return;
            }
            review();
          } else if (approved) save();
        }}
        className="flex min-h-0 flex-1 flex-col overflow-clip"
      >
        <FormOverlayBody>
          {!inventoryReady && (
            <Alert>
              <AlertDescription>
                {inventoryError
                  ? t("inventoryLoadFailed")
                  : t("loadingInventory")}
                {inventoryError && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCatalogRequest((n) => n + 1)}
                  >
                    {t("retry")}
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}
          {!!shortages.length && inventoryReady && (
            <Alert variant="destructive">
              <AlertDescription>
                {t("orderInventoryChanged")}{" "}
                {shortages
                  .map(([id]) => text(products.find((p) => p.id === id)?.name))
                  .join(", ")}
              </AlertDescription>
            </Alert>
          )}
          <fieldset disabled={pending} className="flex min-w-0 flex-col gap-5">
            <p
              ref={stepStatus}
              tabIndex={-1}
              className="sr-only"
              aria-live="polite"
              data-slot="form-step-status"
            >
              {t("stepValueOf2Value", {
                v0: phase + 1,
                v1: ["Order details", "Review & approval"][phase],
              })}
            </p>
            {phase === 0 && (
              <FieldGroup>
                <Field data-invalid={!!errors.phone}>
                  <FieldLabel htmlFor="manual-phone">
                    {t("whatsappPhone")}
                  </FieldLabel>
                  <PhoneInput
                    id="manual-phone"
                    name="p_phone"
                    aria-invalid={!!errors.phone}
                    aria-describedby={`manual-phone-help${errors.phone ? " manual-phone-error" : ""}`}
                    value={phone}
                    onChange={(value) => {
                      setPhone(value);
                      setCustomerName("");
                      setSavedCustomer({});
                      setLookupError(false);
                      nameEdited.current = false;
                      if (errors.phone && /^\+[1-9][0-9]{7,14}$/.test(value))
                        setErrors(
                          ({ phone: _phone, ...remaining }) => remaining,
                        );
                      changed();
                    }}
                    required
                  />
                  <FieldDescription id="manual-phone-help">
                    {t("chooseTheCountryCodeThenEnterTheNationalPhone")}{" "}
                  </FieldDescription>
                  {errors.phone && (
                    <FieldError id="manual-phone-error">
                      {errors.phone}
                    </FieldError>
                  )}
                </Field>
                <Field>
                  <FieldLabel htmlFor="manual-customer-name">
                    {t("customerName")}
                  </FieldLabel>
                  <Input
                    id="manual-customer-name"
                    name="p_customer_name"
                    value={customerName}
                    maxLength={120}
                    autoComplete="name"
                    onChange={(e) => {
                      nameEdited.current = true;
                      setCustomerName(e.target.value);
                      changed();
                    }}
                  />
                  <FieldDescription>
                    {lookupError
                      ? t("customerLookupFailed")
                      : savedCustomer.id
                        ? t("customerFound")
                        : t("customerNameHelp")}
                  </FieldDescription>
                </Field>
                {savedCustomer.blocked && (
                  <Alert variant="destructive">
                    <AlertDescription>{t("customerBlocked")}</AlertDescription>
                  </Alert>
                )}
                <FieldSet>
                  <FieldLegend id="manual-method-label" variant="label">
                    {t("paymentMethod")}{" "}
                  </FieldLegend>
                  <FieldDescription id="manual-method-help">
                    {t(
                      "cashIsCollectedAtPickupZelleRequiresVerificationAgainst",
                    )}{" "}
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
                          {m.code === "zelle" ? t("zelle") : t("cashAtPickup")}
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

                <FieldSet>
                  <FieldLegend variant="label">{t("orderCombos")}</FieldLegend>
                  <ItemGroup>
                    {lines.map((line) => {
                      const combo = combos.find((c) => c.id === line.combo_id);
                      const invalid = !completeLine(line, combos, products);
                      const selected = pricedLineSelections(
                        line,
                        combo,
                        products,
                      );
                      const amounts = selected.map((s) =>
                        selectionAmounts(
                          s.unit_total_cents,
                          s.quantity,
                          line.quantity,
                        ),
                      );
                      const lineTotal = amounts.every((a) => a !== null)
                        ? amounts.reduce((sum, a) => sum + a!.total, 0) +
                          number(combo?.price_adjustment_cents) * line.quantity
                        : null;
                      return (
                        <Item key={line.id} variant="outline">
                          <ItemContent className="min-w-0">
                            <ItemTitle>
                              {line.quantity} × {text(combo?.name)}
                            </ItemTitle>
                            <ul className="flex flex-col gap-3">
                              {selected.map((s, index) => (
                                <li key={index} className="flex flex-col gap-1">
                                  <p className="text-sm">{text(s.name)}</p>
                                  <SelectionPrice
                                    unitTotal={s.unit_total_cents}
                                    units={number(s.quantity)}
                                    combos={line.quantity}
                                    increase={s.price_difference_cents}
                                  />
                                </li>
                              ))}
                            </ul>
                            <p className="text-sm font-medium">
                              {t("comboTotal")}:{" "}
                              {lineTotal == null ? "—" : money(lineTotal)}
                            </p>
                            <ComboAdjustmentLine
                              cents={combo?.price_adjustment_cents}
                              quantity={line.quantity}
                            />
                            <p className="text-xs text-muted-foreground">
                              {t("finalUnitPrices")}
                            </p>
                            {invalid && (
                              <ItemDescription>
                                {t("orderInventoryChanged")}
                              </ItemDescription>
                            )}
                          </ItemContent>
                          <ItemActions className="flex-wrap">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setDraft(structuredClone(line))}
                            >
                              {t("editCombo")}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={t("removeComboNamed", {
                                v0: text(combo?.name),
                              })}
                              onClick={() => {
                                setLines((all) =>
                                  all.filter((l) => l.id !== line.id),
                                );
                                changed();
                              }}
                            >
                              {t("remove")}
                            </Button>
                          </ItemActions>
                        </Item>
                      );
                    })}
                  </ItemGroup>
                  {!lines.length && (
                    <FieldDescription>
                      {t("addComboToStartOrder")}
                    </FieldDescription>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      !combos.length || !inventoryReady || totalQuantity >= 50
                    }
                    onClick={() =>
                      setDraft({
                        id: crypto.randomUUID(),
                        combo_id: "",
                        quantity: 1,
                        slots: {},
                      })
                    }
                  >
                    <HugeiconsIcon
                      icon={Add01Icon}
                      data-icon="inline-start"
                      aria-hidden="true"
                    />
                    {t("addCombo")}
                  </Button>
                </FieldSet>
              </FieldGroup>
            )}
            {phase === 1 && (
              <FieldGroup>
                <p className="text-sm">
                  {phone} · {method.toUpperCase()}
                </p>
                {quoteItems.map((item, index) => (
                  <div
                    key={index}
                    className="flex flex-col gap-2 rounded-lg border p-4"
                  >
                    <p className="font-medium">
                      {number(item.quantity)} × {text(item.name)}
                    </p>
                    <ul className="flex flex-col gap-3">
                      {rows(item.selections).map((s, index) => (
                        <li key={index} className="flex flex-col gap-1">
                          <p className="text-sm">{text(s.name)}</p>
                          <SelectionPrice
                            unitTotal={s.unit_total_cents}
                            units={number(s.quantity)}
                            combos={number(item.quantity)}
                            increase={s.price_difference_cents}
                          />
                        </li>
                      ))}
                    </ul>
                    <ComboAdjustmentLine
                      cents={item.price_adjustment_cents}
                      quantity={number(item.quantity)}
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("finalUnitPrices")}
                    </p>
                    <p className="text-sm">
                      {money(
                        number(item.quantity) * number(item.unit_price_cents),
                      )}
                    </p>
                  </div>
                ))}
                <div className="flex items-center justify-between">
                  <span>{t("totalIncludingTax")}</span>
                  <Badge>{money(quote.total_cents)}</Badge>
                </div>
                <Field orientation="horizontal">
                  <Checkbox
                    id="approve-manual"
                    checked={approved}
                    onCheckedChange={(value) => setApproved(Boolean(value))}
                  />
                  <FieldLabel htmlFor="approve-manual">
                    {t("theCustomerApprovedThisExactSelectionAndTotal")}{" "}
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
            {phase === 0 ? t("cancel") : t("backToOrder")}
          </Button>
          <Button
            type="submit"
            disabled={pending || !orderValid || (phase === 1 && !approved)}
          >
            {pending && <Spinner data-icon="inline-start" />}
            {phase === 0
              ? t("reviewCurrentTotal")
              : t("createOrderAndReserveInventory")}
          </Button>
        </FormOverlayFooter>
      </form>
      <OrderComboEditor
        line={draft}
        others={lines.filter((l) => l.id !== draft?.id)}
        combos={combos}
        products={products}
        ready={inventoryReady}
        onChange={setDraft}
        onClose={() => setDraft(null)}
        onSave={(next) => {
          setLines((all) =>
            all.some((l) => l.id === next.id)
              ? all.map((l) => (l.id === next.id ? next : l))
              : [...all, next],
          );
          changed();
          setDraft(null);
        }}
      />
    </>
  );
}
