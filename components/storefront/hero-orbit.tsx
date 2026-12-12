"use client";

import Image, { getImageProps } from "next/image";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PauseIcon, PlayIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { heroFrame } from "@/lib/storefront/hero";
import { flavorShowcase } from "@/lib/storefront/showcase";
import { storefrontCopy } from "@/lib/storefront/copy";

const IMAGE_SIZES = "(max-width: 760px) 180px, 305px";

export function HeroOrbit({ locale }: { locale: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [cycle, setCycle] = useState(0);
  const [phase, setPhase] = useState<"enter" | "out" | "idle">("idle");
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const t = storefrontCopy(locale);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const products = Array.from(
      element.querySelectorAll<HTMLElement>(".store-hero-floater"),
    );
    const visibleProducts = new Set<Element>();
    let inView = false;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: ReturnType<typeof setTimeout> | undefined;
    let preloaded = false;
    const clear = () => {
      if (timer !== undefined) clearTimeout(timer);
    };
    const canAnimate = () =>
      inView &&
      !paused &&
      !preference.matches &&
      document.visibilityState === "visible";
    const schedule = () => {
      clear();
      if (!canAnimate()) {
        setPhase("idle");
        return;
      }
      if (!preloaded) {
        // Warm the exact local assets before the first swap; never fetch posters.
        for (const category of ["churros", "sauces", "drinks"]) {
          for (const flavor of flavorShowcase(category, "en")) {
            const { props } = getImageProps({
              src: flavor.image,
              alt: "",
              width: 420,
              height: 420,
              sizes: IMAGE_SIZES,
            });
            const image = new window.Image();
            image.sizes = props.sizes ?? "";
            image.srcset = props.srcSet ?? "";
            image.src = props.src;
          }
        }
        preloaded = true;
      }
      timer = setTimeout(() => {
        setPhase("out");
        timer = setTimeout(() => {
          setCycle((current) => (current + 1) % 60);
          setPhase("enter");
          timer = setTimeout(() => {
            setPhase("idle");
            schedule();
          }, 1000);
        }, 220);
      }, 5200);
    };
    const synchronize = () => {
      element.dataset.offscreen = String(
        !inView || document.visibilityState !== "visible",
      );
      setReduced(preference.matches);
      schedule();
    };
    // Observe visibility boundaries, never run a handler on every scroll event.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const visible =
            entry.isIntersecting && entry.intersectionRatio >= 0.01;
          (entry.target as HTMLElement).dataset.offscreen = String(!visible);
          if (visible) visibleProducts.add(entry.target);
          else visibleProducts.delete(entry.target);
        }
        const nextInView = visibleProducts.size > 0;
        if (nextInView === inView) return;
        inView = nextInView;
        synchronize();
      },
      { threshold: 0.01 },
    );
    for (const product of products) {
      product.dataset.offscreen = "true";
      observer.observe(product);
    }
    synchronize();
    preference.addEventListener("change", synchronize);
    document.addEventListener("visibilitychange", synchronize);
    return () => {
      clear();
      observer.disconnect();
      preference.removeEventListener("change", synchronize);
      document.removeEventListener("visibilitychange", synchronize);
    };
  }, [paused]);

  return (
    <div
      ref={root}
      className="store-hero-motion"
      data-cycle={cycle}
      data-phase={phase}
      data-paused={paused || reduced}
    >
      <div className="store-hero-art" aria-hidden="true">
        {heroFrame(cycle, locale).map((product, index) => (
          <div
            key={product.id}
            className="store-hero-floater"
            data-position={product.position}
            data-product={product.id}
            data-category={product.category}
            style={
              {
                "--float-delay": `${-index * 0.8}s`,
                "--pop-delay": `${index * 65}ms`,
              } as CSSProperties
            }
          >
            <span className="store-hero-drift">
              <span className="store-hero-pop">
                <Image
                  key={product.image}
                  src={product.image}
                  alt=""
                  width={420}
                  height={420}
                  loading="eager"
                  sizes={IMAGE_SIZES}
                  className="store-hero-cutout"
                />
              </span>
            </span>
          </div>
        ))}
      </div>
      {!reduced && (
        <Button
          variant="ghost"
          size="icon-lg"
          className="store-hero-motion-toggle"
          aria-label={paused ? t.resumeMotion : t.pauseMotion}
          aria-pressed={paused}
          onClick={() => setPaused((current) => !current)}
        >
          <HugeiconsIcon
            icon={paused ? PlayIcon : PauseIcon}
            aria-hidden="true"
          />
        </Button>
      )}
    </div>
  );
}
