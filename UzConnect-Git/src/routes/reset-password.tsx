import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Yangi parol — UzConnect Git" },
      { name: "description", content: "UzConnect Git hisobingiz uchun yangi parol o‘rnating." },
      { property: "og:title", content: "Yangi parol — UzConnect Git" },
      { property: "og:description", content: "UzConnect Git hisobingiz uchun yangi parol o‘rnating." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      setError("Parol kamida 8 ta belgidan iborat bo‘lsin.");
      return;
    }
    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (updateError) {
      setError("Parolni o‘zgartirib bo‘lmadi. Havola eskirgan bo‘lishi mumkin — qaytadan so‘rang.");
      return;
    }
    toast.success("Parol yangilandi.");
    await navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col items-center bg-background bg-hero px-4 py-12">
      <Logo className="text-lg" />
      <form onSubmit={submit} className="mt-8 w-full max-w-sm space-y-4 rounded-lg border border-border bg-card p-6">
        <h1 className="text-lg font-semibold">Yangi parol o‘rnatish</h1>
        <div className="space-y-2">
          <Label htmlFor="new-password">Yangi parol</Label>
          <Input
            id="new-password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" className="w-full" disabled={busy}>
          Saqlash
        </Button>
      </form>
    </div>
  );
}
