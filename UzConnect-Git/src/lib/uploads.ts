import { supabase } from "@/integrations/supabase/client";

export const MAX_UPLOAD_BYTES = 600 * 1024 * 1024;
export const UPLOAD_BUCKET = "repo-uploads";

export function uploadSizeError(size: number): string | null {
  return !Number.isSafeInteger(size) || size < 0 || size > MAX_UPLOAD_BYTES
    ? "Fayl hajmi 600 MB dan oshmasligi kerak."
    : null;
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** Stream chunks directly to Cloud, never buffering a large file in the app server. */
export async function uploadRepoFile(
  file: File,
  objectName: string,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
): Promise<void> {
  const sizeError = uploadSizeError(file.size);
  if (sizeError) throw new Error(sizeError);
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) throw new Error("Fayl yuklash uchun hisobingizga kiring.");
  const { Upload } = await import("tus-js-client");
  if (signal.aborted) throw new Error("Yuklash bekor qilindi.");
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", cancel);
    const upload = new Upload(file, {
      endpoint: `${import.meta.env["VITE_SUPABASE_URL"]}/storage/v1/upload/resumable`,
      headers: {
        authorization: `Bearer ${data.session.access_token}`,
        apikey: import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
      },
      chunkSize: 6 * 1024 * 1024,
      retryDelays: [0, 1000, 3000, 5000],
      uploadDataDuringCreation: true,
      storeFingerprintForResuming: false,
      removeFingerprintOnSuccess: true,
      metadata: {
        bucketName: UPLOAD_BUCKET,
        objectName,
        contentType: file.type || "application/octet-stream",
        cacheControl: "3600",
      },
      onProgress: (sent, total) => onProgress(total ? Math.round((sent / total) * 100) : 100),
      onError: () => {
        cleanup();
        reject(new Error("Fayl yuklanmadi. Internetni tekshiring va qayta urinib ko‘ring."));
      },
      onSuccess: () => { cleanup(); resolve(); },
    });
    function cancel() {
      void upload.abort(true).catch(() => undefined);
      cleanup();
      reject(new Error("Yuklash bekor qilindi."));
    }
    signal.addEventListener("abort", cancel, { once: true });
    upload.start();
  });
}