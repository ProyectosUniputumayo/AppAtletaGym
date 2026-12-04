export const ROLES = {
  SUPER_ADMIN: 'SuperAdmin',
  ADMIN: 'Admin',
  USER: 'User',
} as const;

export type AppRole = (typeof ROLES)[keyof typeof ROLES];

export const STAFF_ROLES: AppRole[] = [ROLES.SUPER_ADMIN, ROLES.ADMIN];