"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";

type FilePreview = { id: string; file: File; preview: string };

/** Single-file selection with local previews; persistence belongs to the form. */
export function useFileUpload({
  accept,
  validateFile,
  onFilesChange,
}: {
  accept: string;
  validateFile?: (file: File) => string | undefined;
  onFilesChange?: (files: FilePreview[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<FilePreview[]>([]);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(
    () => () => {
      for (const file of files) URL.revokeObjectURL(file.preview);
    },
    [files],
  );

  const selectFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const error = validateFile?.(file);
    if (error) {
      setErrors([error]);
      return;
    }
    const next = [
      { id: crypto.randomUUID(), file, preview: URL.createObjectURL(file) },
    ];
    setFiles(next);
    setErrors([]);
    onFilesChange?.(next);
  };

  return [
    { files, errors },
    {
      removeFile: (id?: string) => {
        if (id && !files.some((file) => file.id === id)) return;
        setFiles([]);
        setErrors([]);
        onFilesChange?.([]);
      },
      openFileDialog: () => input.current?.click(),
      getInputProps: () => ({
        ref: input,
        type: "file" as const,
        accept,
        multiple: false,
        onChange: selectFile,
      }),
    },
  ] as const;
}
