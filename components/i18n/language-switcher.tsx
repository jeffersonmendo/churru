"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setLocale } from "@/i18n/actions";
import { Choice } from "@/components/admin/controls";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";

export function LanguageSwitcher() {
  const locale = useLocale();
  const t = useTranslations("App");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  return (
    <Field data-invalid={failed} className="max-w-sm">
      <FieldLabel htmlFor="interface-language">{t("language")}</FieldLabel>
      <Choice
        id="interface-language"
        label={t("language")}
        value={locale}
        disabled={pending}
        invalid={failed}
        describedBy={failed ? "language-error" : undefined}
        options={[
          { value: "en", label: "English" },
          { value: "es", label: "Español" },
        ]}
        onChange={(next) =>
          startTransition(async () => {
            setFailed(false);
            try {
              await setLocale(next);
              // Discard prefetched RSC payloads from the previous language too.
              router.refresh();
            } catch {
              setFailed(true);
            }
          })
        }
      />
      {failed && (
        <FieldError id="language-error" role="alert">
          {t("languageError")}
        </FieldError>
      )}
    </Field>
  );
}
