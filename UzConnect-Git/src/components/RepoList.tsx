import { Link } from "@tanstack/react-router";
import { BookMarked, Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";

export interface RepoListItem {
  id: string;
  name: string;
  description: string;
  is_private: boolean;
  updated_at: string;
  profiles: { username: string } | null;
}

export function RepoList({ repos, showOwner }: { repos: RepoListItem[]; showOwner: boolean }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-md border border-border bg-card">
      {repos.map((repo) => {
        const owner = repo.profiles?.username ?? "";
        return (
          <li key={repo.id} className="px-4 py-4">
            <div className="flex min-w-0 items-center gap-2">
              {repo.is_private ? (
                <Lock className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                <BookMarked className="size-4 shrink-0 text-muted-foreground" />
              )}
              <Link
                to="/r/$owner/$repo"
                params={{ owner, repo: repo.name }}
                className="min-w-0 truncate font-semibold text-link hover:underline"
              >
                {showOwner ? `${owner}/${repo.name}` : repo.name}
              </Link>
              <Badge variant="outline" className="shrink-0 font-normal text-muted-foreground">
                {repo.is_private ? "Yopiq" : "Ochiq"}
              </Badge>
            </div>
            {repo.description ? (
              <p className="mt-1 text-sm text-muted-foreground">{repo.description}</p>
            ) : null}
            <p className="mt-2 text-xs text-muted-foreground">
              Yangilangan: {formatDate(repo.updated_at)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
