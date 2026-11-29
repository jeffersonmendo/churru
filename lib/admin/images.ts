export type ImageBucket = "product-images" | "brand-images";
export const IMAGE_MAX_SIZE = 5 * 1024 * 1024;
export const IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
} as const;
export const IMAGE_ACCEPT = Object.keys(IMAGE_TYPES).join(",");

export function imageError(file: Pick<File, "size" | "type">) {
  if (!Object.hasOwn(IMAGE_TYPES, file.type))
    return "Choose a JPG, PNG, WebP, or GIF image.";
  if (!file.size) return "This image is empty. Choose another file.";
  if (file.size > IMAGE_MAX_SIZE) return "Choose an image no larger than 5 MB.";
}

export function imagePath(userId: string, id: string, type: string) {
  if (!Object.hasOwn(IMAGE_TYPES, type))
    throw new Error("Unsupported image type.");
  return `${userId}/${id}.${IMAGE_TYPES[type as keyof typeof IMAGE_TYPES]}`;
}
