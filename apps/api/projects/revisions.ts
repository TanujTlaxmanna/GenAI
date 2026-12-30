import { and, eq, inArray } from 'drizzle-orm';
import { assets, projectRevisions, projects } from '@engineering-platform/database';
import { createDocument, envelopeVersion, type ProjectDocument } from '@engineering-platform/project-schema';
import { ApiError, missing, type Database } from '../http';

export async function snapshot(db: Database, projectId: string, revision: number) {
  const [row] = await db.select({ document: projectRevisions.document }).from(projectRevisions)
    .where(and(eq(projectRevisions.projectId, projectId), eq(projectRevisions.revision, revision)));
  if (!row) missing('Revision not found.');
  return row.document;
}
export function supported(document: ProjectDocument, changes = document.sections) {
  if (document.envelopeVersion !== envelopeVersion || Object.values(changes).some(section => section.schemaVersion !== '1.0.0')) {
    throw new ApiError(422, 'VERSION_MISMATCH', 'This document or edited section version is unsupported.');
  }
  if (Object.keys(document.sections).length > 32 || Buffer.byteLength(JSON.stringify(document)) > 2_000_000) {
    throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The merged project document exceeds its inline limit.');
  }
}
export async function checkAssets(db: Database, projectId: string, refs: ProjectDocument['assetRefs']) {
  if (!refs.length) return;
  const rows = await db.select().from(assets).where(and(eq(assets.projectId, projectId), eq(assets.status, 'ready'),
    inArray(assets.id, refs.map(ref => ref.assetId))));
  const ready = new Map(rows.map(row => [row.id, row]));
  if (refs.some(ref => {
    const row = ready.get(ref.assetId);
    return !row || row.sha256 !== ref.sha256 || row.byteLength !== ref.byteLength || row.mediaType !== ref.mediaType;
  })) throw new ApiError(422, 'INVALID_PARAMETERS', 'An asset is missing, unavailable or incompatible with this project.');
}
async function insertRevision(db: Database, document: ProjectDocument, authorId: string,
  details: { label?: string; isAutosave?: boolean }) {
  const [row] = await db.insert(projectRevisions).values({
    ...details, projectId: document.projectId, revision: document.revision, authorId,
    envelopeVersion: document.envelopeVersion, document,
    sectionVersions: Object.fromEntries(Object.entries(document.sections).map(([name, section]) => [name, section.schemaVersion])),
  }).returning({ revision: projectRevisions.revision, savedAt: projectRevisions.createdAt });
  return row;
}
export async function startProject(db: Database, input: { userId: string; title: string; description?: string;
  projectType: ProjectDocument['projectType']; document?: ProjectDocument }) {
  if (input.document?.assetRefs.length) throw new ApiError(422, 'UNSUPPORTED_OPERATION',
    'Import and duplication currently require a project without linked assets.');
  const [project] = await db.insert(projects).values({
    title: input.title, description: input.description, projectType: input.projectType, ownerId: input.userId,
  }).returning();
  const document = input.document
    ? { ...input.document, projectId: project.id, revision: 1 }
    : createDocument(project.id, project.projectType);
  supported(document);
  await insertRevision(db, document, input.userId, { label: 'Created' });
  return { ...project, role: 'owner' as const };
}
export function assertRevision(project: typeof projects.$inferSelect, expectedRevision: number) {
  if (project.currentRevision !== expectedRevision) {
    throw new ApiError(409, 'REVISION_CONFLICT', 'Project revision is out of date.', { expectedRevision, currentRevision: project.currentRevision });
  }
  if (project.archivedAt) throw new ApiError(422, 'UNSUPPORTED_OPERATION', 'Restore the archived project before editing.');
}
export async function advance(db: Database, document: ProjectDocument, revision: number, authorId: string,
  details: { label?: string; isAutosave?: boolean }) {
  const saved = await insertRevision(db, { ...document, revision }, authorId, details);
  await db.update(projects).set({ currentRevision: revision, updatedAt: saved.savedAt }).where(eq(projects.id, document.projectId));
  return saved;
}
