import { createFileRoute, Link, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { LogOut, Plus, Settings } from "lucide-react";

import { Logo } from "@/components/Logo";
import { RouteError, RouteNotFound } from "@/components/RouteStates";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { needsSecondStep } from "@/lib/mfa";
import { profileQuery } from "@/lib/queries";

// Signed-in area. The session lives in the browser, so this subtree renders client-side only.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    // Accounts with two-step protection must pass it; /auth asks for the code.
    if (await needsSecondStep()) throw redirect({ to: "/auth" });
    return { userId: data.user.id, email: data.user.email ?? "" };
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(profileQuery(context.userId)),
  component: SignedInLayout,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function SignedInLayout() {
  const { userId, email } = Route.useRouteContext();
  const { data: profile } = useSuspenseQuery(profileQuery(userId));
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  const navLink = "rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground";

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:gap-4">
          <Link to="/dashboard" aria-label="UzConnect Git" className="shrink-0">
            <Logo withText={false} />
          </Link>
          <nav className="flex min-w-0 flex-1 items-center gap-1">
            <Link to="/dashboard" className={navLink} activeProps={{ className: "text-foreground font-medium" }}>
              Repozitoriylarim
            </Link>
            <Link to="/explore" className={navLink} activeProps={{ className: "text-foreground font-medium" }}>
              Kashf qilish
            </Link>
          </nav>
          <Button asChild size="sm" variant="outline" className="shrink-0">
            <Link to="/new">
              <Plus />
              <span className="hidden sm:inline">Yangi</span>
            </Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Hisob menyusi"
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground uppercase"
              >
                {profile.username.slice(0, 1)}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                <div className="truncate">{profile.username}</div>
                <div className="truncate text-xs font-normal text-muted-foreground">{email}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link to="/settings">
                  <Settings />
                  Sozlamalar va himoya
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void signOut()}>
                <LogOut />
                Chiqish
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
