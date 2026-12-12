import Image from "next/image";
import { brandFont } from "@/lib/fonts";
import { cn } from "@/lib/utils";

export function BrandLockup() {
  return (
    <span className={cn("brand-lockup", brandFont.className)}>
      <span className="brand-mark" aria-hidden="true">
        <Image src="/churru-mark.svg" alt="" width={40} height={40} />
      </span>
      <span className="brand-wordmark">
        churru<span className="brand-dot">.</span>
      </span>
    </span>
  );
}
