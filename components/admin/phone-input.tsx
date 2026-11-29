"use client";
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
  const [country, setCountry] = useState<CountryCode>(
    () => phoneParts(value).country,
  );
  const parts = phoneParts(value, country);
  const selected = phoneCountries.find(
    (option) => option.value === parts.country,
  )!;
  return (
    <Combobox
      items={phoneCountries}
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
            aria-label={`Phone country: ${selected.name} (+${selected.callingCode})`}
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
          aria-label="Search phone country"
          placeholder="Search country or calling code"
          showTrigger={false}
        />
        <ComboboxEmpty>No matching countries.</ComboboxEmpty>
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
