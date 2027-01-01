import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

export const profileQuery = (userId: string) =>
  queryOptions({
    queryKey: ["profile", userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, username, display_name")
        .eq("id", userId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Error("Profil topilmadi");
      return data;
    },
  });

const REPO_LIST_COLUMNS =
  "id, name, description, is_private, updated_at, profiles(username)" as const;

export const myReposQuery = (userId: string) =>
  queryOptions({
    queryKey: ["repos", "mine", userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("repositories")
        .select(REPO_LIST_COLUMNS)
        .eq("owner_id", userId)
        .order("updated_at", { ascending: false })
        .order("id");
      if (error) throw new Error(error.message);
      return data;
    },
  });

export const exploreQuery = (q: string) =>
  queryOptions({
    queryKey: ["repos", "explore", q],
    queryFn: async () => {
      let query = supabase.from("repositories").select(REPO_LIST_COLUMNS).eq("is_private", false);
      const term = q.trim().replace(/[%_\\]/g, "");
      if (term) query = query.ilike("name", `%${term}%`);
      const { data, error } = await query
        .order("updated_at", { ascending: false })
        .order("id")
        .limit(50);
      if (error) throw new Error(error.message);
      return data;
    },
  });

export const repoQuery = (owner: string, name: string) =>
  queryOptions({
    queryKey: ["repo", owner, name],
    queryFn: async () => {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("id, username")
        .eq("username", owner.toLowerCase())
        .maybeSingle();
      if (profileError) throw new Error(profileError.message);
      if (!profile) return null;

      const { data: repo, error: repoError } = await supabase
        .from("repositories")
        .select("id, name, description, is_private, owner_id, updated_at")
        .eq("owner_id", profile.id)
        .eq("name", name)
        .maybeSingle();
      if (repoError) throw new Error(repoError.message);
      if (!repo) return null;

      const [files, commits] = await Promise.all([
        supabase
          .from("repo_files")
          .select("id, path, updated_at, storage_path, size_bytes")
          .eq("repo_id", repo.id)
          .order("path")
          .limit(1000),
        supabase
          .from("commits")
          .select("id, message, created_at, profiles(username)")
          .eq("repo_id", repo.id)
          .order("created_at", { ascending: false })
          .limit(30),
      ]);
      if (files.error) throw new Error(files.error.message);
      if (commits.error) throw new Error(commits.error.message);

      return { repo, ownerName: profile.username, files: files.data, commits: commits.data };
    },
  });

export const fileQuery = (repoId: string, path: string | null) =>
  queryOptions({
    queryKey: ["file", repoId, path],
    queryFn: async () => {
      if (!path) return null;
      const { data, error } = await supabase
        .from("repo_files")
        .select("id, path, content, storage_path, size_bytes, mime_type")
        .eq("repo_id", repoId)
        .eq("path", path)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      let downloadUrl: string | null = null;
      if (data.storage_path) {
        const signed = await supabase.storage.from("repo-uploads").createSignedUrl(data.storage_path, 300, { download: data.path.split("/").at(-1) ?? "file" });
        if (signed.error) throw new Error("Fayl havolasini ochib bo‘lmadi. Qayta urinib ko‘ring.");
        downloadUrl = signed.data.signedUrl;
      }
      return { ...data, downloadUrl };
    },
  });

/** The file shown when none is picked: the README if the repository has one. */
export function defaultFilePath(files: { path: string }[]): string | null {
  return files.find((f) => f.path.toLowerCase() === "readme.md")?.path ?? files[0]?.path ?? null;
}

export const factorsQuery = () =>
  queryOptions({
    queryKey: ["mfa-factors"],
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw new Error(error.message);
      return data.all.map((f) => ({ id: f.id, status: f.status, type: f.factor_type }));
    },
  });
