"use client";

import type { ComponentProps } from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

export function ThemeProvider({
  children,
  scriptProps,
  ...props
}: ComponentProps<typeof NextThemesProvider>) {
  // The bootstrap executes in the initial server HTML. A locale change can
  // remount this provider on the client, where next-themes effects apply the
  // theme and React must receive an inert copy, not a new executable script.
  const bootstrapProps =
    typeof window === "undefined"
      ? scriptProps
      : { ...scriptProps, type: "application/x-next-themes" };

  return (
    <NextThemesProvider {...props} scriptProps={bootstrapProps}>
      {children}
    </NextThemesProvider>
  );
}
