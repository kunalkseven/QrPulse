-- =============================================================================
-- Move SECURITY DEFINER RLS helper functions out of the exposed `public` schema
-- into an unexposed `private` schema (re-binds all policies by OID atomically).
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

ALTER FUNCTION public.is_platform_admin() SET SCHEMA private;
ALTER FUNCTION public.is_business_member(uuid, text[]) SET SCHEMA private;

CREATE OR REPLACE FUNCTION private.is_platform_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, private
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (select auth.uid()) AND p.is_platform_admin = true
  );
$$;

CREATE OR REPLACE FUNCTION private.is_business_member(
  target_business_id uuid,
  allowed_roles text[] DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, private
AS $$
  SELECT private.is_platform_admin()
  OR EXISTS (
    SELECT 1 FROM public.business_memberships m
    WHERE m.business_id = target_business_id
      AND m.user_id = (select auth.uid())
      AND m.status = 'active'
      AND (allowed_roles IS NULL OR m.role = ANY(allowed_roles))
  );
$$;

REVOKE EXECUTE ON FUNCTION private.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_platform_admin() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_business_member(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_business_member(uuid, text[]) TO authenticated, service_role;
