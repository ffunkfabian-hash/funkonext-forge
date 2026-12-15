import { apiRequest } from "./api.js";

/**
 * Compresses any browser-readable image file client-side to WebP (or JPEG fallback) via <canvas>,
 * stripping 100% of EXIF / GPS camera metadata before upload.
 * - avatar: 256×256 center-cropped square (~12–20 KB)
 * - community_photo: max 1280px longest edge (~65–120 KB)
 */
export async function compressImageToWebp(
  file: File,
  purpose: "avatar" | "community_photo"
): Promise<Blob> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Bitte wähle eine gültige Bilddatei (JPG, PNG oder WebP).");
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Das Bild konnte im Browser nicht gelesen werden."));
      el.src = url;
    });

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas-Kontext nicht verfügbar.");

    if (purpose === "avatar") {
      const size = 256;
      canvas.width = size;
      canvas.height = size;
      const minSide = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - minSide) / 2;
      const sy = (img.naturalHeight - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
    } else {
      const maxEdge = 1280;
      const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight, 1));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }

    const toBlob = (type: string, quality: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

    let blob = await toBlob("image/webp", 0.82);
    if (!blob || blob.size > 560 * 1024) {
      blob = await toBlob("image/webp", 0.68);
    }
    if (!blob || blob.type !== "image/webp") {
      blob = await toBlob("image/jpeg", 0.8);
    }
    if (!blob) throw new Error("Bildkomprimierung fehlgeschlagen.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function uploadCompressedExternalImage(
  file: File,
  purpose: "avatar" | "community_photo"
): Promise<{ provider: "cloudinary" | "supabase_storage"; url: string; mediaType: string; byteSize: number }> {
  const compressed = await compressImageToWebp(file, purpose);
  const ext = compressed.type === "image/webp" ? "webp" : "jpg";
  const form = new FormData();
  form.append("file", compressed, `${purpose}.${ext}`);
  return apiRequest(`/media/upload?purpose=${purpose}`, {
    method: "POST",
    body: form,
  });
}
