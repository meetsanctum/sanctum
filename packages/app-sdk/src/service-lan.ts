// These grants belong to one managed service. They never add an interface
// or an address to the app's own network.
export type ServiceLanScope = "udp" | "ipv6" | "multicast";

export function serviceLanPermission(service: string, scope: ServiceLanScope) {
  return `lan:${scope}:${service}`;
}

export function serviceLanGrant(id: string) {
  const match = /^lan:(udp|ipv6|multicast):([a-z][a-z0-9-]{0,62})$/.exec(id);
  if (!match) return null;
  return { service: match[2]!, scope: match[1] as ServiceLanScope };
}

// Service access is all or nothing. Each scope has a separate permission
// so an update that adds one waits for the household to grant it.
export function assertServiceLanPermissions(
  permissions: readonly { id: string; needed?: boolean }[],
) {
  const required = new Set(
    permissions.filter((p) => p.needed).map((p) => p.id),
  );
  for (const permission of permissions) {
    const grant = serviceLanGrant(permission.id);
    if (!grant) continue;
    const { service } = grant;
    if (
      !permission.needed ||
      !required.has(`services:${service}`) ||
      !required.has(serviceLanPermission(service, "udp"))
    ) {
      throw new Error(
        `${permission.id} requires services:${service} and lan:udp:${service} as needed permissions alongside it`,
      );
    }
  }
}
