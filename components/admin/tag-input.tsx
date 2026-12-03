"use client";
import { useTranslations } from "next-intl";
import { useState, type InputHTMLAttributes } from "react";
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxValue,
} from "@/components/ui/combobox";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange"
> & {
  value: string[];
  onChange: (value: string[]) => void;
};
export function TagInput({ value, onChange, ...props }: Props) {
  const t = useTranslations("App");
  const [query, setQuery] = useState("");
  const text = query.trim();
  return (
    <Combobox
      multiple
      open={false}
      modal={false}
      items={value}
      value={value}
      inputValue={query}
      onInputValueChange={setQuery}
      onValueChange={(next) => {
        onChange([...new Set(next.map((item) => item.trim()).filter(Boolean))]);
        setQuery("");
      }}
    >
      <ComboboxChips className="w-full">
        <ComboboxValue>
          {(selected: string[]) => (
            <>
              {selected.map((item) => (
                <ComboboxChip
                  key={item}
                  removeLabel={t("removeValue", { v0: item })}
                >
                  {item}
                </ComboboxChip>
              ))}
              <ComboboxChipsInput
                {...props}
                onKeyDownCapture={(event) => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing)
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  const item = text;
                  if (item && !value.includes(item)) onChange([...value, item]);
                  setQuery("");
                }}
              />
            </>
          )}
        </ComboboxValue>
      </ComboboxChips>
    </Combobox>
  );
}
