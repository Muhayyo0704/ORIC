import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Logo } from "@/components/Logo";
import { SecondStepForm } from "@/components/SecondStepForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lovable } from "@/integrations/lovable/index";
import { supabase } from "@/integrations/supabase/client";
import { needsSecondStep } from "@/lib/mfa";
import { isValidUsername } from "@/lib/validation";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Kirish — UzConnect Git" },
      { name: "description", content: "UzConnect Git hisobingizga kiring yoki yangi hisob oching." },
      { property: "og:title", content: "Kirish — UzConnect Git" },
      { property: "og:description", content: "UzConnect Git hisobingizga kiring yoki yangi hisob oching." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

type Step = "checking" | "form" | "second-step" | "confirm-email" | "forgot";

function GoogleLogo() {
  return (
    <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="!size-[18px]">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

function AuthPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("checking");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // After any successful sign-in: ask for the second step when the account has it on.
  async function afterSignIn() {
    if (await needsSecondStep()) {
      setStep("second-step");
      return;
    }
    await navigate({ to: "/dashboard", replace: true });
  }

  useEffect(() => {
    void supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) {
        setStep("form");
        return;
      }
      await afterSignIn();
    });
    // Runs once on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "signup") {
        const name = username.trim().toLowerCase();
        if (!isValidUsername(name)) {
          setError("Foydalanuvchi nomi faqat kichik lotin harflari, raqam va chiziqchadan iborat bo‘lsin.");
          return;
        }
        if (password.length < 8) {
          setError("Parol kamida 8 ta belgidan iborat bo‘lsin.");
          return;
        }
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth`, data: { username: name } },
        });
        if (signUpError) {
          setError(signUpError.message);
          return;
        }
        if (data.session) await afterSignIn();
        else setStep("confirm-email");
        return;
      }
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) {
        setError(
          signInError.message.toLowerCase().includes("confirm")
            ? "Avval emailingizga yuborilgan havola orqali hisobni tasdiqlang."
            : "Email yoki parol noto‘g‘ri.",
        );
        return;
      }
      await afterSignIn();
    } finally {
      setBusy(false);
    }
  }

  async function oauth(provider: "google") {
    setError(null);
    const result = await lovable.auth.signInWithOAuth(provider, {
      redirect_uri: `${window.location.origin}/auth`,
    });
    if (result.error) {
      setError("Kirishda xatolik yuz berdi. Qayta urinib ko‘ring.");
      return;
    }
    if (result.redirected) return;
    await afterSignIn();
  }

  async function sendReset(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (resetError) {
      setError(resetError.message);
      return;
    }
    toast.success("Parolni tiklash havolasi emailingizga yuborildi.");
    setStep("form");
  }

  async function useAnotherAccount() {
    await supabase.auth.signOut();
    setStep("form");
  }

  return (
    <div className="flex min-h-screen flex-col items-center bg-background bg-hero px-4 py-12">
      <Link to="/" aria-label="UzConnect Git">
        <Logo className="text-lg" />
      </Link>

      <div className="mt-8 w-full max-w-sm rounded-lg border border-border bg-card p-6">
        {step === "checking" ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Yuklanmoqda…</p>
        ) : null}

        {step === "second-step" ? (
          <SecondStepForm
            onDone={() => void navigate({ to: "/dashboard", replace: true })}
            onCancel={() => void useAnotherAccount()}
          />
        ) : null}

        {step === "confirm-email" ? (
          <div className="space-y-3 text-center">
            <h1 className="text-lg font-semibold">Emailingizni tekshiring</h1>
            <p className="text-sm text-muted-foreground">
              {email} manziliga tasdiqlash havolasi yuborildi. Havolani bosing, so‘ng shu yerda kiring.
            </p>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                setMode("signin");
                setStep("form");
              }}
            >
              Kirish sahifasiga qaytish
            </Button>
          </div>
        ) : null}

        {step === "forgot" ? (
          <form onSubmit={sendReset} className="space-y-4">
            <h1 className="text-lg font-semibold">Parolni tiklash</h1>
            <div className="space-y-2">
              <Label htmlFor="reset-email">Email</Label>
              <Input id="reset-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className="w-full" disabled={busy}>
              Havola yuborish
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => setStep("form")}>
              Orqaga
            </Button>
          </form>
        ) : null}

        {step === "form" ? (
          <div className="space-y-4">
            <h1 className="text-lg font-semibold">
              {mode === "signin" ? "UzConnect Git’ga kirish" : "Yangi hisob ochish"}
            </h1>

            <div className="space-y-2">
              <Button
                type="button"
                variant="outline"
                className="h-10 w-full border-google-border bg-google text-google-foreground hover:bg-google/80 hover:text-google-foreground"
                onClick={() => void oauth("google")}
              >
                <GoogleLogo />
                Google orqali davom etish
              </Button>
            </div>

            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              yoki
              <span className="h-px flex-1 bg-border" />
            </div>

            <form onSubmit={submit} className="space-y-4">
              {mode === "signup" ? (
                <div className="space-y-2">
                  <Label htmlFor="username">Foydalanuvchi nomi</Label>
                  <Input
                    id="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="masalan: ali-dev"
                    autoComplete="username"
                  />
                </div>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Parol</Label>
                  {mode === "signin" ? (
                    <button
                      type="button"
                      className="text-xs text-link hover:underline"
                      onClick={() => {
                        setError(null);
                        setStep("forgot");
                      }}
                    >
                      Parolni unutdingizmi?
                    </button>
                  ) : null}
                </div>
                <Input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                />
              </div>
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
              <Button type="submit" className="w-full" disabled={busy}>
                {mode === "signin" ? "Kirish" : "Ro‘yxatdan o‘tish"}
              </Button>
            </form>

            <p className="text-center text-sm text-muted-foreground">
              {mode === "signin" ? "Hisobingiz yo‘qmi? " : "Hisobingiz bormi? "}
              <button
                type="button"
                className="text-link hover:underline"
                onClick={() => {
                  setError(null);
                  setMode(mode === "signin" ? "signup" : "signin");
                }}
              >
                {mode === "signin" ? "Ro‘yxatdan o‘ting" : "Kiring"}
              </button>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
