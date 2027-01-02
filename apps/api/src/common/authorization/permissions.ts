export type OrganizationRole = "OWNER" | "ADMIN" | "MEMBER";

const allRoles = ["OWNER", "ADMIN", "MEMBER"] as const;
const managers = ["OWNER", "ADMIN"] as const;
const owner = ["OWNER"] as const;

// The single list of what each organization role may do. Some actions are
// further limited by the target: admins only manage regular members.
const permissionRoles = {
  "organization.read": allRoles,
  "organization.update": managers,
  "organization.transfer_ownership": owner,
  "members.read": allRoles,
  "members.update_role": owner,
  "members.remove": managers,
  "invitations.read": managers,
  "invitations.manage": managers,
  // Using what the organization has bought, including recording usage,
  // without seeing what it pays.
  "product.use": allRoles,
  "billing.read": managers,
  "billing.manage": owner,
  "audit_logs.read": managers,
} as const satisfies Record<string, readonly OrganizationRole[]>;

export type Permission = keyof typeof permissionRoles;

export const hasPermission = (
  role: OrganizationRole,
  permission: Permission,
): boolean =>
  (permissionRoles[permission] as readonly OrganizationRole[]).includes(role);

export const permissionsForRole = (role: OrganizationRole): Permission[] =>
  (Object.keys(permissionRoles) as Permission[]).filter((permission) =>
    hasPermission(role, permission),
  );

export const rolePermissions = () =>
  allRoles.map((role) => ({ role, permissions: permissionsForRole(role) }));
