import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { BookMarked, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { profileQuery } from "@/lib/queries";
import { isValidRepoName } from "@/lib/validation";

export const Route = createFileRoute("/_authenticated/new")({
  head: () => ({
    meta: [
      { title: "Yangi repozitoriy — UzConnect Git" },
      { name: "description", content: "UzConnect Git’da yangi repozitoriy yarating." },
      { property: "og:title", content: "Yangi repozitoriy — UzConnect Git" },
      { property: "og:description", content: "UzConnect Git’da yangi repozitoriy yarating." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NewRepo,
});

function NewRepo() {
  const { userId } = Route.useRouteContext();
  const { data: profile } = useSuspenseQuery(profileQuery(userId));
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState("public");
  const [withReadme, setWithReadme] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: async () => {
      const repoName = name.trim();
      const { data: repo, error: insertError } = await supabase
        .from("repositories")
        .insert({
          owner_id: userId,
          name: repoName,
          description: description.trim(),
          is_private: visibility === "private",
        })
        .select("id, name")
        .single();
      if (insertError) {
        throw new Error(
          insertError.code === "23505"
            ? "Sizda shu nomli repozitoriy allaqachon bor."
            : "Repozitoriyni yaratib bo‘lmadi. Qayta urinib ko‘ring.",
        );
      }
      if (withReadme) {
        const content = `# ${repoName}\n\n${description.trim()}\n`;
        const file = await supabase.from("repo_files").insert({ repo_id: repo.id, path: "README.md", content });
        if (!file.error) {
          await supabase.from("commits").insert({ repo_id: repo.id, author_id: userId, message: "Birinchi saqlash" });
        }
      }
      return repo;
    },
    onSuccess: async (repo) => {
      await queryClient.invalidateQueries({ queryKey: ["repos"] });
      await navigate({ to: "/r/$owner/$repo", params: { owner: profile.username, repo: repo.name } });
    },
    onError: (e) => setError(e.message),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isValidRepoName(name.trim())) {
      setError("Nomda faqat lotin harflari, raqamlar, nuqta, chiziqcha va pastki chiziq bo‘lishi mumkin.");
      return;
    }
    create.mutate();
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-xl font-semibold">Yangi repozitoriy</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Repozitoriy loyihangizning barcha fayllari va ularning o‘zgarishlar tarixini saqlaydi.
      </p>

      <form onSubmit={submit} className="mt-6 space-y-6">
        <div className="space-y-2">
          <Label htmlFor="repo-name">Repozitoriy nomi</Label>
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-sm text-muted-foreground">{profile.username} /</span>
            <Input id="repo-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="mening-loyiham" />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="repo-description">Tavsif (ixtiyoriy)</Label>
          <Textarea
            id="repo-description"
            value={description}
            maxLength={300}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
          />
        </div>

        <RadioGroup value={visibility} onValueChange={setVisibility} className="space-y-1 rounded-md border border-border bg-card p-4">
          <div className="flex items-start gap-3">
            <RadioGroupItem value="public" id="vis-public" className="mt-1" />
            <Label htmlFor="vis-public" className="flex flex-col items-start gap-1 font-normal">
              <span className="flex items-center gap-2 font-medium">
                <BookMarked className="size-4" /> Ochiq
              </span>
              <span className="text-sm text-muted-foreground">Saytga kirgan har kim ko‘ra oladi. Faqat siz o‘zgartirasiz.</span>
            </Label>
          </div>
          <div className="flex items-start gap-3 pt-3">
            <RadioGroupItem value="private" id="vis-private" className="mt-1" />
            <Label htmlFor="vis-private" className="flex flex-col items-start gap-1 font-normal">
              <span className="flex items-center gap-2 font-medium">
                <Lock className="size-4" /> Yopiq
              </span>
              <span className="text-sm text-muted-foreground">Faqat siz ko‘rasiz va o‘zgartirasiz.</span>
            </Label>
          </div>
        </RadioGroup>

        <div className="flex items-center gap-3">
          <Checkbox id="with-readme" checked={withReadme} onCheckedChange={(v) => setWithReadme(v === true)} />
          <Label htmlFor="with-readme" className="font-normal">
            README fayli bilan boshlash
          </Label>
        </div>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? "Yaratilmoqda…" : "Repozitoriy yaratish"}
        </Button>
      </form>
    </main>
  );
}
