"use client";

import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Sun03Icon,
  Moon02Icon,
  ComputerIcon,
} from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function ThemeMenuItems() {
  const { theme, setTheme } = useTheme();
  const t = useTranslations("App");

  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>{t("appearance")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={theme ?? "system"}
        onValueChange={setTheme}
      >
        <DropdownMenuRadioItem value="light" closeOnClick>
          <HugeiconsIcon icon={Sun03Icon} />
          {t("themeLight")}
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="dark" closeOnClick>
          <HugeiconsIcon icon={Moon02Icon} />
          {t("themeDark")}
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="system" closeOnClick>
          <HugeiconsIcon icon={ComputerIcon} />
          {t("themeSystem")}
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  );
}

export function ModeToggle() {
  const t = useTranslations("App");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={t("toggleTheme")} />
        }
      >
        <HugeiconsIcon
          icon={Sun03Icon}
          data-icon="inline-start"
          className="dark:hidden"
        />
        <HugeiconsIcon
          icon={Moon02Icon}
          data-icon="inline-start"
          className="hidden dark:block"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <ThemeMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
