import { and, eq } from 'drizzle-orm';
import { projectMembers, projects } from '@engineering-platform/database';
import { ApiError, missing, type Database } from '../http';

export async function projectAccess(db: Database, projectId: string, userId: string,
  required: 'viewer' | 'editor' | 'owner' = 'viewer', includeDeleted = false, lock = false) {
  const query = db.select().from(projects).where(eq(projects.id, projectId));
  const [project] = await (lock ? query.for('update') : query);
  if (!project || (project.deletedAt && (!includeDeleted || project.ownerId !== userId))) missing('Project not found.');
  let role: 'owner' | 'editor' | 'viewer' = 'owner';
  if (project.ownerId !== userId) {
    const [member] = await db.select({ role: projectMembers.role }).from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
    if (!member) missing('Project not found.');
    role = member.role === 'editor' ? 'editor' : 'viewer';
  }
  if ((required === 'owner' && role !== 'owner') || (required === 'editor' && role === 'viewer')) {
    throw new ApiError(403, 'FORBIDDEN', 'Your project role does not permit this action.');
  }
  return { project, role };
}
