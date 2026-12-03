"use client";
import { useCopy } from "@/i18n/use-copy";

import { useTranslations } from "next-intl";
import { useId } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ImageAdd01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { useFileUpload } from "@/hooks/use-file-upload";
import { IMAGE_ACCEPT, imageError } from "@/lib/admin/images";
import { cn } from "@/lib/utils";
import type { FieldSpec } from "@/lib/admin/operations";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";

export function ImageUpload({
  spec,
  value,
  onChange,
  error,
  disabled,
}: {
  spec: FieldSpec;
  value: string;
  onChange: (file: File | null) => void;
  error?: string;
  disabled?: boolean;
}) {
  const copy = useCopy();
  const t = useTranslations("App");
  const id = useId();
  const [{ files, errors }, { removeFile, openFileDialog, getInputProps }] =
    useFileUpload({
      accept: IMAGE_ACCEPT,
      validateFile: imageError,
      onFilesChange: (next) => onChange(next[0]?.file ?? null),
    });
  const preview = files[0]?.preview || value;
  const message = errors[0] || error;
  const label = copy(spec.label).toLowerCase();

  return (
    <Field
      data-invalid={!!message}
      data-disabled={disabled}
      className="@md/field-group:col-span-2"
    >
      <FieldLabel htmlFor={id}>
        {copy(spec.label)}
        {!spec.required && ` ${t("optional")}`}
      </FieldLabel>
      <div className="flex items-center gap-4">
        <div className="relative inline-flex">
          <Button
            id={id}
            type="button"
            variant="outline"
            className="relative size-20 overflow-hidden p-0"
            aria-label={
              preview
                ? t("changeValue", { v0: label })
                : t("uploadValue", { v0: label })
            }
            aria-describedby={`${id}-help${message ? ` ${id}-error` : ""}`}
            aria-invalid={!!message}
            aria-errormessage={message ? `${id}-error` : undefined}
            data-field-path={spec.key}
            onClick={openFileDialog}
            disabled={disabled}
          >
            {preview ? (
              // Local blob previews and existing external URLs do not need the image optimizer.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                alt={`${copy(spec.label)} preview`}
                src={preview}
                width={80}
                height={80}
                className={cn(
                  "size-full",
                  spec.image?.fit === "contain"
                    ? "object-contain"
                    : "object-cover",
                )}
              />
            ) : (
              <HugeiconsIcon icon={ImageAdd01Icon} aria-hidden="true" />
            )}
          </Button>
          {preview && (
            <Button
              type="button"
              aria-label={t("removeValue", { v0: label })}
              className="absolute -top-2 -right-2 rounded-full border-2 border-background"
              size="icon-xs"
              onClick={() => removeFile(files[0]?.id)}
              disabled={disabled}
            >
              <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
            </Button>
          )}
          <input
            {...getInputProps()}
            aria-label={t("uploadValueFile", { v0: label })}
            className="sr-only"
            tabIndex={-1}
            disabled={disabled}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          {files[0] && (
            <p className="truncate text-sm" title={files[0].file.name}>
              {files[0].file.name}
            </p>
          )}
          <FieldDescription id={`${id}-help`}>
            {copy(
              spec.help ??
                "JPG, PNG, WebP, or GIF. Up to 5 MB. Changes apply when you save.",
            )}
          </FieldDescription>
        </div>
      </div>
      {message && (
        <FieldError id={`${id}-error`} role="alert">
          {copy(message)}
        </FieldError>
      )}
    </Field>
  );
}
