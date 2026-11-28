"use client";
import { useId } from "react";
import { format } from "date-fns";
import {
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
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
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import type { FieldSpec, Option } from "@/lib/admin/operations";
export function Choice({
  value,
  onChange,
  options,
  label,
  id,
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  label: string;
  id?: string;
  invalid?: boolean;
}) {
  return (
    <Select
      items={options}
      value={value || null}
      onValueChange={(v) => onChange(v ?? "")}
    >
      <SelectTrigger
        id={id}
        className="w-full"
        aria-label={label}
        aria-invalid={invalid}
      >
        <SelectValue placeholder="Select an option" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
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
}: {
  spec: FieldSpec;
  value: unknown;
  onChange: (v: unknown) => void;
  options?: Option[];
  error?: string;
}) {
  const id = useId();
  const content =
    spec.kind === "boolean" ? (
      <Switch
        id={id}
        checked={Boolean(value)}
        onCheckedChange={onChange}
        aria-invalid={!!error}
      />
    ) : spec.kind === "select" ? (
      <Choice
        id={id}
        label={spec.label}
        value={String(value ?? "")}
        onChange={onChange}
        options={options ?? spec.options ?? []}
        invalid={!!error}
      />
    ) : spec.kind === "textarea" ? (
      <Textarea
        className="max-h-48 resize-y"
        id={id}
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        required={spec.required}
        rows={3}
      />
    ) : spec.kind === "date" ? (
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="date"
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error}
          required={spec.required}
        />
        <Popover>
          <PopoverTrigger
            render={<Button variant="outline" type="button" />}
            aria-label={`Open ${spec.label} calendar`}
          >
            Calendar
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0">
            <Calendar
              mode="single"
              selected={
                typeof value === "string" && value
                  ? new Date(value + "T12:00:00")
                  : undefined
              }
              onSelect={(date) =>
                onChange(date ? format(date, "yyyy-MM-dd") : "")
              }
            />
          </PopoverContent>
        </Popover>
      </div>
    ) : (
      <Input
        id={id}
        type={
          spec.kind === "datetime"
            ? "datetime-local"
            : spec.kind === "time"
              ? "time"
              : spec.kind === "email"
                ? "email"
                : spec.kind === "url"
                  ? "url"
                  : "text"
        }
        inputMode={
          ["integer", "money", "percent"].includes(spec.kind ?? "")
            ? "decimal"
            : undefined
        }
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        required={spec.required}
        placeholder={spec.kind === "money" ? "0.00" : undefined}
      />
    );
  return (
    <Field
      data-invalid={!!error}
      orientation={spec.kind === "boolean" ? "horizontal" : "vertical"}
    >
      <FieldLabel htmlFor={id}>
        {spec.label}
        {spec.kind === "datetime" ? " (California time)" : ""}
        {!spec.required && spec.kind !== "boolean" ? (
          <span className="text-muted-foreground"> (optional)</span>
        ) : null}
      </FieldLabel>
      {content}
      {spec.help && <FieldDescription>{spec.help}</FieldDescription>}
      {error && <FieldError>{error}</FieldError>}
    </Field>
  );
}
