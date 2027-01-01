import { useState, type FormEvent } from "react";
import { ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { verifySecondStep } from "@/lib/mfa";

export function SecondStepForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await verifySecondStep(code);
      onDone();
    } catch {
      setError("Kod noto‘g‘ri yoki eskirgan. Ilovadagi yangi kodni kiriting.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-center gap-2 text-success">
        <ShieldCheck className="size-5" />
        <h2 className="text-base font-semibold text-foreground">Ikki bosqichli himoya</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Autentifikator ilovangizdagi 6 xonali kodni kiriting.
      </p>
      <div className="space-y-2">
        <Label htmlFor="second-step-code">Tasdiqlash kodi</Label>
        <Input
          id="second-step-code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          placeholder="000000"
          className="text-center font-mono text-lg tracking-[0.4em]"
        />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>
        {busy ? "Tekshirilmoqda…" : "Tasdiqlash"}
      </Button>
      <Button type="button" variant="ghost" className="w-full" onClick={onCancel}>
        Boshqa hisob bilan kirish
      </Button>
    </form>
  );
}
