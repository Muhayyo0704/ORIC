import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Plus, ShieldCheck } from "lucide-react";

import { RepoList } from "@/components/RepoList";
import { RouteError, RouteNotFound } from "@/components/RouteStates";
import { Button } from "@/components/ui/button";
import { factorsQuery, myReposQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Repozitoriylarim — UzConnect Git" },
      { name: "description", content: "Sizning UzConnect Git repozitoriylaringiz." },
      { property: "og:title", content: "Repozitoriylarim — UzConnect Git" },
      { property: "og:description", content: "Sizning UzConnect Git repozitoriylaringiz." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(myReposQuery(context.userId)),
      context.queryClient.ensureQueryData(factorsQuery()),
    ]);
  },
  component: Dashboard,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function Dashboard() {
  const { userId } = Route.useRouteContext();
  const { data: repos } = useSuspenseQuery(myReposQuery(userId));
  const { data: factors } = useSuspenseQuery(factorsQuery());
  const protectedAccount = factors.some((f) => f.status === "verified");

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      {protectedAccount ? null : (
        <div className="mb-6 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border border-border bg-card p-4">
          <div className="flex min-w-0 items-start gap-3">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-warning" />
            <div className="min-w-0">
              <p className="text-sm font-medium">Hisobingizni ikki bosqichli himoya bilan mustahkamlang</p>
              <p className="text-sm text-muted-foreground">Bir daqiqa vaqt oladi.</p>
            </div>
          </div>
          <Button asChild size="sm" className="shrink-0">
            <Link to="/settings">Yoqish</Link>
          </Button>
        </div>
      )}

      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Repozitoriylarim</h1>
        <Button asChild size="sm">
          <Link to="/new">
            <Plus />
            Yangi repozitoriy
          </Link>
        </Button>
      </div>

      {repos.length === 0 ? (
        <div className="rounded-md border border-dashed border-border px-4 py-16 text-center">
          <p className="font-medium">Hali repozitoriy yo‘q</p>
          <p className="mt-1 text-sm text-muted-foreground">Birinchi loyihangizni yarating.</p>
          <Button asChild className="mt-4">
            <Link to="/new">Repozitoriy yaratish</Link>
          </Button>
        </div>
      ) : (
        <RepoList repos={repos} showOwner={false} />
      )}
    </main>
  );
}
