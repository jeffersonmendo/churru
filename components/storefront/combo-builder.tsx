"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useLocale } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ShoppingBag01Icon,
  Cancel01Icon,
  RefreshIcon,
  Edit02Icon,
  Delete02Icon,
  MoreHorizontalIcon,
} from "@hugeicons/core-free-icons";
import { ComboChoices } from "./combo-choices";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerClose,
  DrawerFooter,
} from "@/components/ui/drawer";
import { useIsMobile } from "@/hooks/use-mobile";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  itemsSchema,
  picksForItem,
  completePicks,
  makeItem,
  type Catalog,
  type Picks,
  type CartItem,
  type CartQuote,
} from "@/lib/storefront/cart";
import { storefrontCopy, price } from "@/lib/storefront/copy";
import {
  prepareWhatsApp,
  quoteStorefrontCart,
  refreshStorefrontCatalog,
} from "@/app/storefront/actions";
import {
  Arrow,
  ProductImage,
  StoreFooter,
  StoreHeader,
  WhatsAppMark,
} from "./shared";

const STORAGE_KEY = "churru:bag:v1";
function useQuote(
  items: CartItem[],
  enabled: boolean,
  revision: number,
  scope: string,
) {
  const serialized = JSON.stringify(items);
  const requestKey = `${scope}:${revision}:${serialized}`;
  const [state, setState] = useState<{
    key: string;
    scope: string;
    quotedItems: string;
    quote: CartQuote | null;
    error: boolean;
  }>({ key: "", scope: "", quotedItems: "", quote: null, error: false });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const timeout = setTimeout(async () => {
      try {
        const result = await quoteStorefrontCart(JSON.parse(serialized));
        if (active)
          setState((previous) => ({
            key: requestKey,
            scope,
            quotedItems: result.ok
              ? serialized
              : previous.scope === scope
                ? previous.quotedItems
                : "",
            quote: result.ok
              ? result.quote
              : previous.scope === scope
                ? previous.quote
                : null,
            error: !result.ok,
          }));
      } catch {
        if (active)
          setState((previous) => ({
            key: requestKey,
            scope,
            quotedItems: previous.scope === scope ? previous.quotedItems : "",
            quote: previous.scope === scope ? previous.quote : null,
            error: true,
          }));
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [serialized, enabled, requestKey, scope]);
  return {
    quote:
      enabled && state.key === requestKey && !state.error ? state.quote : null,
    displayQuote: state.scope === scope ? state.quote : null,
    displayItems: state.scope === scope ? state.quotedItems : "",
    error: enabled && state.key === requestKey && state.error,
    pending: enabled && state.key !== requestKey,
  };
}
function BagComboEditor({
  item,
  catalog,
  revision,
  active,
  returnFocus,
  onSave,
}: {
  item: CartItem;
  catalog: Catalog;
  revision: number;
  active: boolean;
  returnFocus: RefObject<HTMLButtonElement | null>;
  onSave: (item: CartItem) => void;
}) {
  const locale = useLocale();
  const t = storefrontCopy(locale);
  const [picks, setPicks] = useState(() => picksForItem(item));
  const combo = catalog.combos.find((combo) => combo.id === item.combo_id);
  const completed = !!combo && completePicks(combo, picks, catalog.products);
  const updated = combo
    ? { ...makeItem(combo, picks), quantity: item.quantity }
    : null;
  const quoted = useQuote(
    updated ? [updated] : [],
    active && completed,
    revision,
    `edit:${item.combo_id}`,
  );
  const canSave =
    active && completed && !!quoted.quote && catalog.business.status === "open";
  return (
    <DrawerContent
      className="storefront-drawer store-combo-editor"
      finalFocus={returnFocus}
    >
      <DrawerHeader>
        <div className="store-bag-header-row">
          <DrawerTitle>{t.editCombo}</DrawerTitle>
          <DrawerClose
            render={
              <Button variant="ghost" size="icon-sm" aria-label={t.backToBag} />
            }
          >
            <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
          </DrawerClose>
        </div>
        <DrawerDescription>{t.editComboNote}</DrawerDescription>
      </DrawerHeader>
      <div className="store-bag-scroll flex-1 scroll-fade overflow-y-auto p-4">
        {combo ? (
          <ComboChoices
            catalog={catalog}
            combo={combo}
            picks={picks}
            setPicks={setPicks}
          />
        ) : (
          <p>{t.unavailable}</p>
        )}
      </div>
      <DrawerFooter className="store-bag-footer">
        {quoted.error && (
          <Alert variant="destructive">
            <AlertDescription>{t.priceError}</AlertDescription>
          </Alert>
        )}
        {catalog.business.status !== "open" && (
          <Alert>
            <AlertDescription>{t.statusNote}</AlertDescription>
          </Alert>
        )}
        <div className="store-summary-total" aria-busy={quoted.pending}>
          <span>{t.total}</span>
          <strong aria-live="polite" data-loading={!quoted.displayQuote}>
            {quoted.displayQuote
              ? price(quoted.displayQuote.total_cents, locale)
              : t.estimating}
          </strong>
        </div>
        <Button
          disabled={!canSave}
          onClick={() => {
            if (canSave && updated) onSave(updated);
          }}
        >
          {quoted.pending ? t.estimating : !completed ? t.complete : t.save}
        </Button>
        <DrawerClose
          render={<Button variant="outline">{t.cancelEdit}</Button>}
        />
      </DrawerFooter>
    </DrawerContent>
  );
}

export function ComboBuilder({
  initialCatalog,
}: {
  initialCatalog: Catalog | null;
}) {
  const locale = useLocale();
  const isMobile = useIsMobile();
  const t = storefrontCopy(locale);
  const [catalog, setCatalog] = useState(initialCatalog);
  const [quoteRevision, setQuoteRevision] = useState(0);
  const [comboId, setComboId] = useState(initialCatalog?.combos[0]?.id ?? "");
  const [picks, setPicks] = useState<Picks>({});
  const [items, setItems] = useState<CartItem[]>([]);
  const [restored, setRestored] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const editReturnFocus = useRef<HTMLButtonElement | null>(null);
  const [bagOpen, setBagOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [handoff, setHandoff] = useState<{
    url: string;
    expiresAt: string;
  } | null>(null);
  const exportToken = useRef<{ key: string; token: string } | null>(null);
  const combo = catalog?.combos.find((c) => c.id === comboId);
  const completed =
    !!combo && completePicks(combo, picks, catalog?.products ?? []);
  const currentItem = combo ? makeItem(combo, picks) : null;
  const draftQuote = useQuote(
    currentItem ? [currentItem] : [],
    completed,
    quoteRevision,
    comboId,
  );
  const bagQuote = useQuote(
    items,
    items.length > 0 && bagOpen,
    quoteRevision,
    "bag",
  );
  const count = items.reduce((n, item) => n + item.quantity, 0);
  const open = catalog?.business.status === "open";
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      const bag = itemsSchema.safeParse(stored?.items);
      if (bag.success) setItems(bag.data);
      if (
        stored?.comboId &&
        initialCatalog?.combos.some((c) => c.id === stored.comboId)
      )
        setComboId(stored.comboId);
      if (
        stored?.picks &&
        typeof stored.picks === "object" &&
        !Array.isArray(stored.picks)
      ) {
        const valid: Picks = {};
        for (const [key, value] of Object.entries(stored.picks))
          if (
            Array.isArray(value) &&
            value.length <= 50 &&
            value.every((v) => typeof v === "string" && v.length <= 100)
          )
            valid[key] = value;
        setPicks(valid);
      }
    } catch {
      /* Storage is optional; a private browser must still be able to order. */
    }
    setRestored(true);
  }, [initialCatalog]);
  useEffect(() => {
    if (restored)
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ items, picks, comboId }),
        );
      } catch {
        /* No browser storage permission. */
      }
  }, [items, picks, comboId, restored]);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (document.visibilityState !== "visible") return;
      const next = await refreshStorefrontCatalog().catch(() => null);
      if (active && next) {
        setCatalog(next);
        setQuoteRevision((n) => n + 1);
      }
    };
    const interval = setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const clearHandoff = () => {
    setHandoff(null);
    setError("");
    exportToken.current = null;
    try {
      sessionStorage.removeItem("churru:handoff:v1");
    } catch {
      /* Storage is optional. */
    }
  };
  const resetDraft = () => {
    setPicks({});
  };
  const addToBag = () => {
    if (!completed || !currentItem || !draftQuote.quote || !open || pending)
      return;
    if (count >= 50) {
      setError(t.max);
      return;
    }
    const nextItems = [...items, currentItem];
    if (JSON.stringify(nextItems) !== JSON.stringify(items)) clearHandoff();
    setItems(nextItems);
    resetDraft();
    setBagOpen(true);
  };
  const checkout = async () => {
    if (!bagQuote.quote || !open || pending) return;
    setPending(true);
    setError("");
    const key = JSON.stringify(items);
    try {
      const saved = JSON.parse(
        sessionStorage.getItem("churru:handoff:v1") ?? "null",
      );
      if (
        saved?.key === key &&
        /^[A-Za-z0-9_-]{43}$/.test(saved.token) &&
        Date.parse(saved.expiresAt) > Date.now()
      )
        exportToken.current = { key, token: saved.token };
    } catch {
      /* Storage is optional. */
    }
    if (exportToken.current?.key !== key) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      exportToken.current = { key, token };
    }
    try {
      const result = await prepareWhatsApp({
        items,
        fingerprint: bagQuote.quote.fingerprint,
        token: exportToken.current.token,
      });
      if (!result.ok) {
        setError(
          result.reason === "contact"
            ? t.errorContact
            : result.reason === "changed"
              ? t.priceError
              : t.errorUnavailable,
        );
        exportToken.current = null;
        setQuoteRevision((n) => n + 1);
        return;
      }
      try {
        sessionStorage.setItem(
          "churru:handoff:v1",
          JSON.stringify({
            ...exportToken.current,
            expiresAt: result.expiresAt,
          }),
        );
      } catch {
        /* Storage is optional. */
      }
      setHandoff(result);
      // Same-tab navigation works on mobile without popup permissions. The link
      // remains available in the bag if the OS does not open WhatsApp.
      window.location.assign(result.url);
    } catch {
      setError(t.errorUnavailable);
    } finally {
      setPending(false);
    }
  };
  const hasSelections = Object.values(picks).some(
    (values) => values.length > 0,
  );
  const resetSelection = () => {
    setPicks({});
    setError("");
  };
  const resetButton = (
    <Button
      variant="secondary"
      size="icon-lg"
      className="store-reset-icon"
      aria-label={t.reset}
      title={t.reset}
      disabled={!hasSelections || pending}
      onClick={resetSelection}
    >
      <HugeiconsIcon icon={RefreshIcon} aria-hidden="true" />
    </Button>
  );
  const currentSummary =
    currentItem?.selections.map(
      (s) =>
        `${s.quantity} × ${catalog?.products.find((p) => p.id === s.product_id)?.name ?? ""}`,
    ) ?? [];
  // Previous totals are display-only; actions still require the current quote.
  const draftDisplayCents =
    draftQuote.displayQuote?.total_cents ?? combo?.min_price_cents ?? null;
  const minimumBag = items.every((item) =>
    catalog?.combos.some(
      (c) => c.id === item.combo_id && c.min_price_cents != null,
    ),
  )
    ? items.reduce(
        (sum, item) =>
          sum +
          (catalog?.combos.find((c) => c.id === item.combo_id)
            ?.min_price_cents ?? 0) *
            item.quantity,
        0,
      )
    : null;
  const savedDraftQuote =
    draftQuote.displayItems === JSON.stringify(items)
      ? draftQuote.displayQuote
      : null;
  const bagDisplayQuote =
    bagQuote.quote ?? savedDraftQuote ?? bagQuote.displayQuote;
  const bagDisplayCents = bagDisplayQuote?.total_cents ?? minimumBag;
  const buttonLabel = draftQuote.pending
    ? t.estimating
    : !completed
      ? t.complete
      : t.add;
  return (
    <div className="storefront">
      <div className="store-wrap">
        <StoreHeader bagCount={count} onBag={() => setBagOpen(true)} />
        <main id="main-content" className="store-builder">
          <div className="store-builder-heading">
            <div>
              <h1>{t.builderTitle}</h1>
            </div>
          </div>
          {!catalog ? (
            <div className="store-menu-error">
              <h2>{t.loadError}</h2>
              <Button
                onClick={async () => {
                  const next = await refreshStorefrontCatalog();
                  setCatalog(next);
                  if (next) setComboId(next.combos[0]?.id ?? "");
                }}
              >
                {t.retry}
                <Arrow />
              </Button>
            </div>
          ) : !combo ? (
            <div className="store-menu-error">
              <h2>{t.noCombos}</h2>
              <p>{t.noCombosNote}</p>
            </div>
          ) : (
            <>
              {!open && (
                <Alert className="store-notice">
                  <AlertDescription>{t.statusNote}</AlertDescription>
                </Alert>
              )}
              {catalog.combos.length > 1 && (
                <ToggleGroup
                  className="store-combo-types"
                  value={[comboId]}
                  onValueChange={(value) => {
                    if (value[0]) {
                      setComboId(value[0]);
                      resetDraft();
                    }
                  }}
                  aria-label={t.comboType}
                >
                  {catalog.combos.map((c) => (
                    <ToggleGroupItem key={c.id} value={c.id}>
                      {c.name}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
              <div className="store-builder-layout">
                <ComboChoices
                  catalog={catalog}
                  combo={combo}
                  picks={picks}
                  setPicks={setPicks}
                  disabled={pending}
                  onChange={() => setError("")}
                />
                <aside className="store-draft-summary">
                  <span className="store-eyebrow">{t.summary}</span>
                  <h2>{combo.name}</h2>
                  <div className="store-summary-items">
                    {currentSummary.length ? (
                      currentSummary.map((name, index) => (
                        <p key={index}>{name}</p>
                      ))
                    ) : (
                      <p className="store-empty-picks">{t.emptySelection}</p>
                    )}
                  </div>
                  <div
                    className="store-summary-total"
                    aria-busy={draftQuote.pending}
                  >
                    <span>{draftQuote.displayQuote ? t.total : t.from}</span>
                    <strong aria-live="polite">
                      {draftDisplayCents != null
                        ? price(draftDisplayCents, locale)
                        : t.estimating}
                    </strong>
                  </div>
                  <div className="store-draft-actions">
                    <Button
                      className="store-primary-cta"
                      disabled={
                        !completed || !draftQuote.quote || !open || pending
                      }
                      onClick={addToBag}
                    >
                      {buttonLabel}
                      <Arrow />
                    </Button>
                    {resetButton}
                  </div>
                </aside>
              </div>
              {(draftQuote.error || error) && !bagOpen && (
                <Alert variant="destructive">
                  <AlertDescription>{error || t.priceError}</AlertDescription>
                </Alert>
              )}
              <div className="store-mobile-bar">
                <div>
                  <small>{t.summary}</small>
                  <strong aria-live="polite" aria-busy={draftQuote.pending}>
                    {draftDisplayCents != null
                      ? price(draftDisplayCents, locale)
                      : t.estimating}
                  </strong>
                </div>
                <div className="store-mobile-actions">
                  {resetButton}
                  <Button
                    className="store-primary-cta"
                    disabled={
                      !completed || !draftQuote.quote || !open || pending
                    }
                    onClick={addToBag}
                  >
                    {buttonLabel}
                    <Arrow />
                  </Button>
                </div>
              </div>
            </>
          )}
        </main>
        <StoreFooter catalog={catalog} />
      </div>
      <Drawer
        swipeDirection={isMobile ? "down" : "right"}
        showSwipeHandle={isMobile}
        open={bagOpen}
        onOpenChange={(value) => {
          if (!pending) setBagOpen(value);
        }}
      >
        <DrawerContent className="storefront-drawer">
          <DrawerHeader>
            <div className="store-bag-header-row">
              <DrawerTitle>
                {t.bag}
                <span className="store-bag-count">{count}</span>
              </DrawerTitle>
              <DrawerClose
                disabled={pending}
                render={
                  <Button variant="ghost" size="icon-sm" aria-label={t.close} />
                }
              >
                <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
              </DrawerClose>
            </div>
            <DrawerDescription>{t.handoffNote}</DrawerDescription>
          </DrawerHeader>
          <div className="store-bag-scroll flex-1 scroll-fade overflow-y-auto p-4">
            <div className="store-bag-items">
              {!items.length ? (
                <div className="store-bag-empty">
                  <HugeiconsIcon icon={ShoppingBag01Icon} />
                  <h3>{t.bagEmpty}</h3>
                  <p>{t.bagEmptyNote}</p>
                </div>
              ) : (
                items.map((item, index) => (
                  <div className="store-bag-item" key={index}>
                    <div className="store-bag-item-content">
                      <h3>
                        {catalog?.combos.find((c) => c.id === item.combo_id)
                          ?.name ?? t.summary}
                        {item.quantity > 1 ? ` ×${item.quantity}` : ""}
                      </h3>
                      <ul className="store-bag-products">
                        {item.selections.map((selection) => {
                          const product = catalog?.products.find(
                            (product) => product.id === selection.product_id,
                          );
                          return (
                            <li
                              key={`${selection.group_id}:${selection.product_id}`}
                            >
                              <span
                                className="store-bag-thumbnail"
                                aria-hidden="true"
                              >
                                {product ? (
                                  <ProductImage product={product} />
                                ) : (
                                  <HugeiconsIcon icon={ShoppingBag01Icon} />
                                )}
                              </span>
                              <span className="store-bag-product-name">
                                {product?.name ?? t.unavailable}
                              </span>
                              <span className="store-bag-product-quantity">
                                ×{selection.quantity}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                    <div className="store-bag-item-actions">
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={pending}
                              aria-label={`${t.comboActions} ${index + 1}`}
                              onClick={(event) => {
                                editReturnFocus.current = event.currentTarget;
                              }}
                            />
                          }
                        >
                          <HugeiconsIcon
                            icon={MoreHorizontalIcon}
                            aria-hidden="true"
                          />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          className="storefront-menu min-w-44"
                        >
                          <DropdownMenuGroup>
                            <DropdownMenuItem
                              disabled={pending}
                              onClick={() => {
                                setEditing(index);
                                setEditorOpen(true);
                              }}
                            >
                              <HugeiconsIcon
                                icon={Edit02Icon}
                                aria-hidden="true"
                              />
                              {t.editCombo}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              variant="destructive"
                              disabled={pending}
                              onClick={() => {
                                setItems((old) =>
                                  old.filter((_, i) => i !== index),
                                );
                                clearHandoff();
                              }}
                            >
                              <HugeiconsIcon
                                icon={Delete02Icon}
                                aria-hidden="true"
                              />
                              {t.removeCombo}
                            </DropdownMenuItem>
                          </DropdownMenuGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
          <DrawerFooter className="store-bag-footer">
            {(bagQuote.error || error) && (
              <Alert variant="destructive">
                <AlertDescription>{error || t.priceError}</AlertDescription>
              </Alert>
            )}
            {items.length > 0 && (
              <>
                {bagDisplayQuote && (
                  <dl
                    className="store-bag-breakdown"
                    aria-busy={bagQuote.pending}
                  >
                    <div>
                      <dt>{t.subtotal}</dt>
                      <dd>{price(bagDisplayQuote.subtotal_cents, locale)}</dd>
                    </div>
                    <div>
                      <dt>{t.estimatedTaxes}</dt>
                      <dd>{price(bagDisplayQuote.tax_cents, locale)}</dd>
                    </div>
                    {bagDisplayQuote.price_adjustment_cents !== 0 && (
                      <div>
                        <dt>{t.comboAdjustment}</dt>
                        <dd>
                          {price(
                            bagDisplayQuote.price_adjustment_cents,
                            locale,
                          )}
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
                <div
                  className="store-summary-total"
                  aria-busy={bagQuote.pending}
                >
                  <span>{bagDisplayQuote ? t.total : t.from}</span>
                  <strong aria-live="polite">
                    {bagDisplayCents != null
                      ? price(bagDisplayCents, locale)
                      : t.estimating}
                  </strong>
                </div>
                {handoff ? (
                  <>
                    <p className="store-ready-message">{t.handoffReadyNote}</p>
                    <Button
                      className="store-whatsapp-cta"
                      nativeButton={false}
                      render={<a href={handoff.url} rel="noreferrer" />}
                    >
                      <WhatsAppMark />
                      {t.openWhats}
                    </Button>
                  </>
                ) : (
                  <Button
                    className="store-whatsapp-cta"
                    disabled={!bagQuote.quote || !open || pending}
                    onClick={checkout}
                  >
                    <WhatsAppMark />
                    {pending ? t.preparing : t.whats}
                    <Arrow />
                  </Button>
                )}
              </>
            )}
          </DrawerFooter>
          <Drawer
            open={editorOpen}
            onOpenChange={setEditorOpen}
            onOpenChangeComplete={(isOpen) => {
              if (!isOpen) setEditing(null);
            }}
            showSwipeHandle={isMobile}
            swipeDirection={isMobile ? "down" : "right"}
          >
            {editing !== null && catalog && items[editing] && (
              <BagComboEditor
                key={editing}
                item={items[editing]}
                catalog={catalog}
                revision={quoteRevision}
                active={editorOpen}
                returnFocus={editReturnFocus}
                onSave={(updated) => {
                  setItems((old) =>
                    old.map((item, index) =>
                      index === editing ? updated : item,
                    ),
                  );
                  clearHandoff();
                  setEditorOpen(false);
                }}
              />
            )}
          </Drawer>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
