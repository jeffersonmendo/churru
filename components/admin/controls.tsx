"use client";
import { useCopy } from "@/i18n/use-copy";
import { useTranslations } from "next-intl";
import { useId } from "react";
import {
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldContent,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
} from "@/components/ui/combobox";
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
} from "@/components/ui/input-group";
import { DateInput } from "./date-input";
import { fieldHelp, fieldPlaceholder } from "@/lib/admin/field-help";
import {
  fieldInputAttributes,
  acceptsNumericInput,
} from "@/lib/admin/field-input";
import { TagInput } from "./tag-input";
import { PhoneInput } from "./phone-input";
import { selectIcon } from "./select-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Mail01Icon, Link01Icon } from "@hugeicons/core-free-icons";
import type { FieldSpec, Option } from "@/lib/admin/operations";
export function Choice({
  value,
  onChange,
  options,
  label,
  id,
  invalid,
  describedBy,
  optional = false,
  name,
  errorId,
  required,
  placeholder,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  label: string;
  id?: string;
  invalid?: boolean;
  describedBy?: string;
  optional?: boolean;
  name?: string;
  errorId?: string;
  required?: boolean;
  placeholder?: string;
  disabled?: boolean;
}) {
  const copy = useCopy();
  const t = useTranslations("App");
  const prompt = placeholder ?? t("chooseValue", { v0: label.toLowerCase() });
  return (
    <Select
      disabled={disabled}
      name={name}
      required={required}
      items={[{ value: null, label: prompt }, ...options]}
      value={value || null}
      onValueChange={(v) => onChange(v ?? "")}
    >
      <SelectTrigger
        id={id}
        className="w-full"
        aria-label={label}
        aria-required={required}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        aria-errormessage={errorId}
        data-field-path={name}
      >
        <SelectValue placeholder={prompt}>
          {(selected: string | null) => {
            const option = options.find((option) => option.value === selected);
            return (
              <span className="flex min-w-0 items-center gap-2">
                <HugeiconsIcon
                  icon={selectIcon(selected ?? "", label)}
                  aria-hidden="true"
                />
                <span className="truncate">{option?.label ?? prompt}</span>
              </span>
            );
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {optional && <SelectItem value={null}>{t("none")}</SelectItem>}
          {!options.length && (
            <SelectItem value="unavailable" disabled>
              {t("noOptionsYet")}{" "}
            </SelectItem>
          )}
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              <HugeiconsIcon
                icon={selectIcon(o.value, label)}
                aria-hidden="true"
              />
              {o.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
export function FormField({
  spec,
  value,
  onChange,
  options,
  error,
  name,
  className,
}: {
  spec: FieldSpec;
  value: unknown;
  onChange: (v: unknown) => void;
  options?: Option[];
  error?: string;
  name?: string;
  className?: string;
}) {
  const copy = useCopy();
  const t = useTranslations("App");
  const id = useId();
  const path = name ?? spec.key;
  const help = copy(fieldHelp(spec) ?? "");
  const placeholder = fieldPlaceholder(spec, copy);
  const inputAttributes = fieldInputAttributes(spec);
  const describedBy =
    [help ? `${id}-help` : "", error ? `${id}-error` : ""]
      .filter(Boolean)
      .join(" ") || undefined;
  const accessibility = {
    "aria-invalid": !!error,
    "aria-describedby": describedBy,
    "aria-errormessage": error ? `${id}-error` : undefined,
    "data-field-path": path,
    name: path,
  };
  const InputControl = ["money", "percent", "email", "url"].includes(
    spec.kind ?? "",
  )
    ? InputGroupInput
    : Input;
  const content =
    spec.kind === "boolean" ? (
      <Switch
        id={id}
        checked={Boolean(value)}
        onCheckedChange={onChange}
        {...accessibility}
      />
    ) : spec.kind === "tags" ? (
      <TagInput
        id={id}
        {...accessibility}
        value={
          Array.isArray(value)
            ? value.filter((item): item is string => typeof item === "string")
            : []
        }
        onChange={onChange}
        placeholder={placeholder}
      />
    ) : spec.kind === "tel" ? (
      <PhoneInput
        id={id}
        {...accessibility}
        value={String(value ?? "")}
        onChange={onChange}
        required={spec.required}
      />
    ) : spec.kind === "select" ? (
      <Choice
        id={id}
        label={copy(spec.label)}
        placeholder={placeholder}
        value={String(value ?? "")}
        onChange={onChange}
        options={
          options ??
          spec.options?.map((o) => ({ ...o, label: copy(o.label) })) ??
          []
        }
        invalid={!!error}
        describedBy={describedBy}
        required={spec.required}
        optional={!spec.required}
        name={path}
        errorId={error ? `${id}-error` : undefined}
      />
    ) : spec.kind === "reason" ? (
      <Combobox
        modal={false}
        items={(spec.options ?? []).map((option) => copy(option.label))}
        inputValue={String(value ?? "")}
        value={String(value ?? "") || null}
        onInputValueChange={(next, details) => {
          if (
            ["input-change", "input-clear", "clear-press"].includes(
              details.reason,
            )
          )
            onChange(next);
        }}
        onValueChange={(next, details) => {
          if (next !== null || details.reason === "clear-press")
            onChange(next ?? "");
        }}
      >
        <ComboboxInput
          id={id}
          {...accessibility}
          placeholder={placeholder}
          showClear
        />
        <ComboboxContent>
          <ComboboxEmpty>
            {t("noMatchingReasonsYouCanKeepYourOwnText")}{" "}
          </ComboboxEmpty>
          <ComboboxList>
            {(item: string) => (
              <ComboboxItem key={item} value={item}>
                {item}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    ) : spec.kind === "textarea" ? (
      <Textarea
        className="max-h-48 resize-y"
        id={id}
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        {...accessibility}
        required={spec.required}
        rows={3}
        placeholder={placeholder}
      />
    ) : spec.kind === "date" || spec.kind === "datetime" ? (
      <DateInput
        id={id}
        label={copy(spec.label)}
        labelledBy={`${id}-label`}
        value={String(value ?? "")}
        onChange={onChange}
        dateTime={spec.kind === "datetime"}
        {...accessibility}
        required={spec.required}
      />
    ) : (
      <InputControl
        id={id}
        {...inputAttributes}
        onKeyDown={(event) => {
          if (
            inputAttributes.type !== "number" ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey
          )
            return;
          if (
            ["e", "E", "+"].includes(event.key) ||
            (spec.kind === "integer" && [".", ","].includes(event.key)) ||
            (event.key === "-" && Number(inputAttributes.min) >= 0)
          )
            event.preventDefault();
        }}
        onPaste={(event) => {
          if (
            inputAttributes.type === "number" &&
            !acceptsNumericInput(
              spec,
              event.clipboardData.getData("text").trim(),
            )
          )
            event.preventDefault();
        }}
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        {...accessibility}
        required={spec.required}
        placeholder={placeholder}
      />
    );
  const control = ["money", "percent", "email", "url"].includes(
    spec.kind ?? "",
  ) ? (
    <InputGroup>
      {content}
      <InputGroupAddon
        align={spec.kind === "percent" ? "inline-end" : "inline-start"}
        aria-hidden="true"
      >
        {spec.kind === "money" ? (
          "USD"
        ) : spec.kind === "percent" ? (
          "%"
        ) : (
          <HugeiconsIcon
            icon={spec.kind === "email" ? Mail01Icon : Link01Icon}
          />
        )}
      </InputGroupAddon>
    </InputGroup>
  ) : (
    content
  );
  const label = (
    <FieldLabel
      id={`${id}-label`}
      htmlFor={
        spec.kind === "date" || spec.kind === "datetime" ? undefined : id
      }
    >
      {copy(spec.label)}
      {!spec.required && spec.kind !== "boolean" && (
        <span className="text-muted-foreground"> {t("optional")}</span>
      )}
    </FieldLabel>
  );
  const feedback = (
    <>
      {help && <FieldDescription id={`${id}-help`}>{help}</FieldDescription>}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </>
  );
  return (
    <Field
      className={className}
      data-invalid={!!error}
      orientation={spec.kind === "boolean" ? "horizontal" : "vertical"}
    >
      {spec.kind === "boolean" ? (
        <>
          {control}
          <FieldContent>
            {label}
            {feedback}
          </FieldContent>
        </>
      ) : (
        <>
          {label}
          <FieldContent className="gap-3">
            {control}
            {feedback}
          </FieldContent>
        </>
      )}
    </Field>
  );
}
