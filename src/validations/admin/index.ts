import { z } from 'zod';
import {
  ADMIN_PAGE_DEFAULT,
  ADMIN_PAGE_SIZE_DEFAULT,
  ADMIN_PAGE_SIZE_MAX,
} from '@/constants/admin';
import { PAGE_MAX } from '@/constants/pagination';
import { emailString, idList, optionalInt, passwordString, trimmedString } from '../shared';

export const adminUserUpdateSchema = z
  .object({
    firstName: trimmedString({ min: 1, max: 45 }).optional(),
    lastName: trimmedString({ min: 1, max: 45 }).optional(),
    email: emailString().optional(),
    emailVerified: z.boolean().optional(),
    password: z.preprocess(
      (value) => (value === '' ? undefined : value),
      passwordString({ min: 8, max: 72 }).optional(),
    ),
    role: z.enum(['user', 'admin', 'manager']).optional(),
    status: z.enum(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.firstName !== undefined ||
      data.lastName !== undefined ||
      data.email !== undefined ||
      data.emailVerified !== undefined ||
      data.role !== undefined ||
      data.status !== undefined ||
      data.password !== undefined,
    'At least one field is required',
  );

export const failedLogDeleteSchema = z
  .object({
    ids: idList({ min: 1, max: 200 }),
  })
  .strict();

export const adminPaginationQuerySchema = z
  .object({
    page: optionalInt({ min: 1, max: PAGE_MAX }).transform((value) => value ?? ADMIN_PAGE_DEFAULT),
    pageSize: optionalInt({ min: 1, max: ADMIN_PAGE_SIZE_MAX }).transform(
      (value) => value ?? ADMIN_PAGE_SIZE_DEFAULT,
    ),
  })
  .strict();

/** Query contract for the administrative users list; mirrors the BE schema exactly. */
const adminUsersPageNumber = z
  .union([z.string().regex(/^\d+$/, 'must be a positive integer.').transform(Number), z.number()])
  .pipe(z.number().int().min(1).max(PAGE_MAX));

const adminUsersPageSize = z
  .union([z.string().regex(/^\d+$/, 'must be a positive integer.').transform(Number), z.number()])
  .pipe(z.number().int().min(1).max(ADMIN_PAGE_SIZE_MAX));

export const adminUsersQuerySchema = z
  .object({
    page: adminUsersPageNumber.optional(),
    pageSize: adminUsersPageSize.optional(),
    sortBy: z
      .enum(['lastLogin', 'registrationDate', 'lastProfileUpdate', 'loginCount', 'email', 'name'])
      .optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
    status: z.enum(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(),
  })
  .strict()
  .transform(({ page, pageSize, sortBy, sortOrder, status }) => ({
    page: page ?? ADMIN_PAGE_DEFAULT,
    pageSize: pageSize ?? ADMIN_PAGE_SIZE_DEFAULT,
    sortBy: sortBy ?? 'email',
    sortOrder: sortOrder ?? 'asc',
    status,
  }));
