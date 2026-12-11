"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useCopy } from "@/i18n/use-copy";
import { type Row } from "@/lib/admin/format";
import { type Operation } from "@/lib/admin/operations";
import {
  validateCompositeRecord,
  operationErrors,
} from "@/lib/admin/validation";
import {
  FormOverlay,
  FormOverlayBody,
  FormOverlayFooter,
} from "./form-overlay";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemGroup,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemActions,
} from "@/components/ui/item";

/** Keep repeatable editors out of the parent form and commit only valid drafts. */
export function RecordCollection({
  items,
  onChange,
  create,
  title,
  addLabel,
  description,
  summary,
  children,
  operation,
  name,
  errors,
  validationAttempt,
}: {
  items: Row[];
  onChange: (items: Row[]) => void;
  create: () => Row;
  title: string;
  addLabel: string;
  description?: string;
  summary: (
    item: Row,
    index: number,
  ) => { title: string; description?: string; media?: ReactNode };
  children: (
    draft: Row,
    change: (patch: Row) => void,
    index: number,
    errors: Record<string, string>,
    attempt: number,
  ) => ReactNode;
  operation: Operation;
  name: string;
  errors: Record<string, string>;
  validationAttempt: number;
}) {
  const t = useTranslations("App");
  const copy = useCopy();
  const [editing, setEditing] = useState<{ index: number; draft: Row } | null>(
    null,
  );
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);
  const revealed = useRef(0);
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!validationAttempt || revealed.current === validationAttempt) return;
    revealed.current = validationAttempt;
    const path = Object.keys(errors).find((key) => key.startsWith(`${name}.`));
    if (!path) return;
    const index = Number(path.slice(name.length + 1).split(".")[0]);
    if (!items[index]) return;
    setEditing({ index, draft: structuredClone(items[index]) });
    setLocalErrors(
      Object.fromEntries(
        Object.entries(errors).filter(([key]) =>
          key.startsWith(`${name}.${index}.`),
        ),
      ),
    );
    setAttempt((n) => n + 1);
  }, [errors, items, name, validationAttempt]);
  useEffect(() => {
    if (!attempt) return;
    const frame = requestAnimationFrame(() => {
      const invalid = editor.current?.querySelector<HTMLElement>(
        '[aria-invalid="true"]',
      );
      invalid?.focus();
      invalid?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [attempt]);
  const close = () => {
    setEditing(null);
    setLocalErrors({});
  };
  const edit = (index: number, draft: Row) => {
    setLocalErrors({});
    setEditing({ index, draft: structuredClone(draft) });
  };
  const validate = (draft: Row, index: number) =>
    operationErrors(
      operation,
      validateCompositeRecord(operation, name, index, draft),
      copy,
    );
  return (
    <>
      <ItemGroup>
        {items.map((item, index) => {
          const info = summary(item, index);
          return (
            <Item key={index} variant="outline" size="sm">
              {info.media}
              <ItemContent className="min-w-0">
                <ItemTitle>{info.title}</ItemTitle>
                {info.description && (
                  <ItemDescription className="line-clamp-none">
                    {info.description}
                  </ItemDescription>
                )}
              </ItemContent>
              <ItemActions className="flex-wrap">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={t("editRecordNamed", { v0: info.title })}
                  onClick={() => edit(index, item)}
                >
                  {t("edit")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={t("removeRecordNamed", { v0: info.title })}
                  onClick={() => onChange(items.filter((_, i) => i !== index))}
                >
                  {t("remove")}
                </Button>
              </ItemActions>
            </Item>
          );
        })}
      </ItemGroup>
      <FormOverlay
        open={!!editing}
        onOpenChange={(open) => {
          if (open) edit(items.length, create());
          else close();
        }}
        long
        title={title}
        description={description}
        trigger={
          <Button type="button" variant="outline">
            {addLabel}
          </Button>
        }
      >
        {editing && (
          <>
            <FormOverlayBody>
              <div ref={editor}>
                {children(
                  editing.draft,
                  (patch) => {
                    const draft = { ...editing.draft, ...patch };
                    setEditing({ ...editing, draft });
                    if (Object.keys(localErrors).length)
                      setLocalErrors(validate(draft, editing.index));
                  },
                  editing.index,
                  localErrors,
                  attempt,
                )}
              </div>
            </FormOverlayBody>
            <FormOverlayFooter>
              <Button type="button" variant="outline" onClick={close}>
                {t("cancel")}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const feedback = validate(editing.draft, editing.index);
                  setLocalErrors(feedback);
                  if (Object.keys(feedback).length) {
                    setAttempt((n) => n + 1);
                    return;
                  }
                  onChange(
                    editing.index === items.length
                      ? [...items, editing.draft]
                      : items.map((row, i) =>
                          i === editing.index ? editing.draft : row,
                        ),
                  );
                  close();
                }}
              >
                {t("saveRecord")}
              </Button>
            </FormOverlayFooter>
          </>
        )}
      </FormOverlay>
    </>
  );
}
