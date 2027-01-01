import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { BookMarked, FileText, History, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { RouteError, RouteNotFound } from "@/components/RouteStates";
import { RepoUpload } from "@/components/RepoUpload";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { formatDate } from "@/lib/format";
import { defaultFilePath, fileQuery, repoQuery } from "@/lib/queries";
import { normalizeFilePath } from "@/lib/validation";
import { formatBytes, UPLOAD_BUCKET } from "@/lib/uploads";

export const Route = createFileRoute("/_authenticated/r/$owner/$repo")({
  validateSearch: (s: Record<string, unknown>): { file?: string } => {
    const file = s["file"];
    return typeof file === "string" && file.length > 0 ? { file } : {};
  },
  loaderDeps: ({ search }) => ({ file: search.file ?? null }),
  loader: async ({ context, params, deps }) => {
    const data = await context.queryClient.ensureQueryData(repoQuery(params.owner, params.repo));
    if (!data) throw notFound();
    await context.queryClient.ensureQueryData(
      fileQuery(data.repo.id, deps.file ?? defaultFilePath(data.files)),
    );
  },
  head: ({ params }) => ({
    meta: [
      { title: `${params.owner}/${params.repo} — UzConnect Git` },
      { name: "description", content: `${params.owner}/${params.repo} repozitoriysi UzConnect Git’da.` },
      { property: "og:title", content: `${params.owner}/${params.repo} — UzConnect Git` },
      { property: "og:description", content: `${params.owner}/${params.repo} repozitoriysi UzConnect Git’da.` },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RepoPage,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

interface Editor {
  isNew: boolean;
  path: string;
  content: string;
  message: string;
}

function RepoPage() {
  const params = Route.useParams();
  const { file } = Route.useSearch();
  const { userId } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(repoQuery(params.owner, params.repo));
  if (!data) throw notFound();
  const { repo, ownerName, files, commits } = data;
  const activePath = file ?? defaultFilePath(files);
  const { data: activeFile } = useSuspenseQuery(fileQuery(repo.id, activePath));
  const isOwner = repo.owner_id === userId;
  const [editor, setEditor] = useState<Editor | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["repo", params.owner, params.repo] });
    await queryClient.invalidateQueries({ queryKey: ["file", repo.id] });
    await queryClient.invalidateQueries({ queryKey: ["repos"] });
  }

  async function record(message: string) {
    await supabase.from("commits").insert({ repo_id: repo.id, author_id: userId, message });
    await supabase.from("repositories").update({ updated_at: new Date().toISOString() }).eq("id", repo.id);
  }

  async function uploaded(path: string) {
    await record(`${path} yuklandi`);
    await refresh();
    toast.success("Fayl yuklandi.");
    await navigate({ to: "/r/$owner/$repo", params, search: { file: path } });
  }

  const save = useMutation({
    mutationFn: async (input: { path: string; content: string; message: string }) => {
      const { error: saveError } = await supabase.from("repo_files").upsert(
        { repo_id: repo.id, path: input.path, content: input.content, updated_at: new Date().toISOString() },
        { onConflict: "repo_id,path" },
      );
      if (saveError) throw new Error("Faylni saqlab bo‘lmadi. Qayta urinib ko‘ring.");
      await record(input.message);
      return input.path;
    },
    onSuccess: async (path) => {
      setEditor(null);
      await refresh();
      toast.success("Saqlandi.");
      await navigate({ to: "/r/$owner/$repo", params, search: { file: path } });
    },
    onError: (e) => setError(e.message),
  });

  const removeFile = useMutation({
    mutationFn: async (path: string) => {
      const stored = files.find((f) => f.path === path)?.storage_path;
      if (stored) {
        const result = await supabase.storage.from(UPLOAD_BUCKET).remove([stored]);
        if (result.error) throw new Error("Yuklangan faylni o‘chirib bo‘lmadi.");
      }
      const { error: deleteError } = await supabase.from("repo_files").delete().eq("repo_id", repo.id).eq("path", path);
      if (deleteError) throw new Error(deleteError.message);
      await record(`${path} o‘chirildi`);
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Fayl o‘chirildi.");
      await navigate({ to: "/r/$owner/$repo", params, search: {} });
    },
    onError: () => toast.error("Faylni o‘chirib bo‘lmadi."),
  });

  const removeRepo = useMutation({
    mutationFn: async () => {
      // Delete all stored bytes before removing their repository and metadata.
      while (true) {
        const batch = await supabase.from("repo_files").select("id, storage_path").eq("repo_id", repo.id).not("storage_path", "is", null).limit(100);
        if (batch.error) throw new Error("Fayllarni o‘qib bo‘lmadi.");
        if (!batch.data.length) break;
        const paths = batch.data.flatMap((f) => f.storage_path ? [f.storage_path] : []);
        const removed = await supabase.storage.from(UPLOAD_BUCKET).remove(paths);
        if (removed.error) throw new Error("Yuklangan fayllarni o‘chirib bo‘lmadi.");
        const deleted = await supabase.from("repo_files").delete().in("id", batch.data.map((f) => f.id));
        if (deleted.error) throw new Error("Fayl ma’lumotlarini o‘chirib bo‘lmadi.");
      }
      const { error: deleteError } = await supabase.from("repositories").delete().eq("id", repo.id);
      if (deleteError) throw new Error(deleteError.message);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["repos"] });
      toast.success("Repozitoriy o‘chirildi.");
      await navigate({ to: "/dashboard" });
    },
    onError: () => toast.error("Repozitoriyni o‘chirib bo‘lmadi."),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!editor) return;
    setError(null);
    const path = normalizeFilePath(editor.path);
    if (!path) {
      setError("Fayl nomini to‘g‘ri kiriting, masalan: src/main.ts");
      return;
    }
    if (editor.isNew && files.some((f) => f.path === path)) {
      setError("Bu nomli fayl allaqachon bor.");
      return;
    }
    const message = editor.message.trim() || (editor.isNew ? `${path} qo‘shildi` : `${path} yangilandi`);
    save.mutate({ path, content: editor.content, message: message.slice(0, 200) });
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0">
          <h1 className="flex min-w-0 items-center gap-2 text-xl">
            {repo.is_private ? (
              <Lock className="size-5 shrink-0 text-muted-foreground" />
            ) : (
              <BookMarked className="size-5 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate">
              <span className="text-link">{ownerName}</span>
              <span className="text-muted-foreground"> / </span>
              <span className="font-semibold text-link">{repo.name}</span>
            </span>
            <Badge variant="outline" className="shrink-0 font-normal text-muted-foreground">
              {repo.is_private ? "Yopiq" : "Ochiq"}
            </Badge>
          </h1>
          {repo.description ? <p className="mt-2 text-sm text-muted-foreground">{repo.description}</p> : null}
        </div>
        {isOwner ? (
          <div className="flex flex-wrap gap-2">
          <RepoUpload repoId={repo.id} existingPaths={files.map((f) => f.path)} onUploaded={uploaded} />
          <Button
            size="sm"
            className="shrink-0"
            onClick={() => {
              setError(null);
              setEditor({ isNew: true, path: "", content: "", message: "" });
            }}
          >
            <Plus />
            Fayl qo‘shish
          </Button>
          </div>
        ) : null}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-6">
          <section className="overflow-hidden rounded-md border border-border bg-card">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold">Fayllar</h2>
              <span className="text-xs text-muted-foreground">Yuklash: 600 MB gacha</span>
            </div>
            {files.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                Bu repozitoriyda hali fayl yo‘q.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {files.map((f) => (
                  <li key={f.id}>
                    <Link
                      to="/r/$owner/$repo"
                      params={params}
                      search={{ file: f.path }}
                      className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 text-sm hover:bg-accent ${
                        f.path === activePath ? "bg-accent" : ""
                      }`}
                    >
                      <FileText className="size-4 text-muted-foreground" />
                      <span className="truncate font-mono">{f.path}</span>
                      <span className="text-xs text-muted-foreground">{f.storage_path ? formatBytes(f.size_bytes) : formatDate(f.updated_at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {activeFile ? (
            <section className="overflow-hidden rounded-md border border-border bg-card">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border px-4 py-2">
                <h2 className="truncate font-mono text-sm font-semibold">{activeFile.path}</h2>
                {isOwner ? (
                  <div className="flex shrink-0 gap-1">
                    {!activeFile.storage_path ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setError(null);
                        setEditor({ isNew: false, path: activeFile.path, content: activeFile.content, message: "" });
                      }}
                    >
                      <Pencil />
                      Tahrirlash
                    </Button>
                    ) : null}
                    <Button
                      size="icon-sm"
                      variant="outline"
                      aria-label="Faylni o‘chirish"
                      disabled={removeFile.isPending}
                      onClick={() => removeFile.mutate(activeFile.path)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ) : null}
              </div>
              {activeFile.storage_path ? (
                <div className="space-y-3 p-6">
                  <p className="text-sm text-muted-foreground">Yuklangan fayl · {formatBytes(activeFile.size_bytes)}</p>
                  <p className="text-sm">Katta fayllar matn muharririga yuklanmaydi. Faylni qurilmangizga saqlashingiz mumkin.</p>
                  {activeFile.downloadUrl ? <Button asChild variant="outline"><a href={activeFile.downloadUrl}>Faylni yuklab olish</a></Button> : null}
                </div>
              ) : (
              <pre className="overflow-x-auto bg-background p-4 font-mono text-sm leading-6">
                <code>{activeFile.content || " "}</code>
              </pre>
              )}
            </section>
          ) : null}
        </div>

        <aside className="space-y-6">
          <section className="rounded-md border border-border bg-card">
            <h2 className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-semibold">
              <History className="size-4" />
              O‘zgarishlar tarixi
            </h2>
            {commits.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground">Hali o‘zgarish yo‘q.</p>
            ) : (
              <ul className="divide-y divide-border">
                {commits.map((c) => (
                  <li key={c.id} className="px-4 py-3">
                    <p className="text-sm break-words">{c.message}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {c.profiles?.username ?? "—"} · {formatDate(c.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {isOwner ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="w-full text-destructive hover:text-destructive">
                  <Trash2 />
                  Repozitoriyni o‘chirish
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{repo.name} o‘chirilsinmi?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Barcha fayllar va tarix butunlay o‘chadi. Buni qaytarib bo‘lmaydi.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Bekor qilish</AlertDialogCancel>
                  <AlertDialogAction onClick={() => removeRepo.mutate()}>Ha, o‘chirish</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
        </aside>
      </div>

      <Dialog open={editor !== null} onOpenChange={(open) => (open ? undefined : setEditor(null))}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editor?.isNew ? "Yangi fayl" : "Faylni tahrirlash"}</DialogTitle>
          </DialogHeader>
          {editor ? (
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="file-path">Fayl nomi</Label>
                <Input
                  id="file-path"
                  value={editor.path}
                  disabled={!editor.isNew}
                  onChange={(e) => setEditor({ ...editor, path: e.target.value })}
                  placeholder="src/main.ts"
                  className="font-mono"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="file-content">Matn</Label>
                <Textarea
                  id="file-content"
                  value={editor.content}
                  onChange={(e) => setEditor({ ...editor, content: e.target.value })}
                  rows={14}
                  spellCheck={false}
                  className="font-mono text-sm"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="file-message">O‘zgarish izohi (ixtiyoriy)</Label>
                <Input
                  id="file-message"
                  value={editor.message}
                  maxLength={200}
                  onChange={(e) => setEditor({ ...editor, message: e.target.value })}
                  placeholder="Nima o‘zgardi?"
                />
              </div>
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setEditor(null)}>
                  Bekor qilish
                </Button>
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending ? "Saqlanmoqda…" : "Saqlash"}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </main>
  );
}
