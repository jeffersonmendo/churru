"use client";

import { createSupabaseBrowser } from "@/lib/supabase/browser";
import { imageError, imagePath, type ImageBucket } from "./images";

export async function uploadImage(
  file: File,
  bucketName: ImageBucket,
): Promise<string> {
  const invalid = imageError(file);
  if (invalid) throw new Error(invalid);
  const client = createSupabaseBrowser();
  const {
    data: { user },
    error: authError,
  } = await client.auth.getUser();
  if (authError || !user)
    throw new Error("Sign in again before uploading an image.");
  const path = imagePath(user.id, crypto.randomUUID(), file.type);
  const bucket = client.storage.from(bucketName);
  // Immutable names prevent replacements from changing other records or cached images.
  const { error } = await bucket.upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error)
    throw new Error(
      "Unable to upload the image. Check your connection and try again.",
    );
  return bucket.getPublicUrl(path).data.publicUrl;
}
