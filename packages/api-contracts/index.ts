import { z } from 'zod';
import { assetRef, documentEnvelope, projectType, sections } from '@engineering-platform/project-schema';

export const errorCodes = [
  'INVALID_PARAMETERS', 'UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'REVISION_CONFLICT',
  'PAYLOAD_TOO_LARGE', 'VERSION_MISMATCH', 'UNSUPPORTED_OPERATION', 'EVALUATION_FAILURE',
  'SCHEMA_VALIDATION_FAILED', 'RESOURCE_LIMIT', 'FEATURE_UNAVAILABLE', 'INTERNAL_ERROR',
] as const;
export type ErrorCode = typeof errorCodes[number];
export type ErrorResponse = { error: { code: ErrorCode; message: string; requestId: string; details?: unknown } };
export type Result<T> = { data: T; meta: { requestId: string; timestamp: string } };
export const uuid = z.uuid();
export const email = z.email().max(254).transform(value => value.toLowerCase());
const password = z.string().min(12).max(128);
const displayName = z.string().trim().min(1).max(80);
const title = z.string().trim().min(1).max(120);
export const registerBody = z.strictObject({
  email, password, displayName, username: z.string().trim().regex(/^[a-z0-9_]{3,24}$/i).toLowerCase(),
  ageBand: z.enum(['under18', '18plus']),
});
export const loginBody = z.strictObject({ email, password: z.string().min(1).max(128) });
export const profilePatch = z.strictObject({ displayName, publicProfile: z.boolean().optional() });
export const createProject = z.strictObject({
  title, projectType, description: z.string().trim().max(2000).optional(),
  document: documentEnvelope.optional(),
});
export const patchProject = z.strictObject({
  title: title.optional(), description: z.string().trim().max(2000).optional(),
  archived: z.boolean().optional(), restoreDeleted: z.literal(true).optional(),
}).refine(value => Object.keys(value).length > 0, 'Provide a project change.');
export const revisionNumber = z.number().int().min(1).max(2_147_483_646);
export const saveRevision = z.strictObject({
  expectedRevision: revisionNumber, sections: sections.optional(),
  assetRefs: z.array(assetRef).max(128).optional(),
  isAutosave: z.boolean().default(false), label: z.string().trim().min(1).max(100).optional(),
}).refine(value => value.sections !== undefined || value.assetRefs !== undefined, 'Provide a section or asset update.');
export const restoreRevision = z.strictObject({ expectedRevision: revisionNumber });
export const assetIntent = z.strictObject({
  projectId: uuid, filename: z.string().min(6).max(120).regex(/^[a-z0-9][a-z0-9_. -]*\.json$/i),
  mediaType: z.literal('application/json'), byteLength: z.number().int().min(2).max(2_000_000),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
