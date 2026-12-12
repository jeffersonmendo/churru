"use client";
import Image from "next/image";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  WhatsappIcon,
  ArrowRight01Icon,
  ShoppingBag01Icon,
  ArrowUpRight01Icon,
  SparklesIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { setLocale } from "@/i18n/actions";
import { BrandLockup } from "@/components/brand-lockup";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { storefrontCopy } from "@/lib/storefront/copy";
import type { Catalog, Product } from "@/lib/storefront/cart";

export function WhatsAppMark() {
  return (
    <HugeiconsIcon
      icon={WhatsappIcon}
      data-icon="inline-start"
      aria-hidden="true"
    />
  );
}
export function Arrow() {
  return (
    <HugeiconsIcon
      icon={ArrowRight01Icon}
      data-icon="inline-end"
      aria-hidden="true"
    />
  );
}
export function Brand() {
  return (
    <Link className="store-brand" href="/" aria-label="Churru">
      <BrandLockup />
    </Link>
  );
}
export function StoreHeader({
  alignWithContent = false,
  bagCount,
  bagFeedback = 0,
  onBag,
}: {
  alignWithContent?: boolean;
  bagCount?: number;
  bagFeedback?: number;
  onBag?: () => void;
}) {
  const locale = useLocale();
  const t = storefrontCopy(locale);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  return (
    <header
      className={cn("store-header", alignWithContent && "store-header-builder")}
    >
      <Brand />
      <nav aria-label={t.menu}>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t.language}
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              try {
                await setLocale(locale === "es" ? "en" : "es");
                router.refresh();
              } catch {
                setFailed(true);
              }
            })
          }
        >
          {locale === "es" ? "EN" : "ES"}
        </Button>
        {failed && <span role="alert">{t.errorUnavailable}</span>}
        {onBag ? (
          <Button
            variant={bagCount ? "default" : "outline"}
            className="store-bag-button"
            data-feedback={bagFeedback}
            data-attention={
              bagFeedback > 0 ? (bagFeedback % 2 ? "odd" : "even") : undefined
            }
            onClick={onBag}
            aria-label={`${t.bag} (${bagCount ?? 0})`}
          >
            <HugeiconsIcon icon={ShoppingBag01Icon} data-icon="inline-start" />
            <span className="store-bag-label">{t.bag}</span>
            <Badge variant="secondary" className="min-w-6 tabular-nums">
              {bagCount ?? 0}
            </Badge>
          </Button>
        ) : (
          <Button
            nativeButton={false}
            render={<Link href="/combo-personal" />}
            className="store-header-cta"
          >
            {t.build}
            <Arrow />
          </Button>
        )}
      </nav>
    </header>
  );
}
export function DiagonalArrow() {
  return <HugeiconsIcon icon={ArrowUpRight01Icon} aria-hidden="true" />;
}
export function Sparkle() {
  return <HugeiconsIcon icon={SparklesIcon} aria-hidden="true" />;
}
export function StepIcon({ step }: { step: number }) {
  const icon =
    step === 0 ? ShoppingBag01Icon : step === 1 ? WhatsappIcon : Tick02Icon;
  return <HugeiconsIcon icon={icon} aria-hidden="true" />;
}
export function StoreFooter({ catalog }: { catalog: Catalog | null }) {
  const locale = useLocale();
  const t = storefrontCopy(locale);
  const schedule = new Map<string, number[]>();
  for (const h of catalog?.hours ?? []) {
    const key = `${h.opens_at.slice(0, 5)}–${h.closes_at.slice(0, 5)}`;
    schedule.set(key, [...(schedule.get(key) ?? []), h.weekday]);
  }
  const day = (n: number) =>
    new Intl.DateTimeFormat(locale, {
      weekday: "short",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2026, 0, 4 + n)));
  return (
    <footer className="store-footer">
      <div>
        <Brand />
        <p>{t.brandNote}</p>
      </div>
      <div>
        <strong>{t.hours}</strong>
        {schedule.size ? (
          [...schedule].map(([time, days]) => (
            <p key={time}>
              {[...new Set(days)].map(day).join(" · ")}
              <br />
              {time}
            </p>
          ))
        ) : (
          <p>{t.noHours}</p>
        )}
        <small>{t.hoursNote}</small>
      </div>
    </footer>
  );
}
export function ProductImage({ product }: { product: Product }) {
  const [failed, setFailed] = useState(false);
  return product.image_url && !failed ? (
    <Image
      src={product.image_url}
      alt=""
      width={320}
      height={260}
      unoptimized
      className="store-product-image"
      onError={() => setFailed(true)}
    />
  ) : (
    <span className="store-product-fallback" aria-hidden="true">
      <Image src="/logo.svg" alt="" width={90} height={90} />
    </span>
  );
}
