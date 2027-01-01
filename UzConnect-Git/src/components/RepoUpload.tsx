import { useEffect, useRef, useState, type FormEvent } from "react";
import { Upload, FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { normalizeFilePath } from "@/lib/validation";
import { formatBytes, uploadRepoFile, uploadSizeError, UPLOAD_BUCKET } from "@/lib/uploads";

export function RepoUpload({ repoId, existingPaths, onUploaded }: {
  repoId: string;
  existingPaths: string[];
  onUploaded: (path: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file || busy) return;
    setError(null);
    const normalized = normalizeFilePath(path);
    const sizeError = uploadSizeError(file.size);
    if (sizeError) { setError(sizeError); return; }
    if (!normalized) { setError("Fayl nomini to‘g‘ri kiriting."); return; }
    if (existingPaths.includes(normalized)) { setError("Bu nomli fayl allaqachon bor. Boshqa nom kiriting."); return; }
    const abort = new AbortController();
    controller.current = abort;
    const objectName = `${repoId}/${crypto.randomUUID()}/file`;
    let saved = false;
    setBusy(true);
    setPercent(0);
    try {
      await uploadRepoFile(file, objectName, setPercent, abort.signal);
      if (abort.signal.aborted) throw new Error("Yuklash bekor qilindi.");
      const result = await supabase.from("repo_files").insert({
        repo_id: repoId, path: normalized, content: "", storage_path: objectName,
        size_bytes: file.size, mime_type: file.type || "application/octet-stream",
      });
      if (result.error) throw new Error("Fayl ma’lumotlari saqlanmadi. Qayta urinib ko‘ring.");
      saved = true;
      setOpen(false);
      setFile(null);
      setPath("");
      await onUploaded(normalized);
    } catch (e) {
      if (!saved) await supabase.storage.from(UPLOAD_BUCKET).remove([objectName]);
      setError(e instanceof Error ? e.message : "Fayl yuklanmadi.");
    } finally {
      setBusy(false);
      controller.current = null;
    }
  }

  return <>
    <Button size="sm" variant="outline" onClick={() => { setError(null); setOpen(true); }}><Upload />Fayl yuklash</Button>
    <Dialog open={open} onOpenChange={(value) => { if (!busy) setOpen(value); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Repozitoriyga fayl yuklash</DialogTitle>
          <DialogDescription>Bitta fayl — 600 MB gacha. Fayl GitHub’ga emas, Lovable Cloud’ga saqlanadi.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <div className="rounded-md border border-dashed border-border bg-muted/40 p-5">
            <FileUp className="mb-3 size-7 text-link" />
            <Label htmlFor="upload-file">Faylni tanlang</Label>
            <Input id="upload-file" type="file" className="mt-3" disabled={busy} onChange={(e) => {
              const selected = e.target.files?.[0] ?? null;
              setFile(selected);
              setPath(selected?.name ?? "");
              setError(selected ? uploadSizeError(selected.size) : null);
            }} />
            {file ? <p className="mt-2 break-all text-sm text-muted-foreground">{file.name} · {formatBytes(file.size)}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="upload-path">Repozitoriydagi fayl nomi</Label>
            <Input id="upload-path" value={path} onChange={(e) => setPath(e.target.value)} placeholder="masalan: loyiha.zip" disabled={busy} />
          </div>
          {busy ? <div className="space-y-2" role="status">
            <p className="text-sm">Yuklanmoqda… {percent}%</p>
            <Progress value={percent} aria-label="Fayl yuklash jarayoni" />
            <p className="text-xs text-muted-foreground">Yuklash tugaguncha bu sahifani ochiq qoldiring.</p>
          </div> : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => busy ? controller.current?.abort() : setOpen(false)}>Bekor qilish</Button>
            <Button type="submit" disabled={busy || !file || !!uploadSizeError(file.size)}>{busy ? "Yuklanmoqda…" : "Yuklash"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}