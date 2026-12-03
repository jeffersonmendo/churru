"use client";

import { useLocale } from "next-intl";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { parseDate, parseDateTime } from "@internationalized/date";
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  DateInput as AriaDateInput,
  DatePicker,
  DateSegment,
  Dialog,
  Group,
  Heading,
  I18nProvider,
  Popover,
} from "react-aria-components";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  Calendar03Icon,
  Cancel01Icon,
} from "@hugeicons/core-free-icons";
import { buttonVariants } from "@/components/ui/button";
import { calendarInputValue } from "@/lib/admin/field-input";

type Props = {
  id: string;
  label: string;
  labelledBy?: string;
  value: string;
  onChange: (value: string) => void;
  name?: string;
  required?: boolean;
  dateTime?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-errormessage"?: string;
  "data-field-path"?: string;
};

/** Calendar values stay local ISO strings; timezone conversion belongs to the RPC adapter. */
export function DateInput({
  id,
  label,
  labelledBy,
  value,
  onChange,
  name,
  required,
  dateTime = false,
  ...props
}: Props) {
  const locale = useLocale();
  const t = useTranslations("App");
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  let selected = null;
  try {
    selected = value
      ? dateTime
        ? parseDateTime(value)
        : parseDate(value)
      : null;
  } catch {
    // Invalid persisted input remains empty and is checked by the form schema.
  }
  return (
    <I18nProvider locale={locale}>
      <DatePicker
        ref={setContainer}
        id={id}
        data-field-path={props["data-field-path"]}
        data-slot="date-picker"
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        aria-describedby={props["aria-describedby"]}
        aria-errormessage={props["aria-errormessage"]}
        aria-invalid={props["aria-invalid"]}
        isInvalid={props["aria-invalid"]}
        isRequired={required}
        validationBehavior="aria"
        name={name}
        value={selected}
        onChange={(next) => onChange(calendarInputValue(next, dateTime))}
        granularity={dateTime ? "minute" : "day"}
        shouldCloseOnSelect
      >
        <Group className="flex min-h-9 items-center rounded-md border border-input bg-transparent px-2.5 text-sm shadow-xs transition-[color,box-shadow] data-focus-within:border-ring data-focus-within:ring-3 data-focus-within:ring-ring/50 data-invalid:border-destructive data-disabled:opacity-50">
          <AriaDateInput className="flex flex-1 items-center py-1.5">
            {(segment) => (
              <DateSegment
                segment={segment}
                className="rounded-sm px-0.5 tabular-nums outline-none data-placeholder:text-muted-foreground data-focused:bg-accent data-focused:text-accent-foreground"
              />
            )}
          </AriaDateInput>
          {!required && value && (
            <Button
              slot={null}
              aria-label={t("clearValue", { v0: label.toLowerCase() })}
              onPress={() => onChange("")}
              className={buttonVariants({ variant: "ghost", size: "icon-xs" })}
            >
              <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
            </Button>
          )}
          <Button
            aria-label={t("openValueCalendar", { v0: label.toLowerCase() })}
            aria-labelledby=""
            className={buttonVariants({ variant: "ghost", size: "icon-xs" })}
          >
            <HugeiconsIcon icon={Calendar03Icon} aria-hidden="true" />
          </Button>
        </Group>
        <Popover
          UNSTABLE_portalContainer={container ?? undefined}
          offset={4}
          placement="bottom end"
          style={{ zIndex: 50 }}
          className="z-50 rounded-lg border bg-popover text-popover-foreground shadow-md outline-none data-entering:animate-in data-exiting:animate-out data-entering:fade-in-0 data-exiting:fade-out-0"
        >
          <Dialog className="p-3 outline-none">
            <Calendar>
              <header className="mb-2 flex items-center justify-between gap-2">
                <Button
                  slot="previous"
                  className={buttonVariants({
                    variant: "ghost",
                    size: "icon-xs",
                  })}
                >
                  <HugeiconsIcon icon={ArrowLeftIcon} aria-hidden="true" />
                </Button>
                <Heading className="text-sm font-medium" />
                <Button
                  slot="next"
                  className={buttonVariants({
                    variant: "ghost",
                    size: "icon-xs",
                  })}
                >
                  <HugeiconsIcon icon={ArrowRightIcon} aria-hidden="true" />
                </Button>
              </header>
              <CalendarGrid>
                <CalendarGridHeader>
                  {(day) => (
                    <CalendarHeaderCell className="pb-2 text-xs font-normal text-muted-foreground">
                      {day}
                    </CalendarHeaderCell>
                  )}
                </CalendarGridHeader>
                <CalendarGridBody>
                  {(date) => (
                    <CalendarCell
                      date={date}
                      className="m-0.5 flex size-8 items-center justify-center rounded-md text-sm outline-none data-hovered:bg-accent data-selected:bg-primary data-selected:text-primary-foreground data-focus-visible:ring-2 data-focus-visible:ring-ring data-outside-month:text-muted-foreground data-disabled:opacity-30"
                    />
                  )}
                </CalendarGridBody>
              </CalendarGrid>
            </Calendar>
          </Dialog>
        </Popover>
      </DatePicker>
    </I18nProvider>
  );
}
