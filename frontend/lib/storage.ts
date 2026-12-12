import { STORAGE_BUCKET } from "./constants";
import { createClient } from "./supabase";

const ALLOWED_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/avif"];
const ALLOWED_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "avif"];
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

export function validateImageFile(file: File): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  // Some mobile galleries omit the MIME type when a picture is selected.
  if (!ALLOWED_TYPES.includes(file.type) && !ALLOWED_EXTENSIONS.includes(extension)) {
    return "Format accepté : JPG, PNG ou WebP.";
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return "L'image ne doit pas dépasser 5 Mo.";
  }
  return null;
}

function extensionFor(file: File): "jpg" | "png" | "webp" | "avif" {
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  if (file.type === "image/avif") return "avif";
  if (!file.type) {
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (extension === "png" || extension === "webp" || extension === "avif") return extension;
  }
  return "jpg";
}

const MAX_DIMENSION = 1280;
const WEBP_QUALITY = 0.82;

/**
 * Réduit une photo (1280 px max, WebP) avant l'envoi : les images ne passent plus par l'optimiseur
 * de Vercel, il faut donc qu'elles soient légères. En cas de doute (navigateur sans WebP, erreur,
 * fichier déjà plus petit), on garde le fichier d'origine.
 */
async function compressImage(file: File): Promise<File> {
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const ratio = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return file;
    }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", WEBP_QUALITY));
    if (!blob || blob.type !== "image/webp" || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.webp`, { type: "image/webp" });
  } catch {
    return file;
  }
}

function storageErrorMessage(message: string, bucket: string): string {
  const detail = message.toLowerCase();
  if (detail.includes("bucket not found")) {
    return `Le stockage « ${bucket} » est introuvable. Contactez l'administrateur.`;
  }
  if (detail.includes("row-level security") || detail.includes("not authorized") || detail.includes("permission")) {
    return "Envoi refusé. Reconnectez-vous puis réessayez.";
  }
  return "Impossible d'envoyer l'image pour le moment. Réessayez dans quelques instants.";
}

export async function uploadImage(
  file: File,
  folder: string,
): Promise<{ url: string | null; error: string | null }> {
  const supabase = createClient();
  if (!supabase) return { url: null, error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };

  const validationError = validateImageFile(file);
  if (validationError) return { url: null, error: validationError };

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { url: null, error: "Connectez-vous pour envoyer une image." };

  const prepared = await compressImage(file);
  const path = `${folder}/${user.id}/${crypto.randomUUID()}.${extensionFor(prepared)}`;

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(path, prepared, { upsert: true, contentType: prepared.type });

  if (uploadError) {
    console.error("STORAGE ERROR (uploadImage):", uploadError);
    return { url: null, error: storageErrorMessage(uploadError.message, STORAGE_BUCKET) };
  }

  const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
  return { url: data.publicUrl, error: null };
}

export async function uploadMultipleImages(
  files: File[],
  folder: string,
): Promise<{ urls: string[]; error: string | null }> {
  const invalidFile = files.map(validateImageFile).find(Boolean);
  if (invalidFile) return { urls: [], error: invalidFile };

  const urls: string[] = [];
  for (const file of files) {
    const result = await uploadImage(file, folder);
    if (result.error) return { urls, error: result.error };
    if (result.url) urls.push(result.url);
  }
  return { urls, error: null };
}

/** Uploads a card to the private bucket and returns its storage path only. */
export async function uploadStudentIdCard(file: File): Promise<{ path: string | null; error: string | null }> {
  const supabase = createClient();
  if (!supabase) return { path: null, error: "Le service est momentanément indisponible. Réessayez dans quelques minutes." };
  const validationError = validateImageFile(file);
  if (validationError) return { path: null, error: validationError };

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { path: null, error: "Connectez-vous pour envoyer votre carte." };

  const path = `${user.id}/carte.${extensionFor(file)}`;
  const { error } = await supabase.storage.from("student-ids").upload(path, file, {
    upsert: true,
    contentType: file.type,
  });
  if (error) {
    console.error("STORAGE ERROR (uploadStudentIdCard):", error);
    return { path: null, error: storageErrorMessage(error.message, "student-ids") };
  }
  return { path, error: null };
}