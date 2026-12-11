"use client";

import { useState } from "react";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import { PackageIcon } from "@hugeicons/core-free-icons";
import { text, type Row } from "@/lib/admin/format";

export function ProductThumbnail({ product }: { product?: Row }) {
  const [failed, setFailed] = useState("");
  const src = text(product?.image_url, "");
  return (
    <span
      data-slot="product-thumbnail"
      className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted"
    >
      {src && failed !== src ? (
        <Image
          src={src}
          alt={text(product?.name, "")}
          width={48}
          height={48}
          unoptimized
          className="size-full object-cover"
          onError={() => setFailed(src)}
        />
      ) : (
        <HugeiconsIcon icon={PackageIcon} aria-hidden="true" />
      )}
    </span>
  );
}
