import Image from "next/image";
import { HeroOrbit } from "./hero-orbit";
import { OrderSteps } from "./order-steps";
import type { CSSProperties } from "react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@/components/ui/carousel";
import { flavorShowcase } from "@/lib/storefront/showcase";
import Link from "next/link";
import { getLocale } from "next-intl/server";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { getCatalog } from "@/lib/storefront/server";
import { price, storefrontCopy } from "@/lib/storefront/copy";
import { StoreHeader, StoreFooter, DiagonalArrow, Arrow } from "./shared";

export async function Landing() {
  await connection();
  const [catalog, locale] = await Promise.all([getCatalog(), getLocale()]);
  const t = storefrontCopy(locale);
  const combo = catalog?.combos.find((c) => c.available) ?? catalog?.combos[0];
  const groups =
    combo?.groups.filter((g) => g.selection_mode !== "fixed") ?? [];
  return (
    <div className="storefront">
      <div className="store-wrap">
        <StoreHeader />
        <main id="main-content">
          <section className="store-hero">
            <div className="store-hero-copy">
              <h1>
                {t.title}
                <br />
                <em>{t.titleAccent}</em>
              </h1>
              <p>{t.intro}</p>
              <div className="store-hero-actions">
                <Button
                  className="store-primary-cta"
                  nativeButton={false}
                  render={<Link href="/combo-personal" />}
                >
                  {t.build}
                  <Arrow />
                </Button>
                {combo?.min_price_cents != null && (
                  <span className="store-from">
                    {t.from}
                    <strong>{price(combo.min_price_cents, locale)}</strong>
                  </span>
                )}
              </div>
            </div>
            <HeroOrbit locale={locale} />
          </section>
          <section className="store-flavors" id="menu">
            <div className="store-section-heading">
              <h2>{t.flavors}</h2>
              <p>{t.flavorsNote}</p>
            </div>
            {!catalog ? (
              <div className="store-menu-error">
                <p>{t.loadError}</p>
                <Button
                  nativeButton={false}
                  render={<Link href="/combo-personal" />}
                >
                  {t.retry}
                  <Arrow />
                </Button>
              </div>
            ) : !combo ? (
              <p>{t.noCombos}</p>
            ) : (
              <Carousel
                className="store-flavor-carousel"
                aria-label={t.explore}
                opts={{
                  align: "start",
                  breakpoints: { "(min-width: 761px)": { active: false } },
                }}
              >
                <CarouselContent className="store-ingredient-grid">
                  {groups.map((g, index) => {
                    const products = g.options
                      .map((o) =>
                        catalog.products.find((p) => p.id === o.product_id),
                      )
                      .filter((p) => !!p);
                    const category =
                      catalog.categories?.find(
                        (c) => c.id === products[0]?.category_id,
                      )?.slug ?? "";
                    const artwork = flavorShowcase(category, locale);
                    const images = artwork.length
                      ? artwork
                      : products
                          .filter((p) => !!p.image_url)
                          .map((p) => ({ image: p.image_url!, name: p.name }));
                    return (
                      <CarouselItem
                        className="store-ingredient-slide"
                        key={g.id}
                      >
                        <Link
                          href="/combo-personal"
                          className="store-ingredient"
                        >
                          <div className="store-ingredient-top">
                            <span>
                              0{index + 1} / {g.name}
                            </span>
                            <DiagonalArrow />
                          </div>
                          <div
                            className="store-product-fan"
                            role="img"
                            aria-label={images
                              .map((image) => image.name)
                              .join(", ")}
                          >
                            {images.map((image, imageIndex) => {
                              const offset =
                                imageIndex - (images.length - 1) / 2;
                              return (
                                <span
                                  className="store-fan-product"
                                  key={image.image}
                                  aria-hidden="true"
                                  style={
                                    {
                                      "--fan-offset": offset,
                                      "--fan-angle": `${offset * 11}deg`,
                                      "--fan-drop": `${Math.abs(offset) * 10}px`,
                                      "--fan-layer": imageIndex + 1,
                                    } as CSSProperties
                                  }
                                >
                                  <Image
                                    src={image.image}
                                    alt=""
                                    width={240}
                                    height={240}
                                    sizes="(max-width: 760px) 145px, 165px"
                                    className="store-fan-image"
                                  />
                                </span>
                              );
                            })}
                          </div>
                          <div className="store-ingredient-bottom">
                            <h3>{g.name}</h3>
                            <p>
                              {images.map((image) => image.name).join(" · ")}
                            </p>
                          </div>
                        </Link>
                      </CarouselItem>
                    );
                  })}
                </CarouselContent>
                <div className="store-flavor-controls">
                  <CarouselPrevious
                    aria-label={t.previousFlavor}
                    size="icon-lg"
                  />
                  <CarouselNext aria-label={t.nextFlavor} size="icon-lg" />
                </div>
              </Carousel>
            )}
            {catalog && combo && (
              <p className="store-showcase-note">{t.availabilityNote}</p>
            )}
          </section>
          <OrderSteps t={t} />
          <section className="store-final" aria-labelledby="store-final-title">
            <div className="store-final-copy">
              <h2 id="store-final-title">{t.finalTitle}</h2>
              <p className="store-final-note">{t.finalNote}</p>
              <Button
                nativeButton={false}
                render={<Link href="/combo-personal" />}
                className="store-primary-cta"
              >
                {t.build}
                <Arrow />
              </Button>
            </div>
            <div className="store-final-art" aria-hidden="true">
              <Image
                src="/churro-cheese.png"
                alt=""
                width={640}
                height={640}
                sizes="(max-width: 760px) 32vw, (max-width: 1100px) 32vw, 400px"
                className="store-final-churro"
              />
              <Image
                src="/sauce-guasacaca.png"
                alt=""
                width={280}
                height={280}
                sizes="(max-width: 760px) 12vw, 150px"
                className="store-final-sauce"
              />
            </div>
          </section>
        </main>
        <StoreFooter catalog={catalog} />
      </div>
    </div>
  );
}
export function StoreLoading() {
  return (
    <div className="storefront store-loading" role="status" aria-label="Churru">
      <Image src="/logo.svg" alt="Churru" width={100} height={100} />
      <span className="store-loading-line" />
    </div>
  );
}
