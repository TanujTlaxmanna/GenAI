import type { ErrorResponse, Result } from '@engineering-platform/api-contracts';
import type { ProjectType } from '@engineering-platform/project-schema';
import type { PlatformRole, ProjectRole } from '@engineering-platform/shared-types';

export type Account = { id: string; email: string; username: string; displayName: string; isMinorAccount: boolean; privacySettings: { publicProfile: boolean } };
export type Session = { user: Account; csrfToken: string; roles: PlatformRole[] };
export type Project = {
  id: string; title: string; description: string; projectType: ProjectType; role: ProjectRole;
  currentRevision: number; updatedAt: string; archivedAt: string | null; deletedAt: string | null;
};
export type Listing<T> = { items: T[]; nextCursor: string | null };
export type Revision = { revision: number; label: string | null; isAutosave: boolean; createdAt: string };

export class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export async function api<T>(route: string, options: {
  method?: string; body?: unknown; csrf?: string; key?: string; signal?: AbortSignal;
} = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api/v1' + route, {
      method: options.method, signal: options.signal, cache: 'no-store',
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.csrf ? { 'X-CSRF-Token': options.csrf } : {}),
        ...(options.key ? { 'Idempotency-Key': options.key } : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new RequestError(0, 'The platform is unreachable. Check your connection and try again.');
  }
  const value = await response.json().catch(() => null) as Result<T> | ErrorResponse | null;
  if (!response.ok) {
    const error = value && 'error' in value ? value.error : undefined;
    const fields = Array.isArray(error?.details) ? error.details.map(item => item.message).join(' ') : '';
    throw new RequestError(response.status, [error?.message ?? 'The request failed. Try again.', fields].filter(Boolean).join(' '));
  }
  if (!value || !('data' in value)) throw new RequestError(response.status, 'The platform returned an unreadable response.');
  return value.data;
}
export const projectLabels: Record<ProjectType, string> = {
  '3d': '3D design', circuit: 'Circuit design', embedded: 'Embedded programming',
  physics: 'Physics simulation', combined: 'Combined project',
};
export const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';
