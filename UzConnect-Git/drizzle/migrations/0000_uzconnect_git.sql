CREATE TABLE public.profiles (
 id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 username text NOT NULL CHECK (username ~ '^[a-z0-9][a-z0-9-]{0,38}$'),
 display_name text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX profiles_username_key ON public.profiles(username);
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read profiles" ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE TO authenticated USING (id = (select auth.uid())) WITH CHECK (id = (select auth.uid()));
CREATE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE base text; candidate text;
BEGIN
 base := lower(coalesce(nullif(new.raw_user_meta_data->>'username',''),split_part(coalesce(new.email,'user'),'@',1)));
 base := trim(both '-' from regexp_replace(base,'[^a-z0-9-]','-','g'));
 IF length(base)<1 THEN base := 'user'; END IF;
 base := left(base,30); candidate := base;
 IF EXISTS(SELECT 1 FROM public.profiles WHERE username=candidate) THEN candidate := base || '-' || substr(replace(new.id::text,'-',''),1,6); END IF;
 INSERT INTO public.profiles(id,username,display_name) VALUES(new.id,candidate,coalesce(new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'name',''));
 RETURN new;
END $$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM public,anon,authenticated;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
CREATE FUNCTION public.mfa_ok() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT coalesce((auth.jwt()->>'aal')='aal2',false) OR NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=auth.uid() AND f.status='verified');
$$;
REVOKE EXECUTE ON FUNCTION public.mfa_ok() FROM public,anon;
GRANT EXECUTE ON FUNCTION public.mfa_ok() TO authenticated,service_role;
CREATE TABLE public.repositories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(name ~ '^[A-Za-z0-9._-]{1,60}$'), description text NOT NULL DEFAULT '' CHECK(length(description)<=300),
 is_private boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX repositories_owner_name_key ON public.repositories(owner_id,lower(name));
CREATE INDEX repositories_updated_idx ON public.repositories(updated_at DESC,id);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.repositories TO authenticated;
GRANT ALL ON public.repositories TO service_role;
ALTER TABLE public.repositories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read public or own repositories" ON public.repositories FOR SELECT TO authenticated USING(is_private=false OR owner_id=(select auth.uid()));
CREATE POLICY "Create own repositories" ON public.repositories FOR INSERT TO authenticated WITH CHECK(owner_id=(select auth.uid()));
CREATE POLICY "Update own repositories" ON public.repositories FOR UPDATE TO authenticated USING(owner_id=(select auth.uid())) WITH CHECK(owner_id=(select auth.uid()));
CREATE POLICY "Delete own repositories" ON public.repositories FOR DELETE TO authenticated USING(owner_id=(select auth.uid()));
CREATE POLICY "Second step required when enabled" ON public.repositories AS RESTRICTIVE FOR ALL TO authenticated USING((select public.mfa_ok())) WITH CHECK((select public.mfa_ok()));
CREATE TABLE public.repo_files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), repo_id uuid NOT NULL REFERENCES public.repositories(id) ON DELETE CASCADE,
 path text NOT NULL CHECK(length(path) BETWEEN 1 AND 200), content text NOT NULL DEFAULT '' CHECK(length(content)<=500000),
 updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(repo_id,path)
);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.repo_files TO authenticated;
GRANT ALL ON public.repo_files TO service_role;
ALTER TABLE public.repo_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read files of visible repositories" ON public.repo_files FOR SELECT TO authenticated USING(repo_id IN (SELECT id FROM public.repositories));
CREATE POLICY "Owner adds files" ON public.repo_files FOR INSERT TO authenticated WITH CHECK(repo_id IN (SELECT id FROM public.repositories WHERE owner_id=(select auth.uid())));
CREATE POLICY "Owner edits files" ON public.repo_files FOR UPDATE TO authenticated USING(repo_id IN (SELECT id FROM public.repositories WHERE owner_id=(select auth.uid()))) WITH CHECK(repo_id IN (SELECT id FROM public.repositories WHERE owner_id=(select auth.uid())));
CREATE POLICY "Owner deletes files" ON public.repo_files FOR DELETE TO authenticated USING(repo_id IN (SELECT id FROM public.repositories WHERE owner_id=(select auth.uid())));
CREATE POLICY "Second step required when enabled" ON public.repo_files AS RESTRICTIVE FOR ALL TO authenticated USING((select public.mfa_ok())) WITH CHECK((select public.mfa_ok()));
CREATE TABLE public.commits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), repo_id uuid NOT NULL REFERENCES public.repositories(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, message text NOT NULL CHECK(length(message) BETWEEN 1 AND 200), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commits_repo_created_idx ON public.commits(repo_id,created_at DESC);
CREATE INDEX commits_author_idx ON public.commits(author_id);
GRANT SELECT,INSERT ON public.commits TO authenticated;
GRANT ALL ON public.commits TO service_role;
ALTER TABLE public.commits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read history of visible repositories" ON public.commits FOR SELECT TO authenticated USING(repo_id IN (SELECT id FROM public.repositories));
CREATE POLICY "Owner records history" ON public.commits FOR INSERT TO authenticated WITH CHECK(author_id=(select auth.uid()) AND repo_id IN (SELECT id FROM public.repositories WHERE owner_id=(select auth.uid())));
CREATE POLICY "Second step required when enabled" ON public.commits AS RESTRICTIVE FOR ALL TO authenticated USING((select public.mfa_ok())) WITH CHECK((select public.mfa_ok()));