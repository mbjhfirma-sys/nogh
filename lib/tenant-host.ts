const PRODUCTION_DOMAIN = "simpledesk.dk";
const LOCAL_DOMAIN = "localhost";
const NO_TENANT_HOSTS = new Set([
  PRODUCTION_DOMAIN,
  `www.${PRODUCTION_DOMAIN}`,
  LOCAL_DOMAIN,
]);

/**
 * Resolve a tenant slug from a Host header value.
 *
 * Returns null for the bare/no-tenant hosts (production apex, www, bare
 * localhost), for a missing host, and for any host that is not a recognised
 * tenant suffix. Does NOT check the slug against the database — callers do that.
 */
export function resolveSlugFromHost(host: string | null): string | null {
  if (!host) return null;

  // Strip a trailing ":<port>" before matching suffixes.
  const hostname = host.replace(/:\d+$/, "").toLowerCase();

  if (NO_TENANT_HOSTS.has(hostname)) return null;

  for (const suffix of [`.${PRODUCTION_DOMAIN}`, `.${LOCAL_DOMAIN}`]) {
    if (hostname.endsWith(suffix)) {
      const slug = hostname.slice(0, -suffix.length);
      return slug.length > 0 ? slug : null;
    }
  }

  return null;
}
