"use client";
import { useLocale } from "next-intl";
import { useTranslations } from "next-intl";
import { useState, type InputHTMLAttributes } from "react";
import type { CountryCode } from "libphonenumber-js/min";
import {
  phoneCountries,
  phoneParts,
  internationalPhone,
} from "@/lib/admin/phone";
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group";
import {
  Combobox,
  ComboboxTrigger,
  ComboboxContent,
  ComboboxInput,
  ComboboxEmpty,
  ComboboxList,
  ComboboxItem,
} from "@/components/ui/combobox";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type"
> & { value: string; onChange: (value: string) => void };
export function PhoneInput({
  value,
  onChange,
  name,
  placeholder = "2025550123",
  ...props
}: Props) {
  const locale = useLocale();
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const countries = phoneCountries
    .map((country) => ({
      ...country,
      name: names.of(country.value) ?? country.name,
      label: `${names.of(country.value) ?? country.name} +${country.callingCode}`,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  const t = useTranslations("App");
  const [country, setCountry] = useState<CountryCode>(
    () => phoneParts(value).country,
  );
  const parts = phoneParts(value, country);
  const selected = countries.find((option) => option.value === parts.country)!;
  return (
    <Combobox
      items={countries}
      value={selected}
      modal={false}
      itemToStringLabel={(option) => option.label}
      onValueChange={(option) => {
        if (!option) return;
        setCountry(option.value);
        onChange(internationalPhone(option.value, parts.national));
      }}
    >
      <InputGroup>
        <InputGroupInput
          {...props}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          value={parts.national}
          placeholder={placeholder}
          onChange={(event) => {
            const text = event.target.value;
            if (text.trim().startsWith("+")) {
              const next = phoneParts(text);
              setCountry(next.country);
              onChange(internationalPhone(next.country, next.national));
            } else onChange(internationalPhone(parts.country, text));
          }}
        />
        <InputGroupAddon align="inline-start">
          <ComboboxTrigger
            render={<InputGroupButton variant="ghost" />}
            aria-label={t("phoneCountryValueValue", {
              v0: selected.name,
              v1: selected.callingCode,
            })}
            aria-describedby={props["aria-describedby"]}
            disabled={props.disabled}
          >
            <span aria-hidden="true">{selected.flag}</span>
            <span>+{selected.callingCode}</span>
          </ComboboxTrigger>
        </InputGroupAddon>
      </InputGroup>
      {name && <input type="hidden" name={name} value={value} />}
      <ComboboxContent className="w-72">
        <ComboboxInput
          aria-label={t("searchPhoneCountry")}
          placeholder={t("searchCountryOrCallingCode")}
          showTrigger={false}
        />
        <ComboboxEmpty>{t("noMatchingCountries")}</ComboboxEmpty>
        <ComboboxList>
          {(option: (typeof phoneCountries)[number]) => (
            <ComboboxItem key={option.value} value={option}>
              <span aria-hidden="true">{option.flag}</span>
              <span>{option.name}</span>
              <span className="ml-auto text-muted-foreground">
                +{option.callingCode}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
