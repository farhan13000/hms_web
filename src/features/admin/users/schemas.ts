import { z } from 'zod';

// Same rules as hms-api (src/modules/users/schemas.ts). Messages are i18n keys.
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,32}$/, 'users.errors.usernameFormat');
export const nameSchema = z
  .string()
  .trim()
  .min(2, 'users.errors.nameRequired')
  .max(100, 'users.errors.nameRequired');
/** Empty = no mobile. */
export const mobileSchema = z
  .string()
  .trim()
  .refine((v) => v === '' || /^[6-9]\d{9}$/.test(v), 'users.errors.mobileFormat');
export const rolesSchema = z.array(z.string()).min(1, 'users.errors.rolesRequired');

export const createUserSchema = z.object({
  username: usernameSchema,
  name: nameSchema,
  mobile: mobileSchema,
  roles: rolesSchema,
});
export const editUserSchema = z.object({ name: nameSchema, mobile: mobileSchema });
