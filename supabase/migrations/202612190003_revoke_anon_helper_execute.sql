-- Revoke public/anon execution on SECURITY DEFINER RLS helper functions
-- so they cannot be invoked via /rest/v1/rpc/* without authentication.
REVOKE EXECUTE ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_business_member(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_business_member(uuid, text[]) TO authenticated, service_role;
