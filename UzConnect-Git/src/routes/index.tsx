import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BookMarked, History, ShieldCheck, Upload } from "lucide-react";

import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

const TITLE = "UzConnect Git — kodingiz uchun uy";
const DESCRIPTION =
  "Repozitoriy yarating, 600 MB gacha fayllarni yuklang, o‘zgarishlar tarixini kuzating va hisobingizni ikki bosqichli himoya bilan mustahkamlang.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const FEATURES = [
  {
    icon: Upload,
    title: "600 MB gacha fayl yuklash",
    text: "Katta arxiv va fayllarni repozitoriyga yuklang. Fayllar GitHub limitiga bog‘liq bo‘lmagan Lovable Cloud’da saqlanadi.",
  },
  {
    icon: ShieldCheck,
    title: "2 bosqichli himoya — bir daqiqada",
    text: "Sozlamalarda bitta tugma: QR kodni skanerlang, 6 xonali kodni kiriting — tayyor.",
  },
  {
    icon: History,
    title: "O‘zgarishlar tarixi",
    text: "Har bir saqlash izoh bilan yoziladi: kim, qachon va nimani o‘zgartirgani ko‘rinib turadi.",
  },
];

function Index() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSignedIn(data.session !== null));
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <Link to="/" aria-label="UzConnect Git">
            <Logo />
          </Link>
          {signedIn ? (
            <Button asChild size="sm">
              <Link to="/dashboard">Repozitoriylarim</Link>
            </Button>
          ) : (
            <Button asChild variant="outline" size="sm">
              <Link to="/auth">Kirish</Link>
            </Button>
          )}
        </div>
      </header>

      <main>
        <section className="bg-hero">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 py-20 lg:grid-cols-2 lg:items-center lg:py-28">
            <div>
              <p className="text-sm font-medium text-link">O‘zbek dasturchilar uchun</p>
              <h1 className="mt-3 text-4xl font-bold tracking-tight text-balance sm:text-6xl">
                Kodingiz uchun ishonchli uy
              </h1>
              <p className="mt-5 max-w-xl text-lg text-muted-foreground">{DESCRIPTION}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button asChild size="lg">
                  <Link to={signedIn ? "/dashboard" : "/auth"}>
                    {signedIn ? "Repozitoriylarimga o‘tish" : "Bepul boshlash"}
                  </Link>
                </Button>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-border bg-card shadow-glow">
              <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm text-muted-foreground">
                <BookMarked className="size-4" />
                <span className="font-semibold text-link">ali/uzconnect-app</span>
                <span className="rounded-full border border-border px-2 py-0.5 text-xs">Ochiq</span>
              </div>
              <pre className="overflow-x-auto p-4 font-mono text-sm leading-6 text-muted-foreground">
                <code>
                  {"1  "}
                  <span className="text-link">export function</span>{" "}
                  <span className="text-foreground">salom</span>
                  {"() {\n2    "}
                  <span className="text-link">return</span>{" "}
                  <span className="text-success">"Assalomu alaykum, dunyo!"</span>
                  {";\n3  }"}
                </code>
              </pre>
              <div className="flex items-center gap-2 border-t border-border px-4 py-3 text-sm">
                <ShieldCheck className="size-4 text-success" />
                <span>Ikki bosqichli himoya yoqilgan</span>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16">
          <div className="grid gap-4 md:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-lg border border-border bg-card p-6">
                <f.icon className="size-6 text-link" />
                <h2 className="mt-4 font-semibold">{f.title}</h2>
                <p className="mt-2 text-sm text-muted-foreground">{f.text}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-8 text-center text-sm text-muted-foreground">
        © UzConnect Git
      </footer>
    </div>
  );
}
