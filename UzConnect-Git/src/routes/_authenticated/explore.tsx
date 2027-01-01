import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Search } from "lucide-react";

import { RepoList } from "@/components/RepoList";
import { RouteError, RouteNotFound } from "@/components/RouteStates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { exploreQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/explore")({
  validateSearch: (s: Record<string, unknown>): { q?: string } => {
    const q = s["q"];
    return typeof q === "string" && q.length > 0 ? { q } : {};
  },
  loaderDeps: ({ search }) => ({ q: search.q ?? "" }),
  head: () => ({
    meta: [
      { title: "Kashf qilish — UzConnect Git" },
      { name: "description", content: "UzConnect Git’dagi ochiq repozitoriylarni ko‘ring va qidiring." },
      { property: "og:title", content: "Kashf qilish — UzConnect Git" },
      { property: "og:description", content: "UzConnect Git’dagi ochiq repozitoriylarni ko‘ring va qidiring." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(exploreQuery(deps.q)),
  component: Explore,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function Explore() {
  const { q } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: repos } = useSuspenseQuery(exploreQuery(q ?? ""));
  const [term, setTerm] = useState(q ?? "");

  function submit(e: FormEvent) {
    e.preventDefault();
    const value = term.trim();
    void navigate({ to: ".", search: value ? { q: value } : {} });
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-xl font-semibold">Ochiq repozitoriylar</h1>
      <form onSubmit={submit} className="mt-4 mb-6 flex gap-2">
        <Input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Repozitoriy nomi bo‘yicha qidirish"
          aria-label="Qidirish"
        />
        <Button type="submit" variant="outline">
          <Search />
          Qidirish
        </Button>
      </form>
      {repos.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-16 text-center text-sm text-muted-foreground">
          Hech narsa topilmadi.
        </p>
      ) : (
        <RepoList repos={repos} showOwner />
      )}
    </main>
  );
}
