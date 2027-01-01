import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";

import { RouteError, RouteNotFound } from "@/components/RouteStates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { factorsQuery, profileQuery } from "@/lib/queries";
import { isValidUsername } from "@/lib/validation";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Sozlamalar va himoya — UzConnect Git" },
      { name: "description", content: "Foydalanuvchi nomi va ikki bosqichli himoya sozlamalari." },
      { property: "og:title", content: "Sozlamalar va himoya — UzConnect Git" },
      { property: "og:description", content: "Foydalanuvchi nomi va ikki bosqichli himoya sozlamalari." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(factorsQuery()),
  component: SettingsPage,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

interface Enrollment {
  factorId: string;
  qr: string;
  secret: string;
}

function TwoStepCard() {
  const queryClient = useQueryClient();
  const { data: factors } = useSuspenseQuery(factorsQuery());
  const active = factors.find((f) => f.status === "verified");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["mfa-factors"] });

  const start = useMutation({
    mutationFn: async () => {
      // Clear setups that were started but never finished, so a new one can begin.
      for (const f of factors.filter((x) => x.status !== "verified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `UzConnect Git ${Date.now()}`,
      });
      if (enrollError) throw new Error(enrollError.message);
      return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
    },
    onSuccess: (data) => {
      setError(null);
      setCode("");
      setEnrollment(data);
    },
    onError: () => setError("Himoyani yoqishni boshlab bo‘lmadi. Qayta urinib ko‘ring."),
  });

  const confirm = useMutation({
    mutationFn: async () => {
      if (!enrollment) return;
      const result = await supabase.auth.mfa.challengeAndVerify({ factorId: enrollment.factorId, code });
      if (result.error) throw new Error(result.error.message);
    },
    onSuccess: async () => {
      setEnrollment(null);
      await refresh();
      toast.success("Ikki bosqichli himoya yoqildi.");
    },
    onError: () => setError("Kod noto‘g‘ri yoki eskirgan. Ilovadagi yangi kodni kiriting."),
  });

  const disable = useMutation({
    mutationFn: async () => {
      if (!active) return;
      const result = await supabase.auth.mfa.unenroll({ factorId: active.id });
      if (result.error) throw new Error(result.error.message);
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Ikki bosqichli himoya o‘chirildi.");
    },
    onError: () => toast.error("O‘chirib bo‘lmadi. Qayta kirib, yana urinib ko‘ring."),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    confirm.mutate();
  }

  return (
    <section className="rounded-md border border-border bg-card p-6">
      <div className="flex flex-wrap items-center gap-3">
        <ShieldCheck className={active ? "size-5 text-success" : "size-5 text-muted-foreground"} />
        <h2 className="font-semibold">Ikki bosqichli himoya (2FA)</h2>
        <Badge variant="outline" className={active ? "border-success text-success" : "text-muted-foreground"}>
          {active ? "Yoqilgan" : "O‘chirilgan"}
        </Badge>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        Kirishda paroldan tashqari telefoningizdagi ilovadan 6 xonali kod so‘raladi. Parolingizni bilib
        olishsa ham, hisobingizga kira olishmaydi.
      </p>

      {active ? (
        <Button variant="outline" className="mt-4" disabled={disable.isPending} onClick={() => disable.mutate()}>
          <ShieldOff />
          Himoyani o‘chirish
        </Button>
      ) : null}

      {!active && !enrollment ? (
        <Button className="mt-4" disabled={start.isPending} onClick={() => start.mutate()}>
          <ShieldCheck />
          {start.isPending ? "Tayyorlanmoqda…" : "Bir bosishda yoqish"}
        </Button>
      ) : null}

      {!active && enrollment ? (
        <form onSubmit={submit} className="mt-6 grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
          <img
            src={enrollment.qr}
            alt="Ikki bosqichli himoya uchun QR kod"
            width={180}
            height={180}
            className="size-44 rounded-md bg-foreground p-2"
          />
          <ol className="min-w-0 space-y-4 text-sm">
            <li>
              <span className="font-medium">1.</span> Telefoningizda Google Authenticator yoki shunga o‘xshash
              ilovani oching.
            </li>
            <li>
              <span className="font-medium">2.</span> QR kodni skanerlang yoki bu kalitni qo‘lda kiriting:
              <code className="mt-1 block break-all rounded-md bg-secondary px-2 py-1 font-mono text-xs">
                {enrollment.secret}
              </code>
            </li>
            <li className="space-y-2">
              <Label htmlFor="enroll-code">
                <span className="font-medium">3.</span> Ilova ko‘rsatgan 6 xonali kodni kiriting
              </Label>
              <Input
                id="enroll-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                className="max-w-40 text-center font-mono tracking-[0.3em]"
              />
            </li>
            <li className="flex flex-wrap gap-2">
              <Button type="submit" disabled={confirm.isPending || code.length !== 6}>
                Tasdiqlash va yoqish
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEnrollment(null)}>
                Bekor qilish
              </Button>
            </li>
          </ol>
        </form>
      ) : null}

      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
    </section>
  );
}

function ProfileCard() {
  const { userId } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const { data: profile } = useSuspenseQuery(profileQuery(userId));
  const [username, setUsername] = useState(profile.username);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async (value: string) => {
      const { error: updateError } = await supabase.from("profiles").update({ username: value }).eq("id", userId);
      if (updateError) {
        throw new Error(
          updateError.code === "23505" ? "Bu foydalanuvchi nomi band." : "Saqlab bo‘lmadi. Qayta urinib ko‘ring.",
        );
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      toast.success("Foydalanuvchi nomi saqlandi.");
    },
    onError: (e) => setError(e.message),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const value = username.trim().toLowerCase();
    if (!isValidUsername(value)) {
      setError("Faqat kichik lotin harflari, raqam va chiziqcha ishlating.");
      return;
    }
    save.mutate(value);
  }

  return (
    <section className="rounded-md border border-border bg-card p-6">
      <h2 className="font-semibold">Profil</h2>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <Label htmlFor="settings-username">Foydalanuvchi nomi</Label>
        <div className="flex gap-2">
          <Input id="settings-username" value={username} onChange={(e) => setUsername(e.target.value)} className="max-w-xs" />
          <Button type="submit" variant="outline" disabled={save.isPending}>
            Saqlash
          </Button>
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
      </form>
    </section>
  );
}

function SettingsPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <h1 className="text-xl font-semibold">Sozlamalar va himoya</h1>
      <TwoStepCard />
      <ProfileCard />
    </main>
  );
}
