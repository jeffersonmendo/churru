import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseConfig } from "@/lib/supabase/config";
import type { Database } from "@/lib/database.types";
import type { Catalog } from "./cart";

/** Anonymous RPC client, intentionally separate from staff/browser authentication. */
export function publicClient() {
  const { url, key } = supabaseConfig();
  return createClient<Database, "api">(url, key, {
    db: { schema: "api" },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          cache: "no-store",
          signal: AbortSignal.timeout(12_000),
        }),
    },
  });
}
export async function getCatalog(): Promise<Catalog | null> {
  try {
    const { data, error } = await publicClient().rpc("get_menu");
    if (error || !data || typeof data !== "object" || Array.isArray(data))
      return null;
    const catalog = data as unknown as Catalog;
    const root = new URL(supabaseConfig().url);
    catalog.products = catalog.products.map((product) => {
      if (!product.image_url) return product;
      try {
        const image = new URL(product.image_url, root);
        const prefix = "/storage/v1/object/public/product-images/";
        if (image.origin === root.origin && image.pathname.startsWith(prefix)) {
          return {
            ...product,
            image_url: `/api/catalog-image?path=${encodeURIComponent(image.pathname.slice(prefix.length))}`,
          };
        }
        // Posters are messaging assets, never storefront artwork.
        if (/poster-/i.test(image.pathname))
          return { ...product, image_url: null };
        return {
          ...product,
          image_url: image.protocol === "https:" ? image.href : null,
        };
      } catch {
        return { ...product, image_url: null };
      }
    });
    return catalog;
  } catch {
    return null;
  }
}
