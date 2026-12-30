import { createHash, randomBytes } from 'node:crypto';
import { and, asc, desc, eq, gt, isNull, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { uuid, revisionNumber } from '@engineering-platform/api-contracts';
import { projectType } from '@engineering-platform/project-schema';
import { assignments, classroomMembers, classrooms, lessonProgress, notifications, submissions, userRoles, users } from '@engineering-platform/database';
import type { Sessions } from '../auth/session';
import { ApiError, missing, parse, result, type Database } from '../http';
import { notify } from '../notifications/routes';
import { projectAccess } from '../projects/access';
import { snapshot } from '../projects/revisions';
import { lessons } from './lessons';

const root = '/api/v1';
const classPath = root + '/classrooms';
const idSchema = z.object({ id: uuid });
export const assignmentInput = z.strictObject({
  title: z.string().trim().min(1).max(120),
  instructions: z.string().trim().min(1).max(4000),
  projectType,
  dueAt: z.iso.datetime().nullable().default(null),
});
export const classroomInput = z.strictObject({ name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).default('') });
export const classroomPatch = z.strictObject({ archived: z.boolean().optional(), aiEnabled: z.boolean().optional() })
  .refine(value => Object.keys(value).length > 0);
export const joinInput = z.strictObject({ joinCode: z.string().trim().regex(/^[A-Za-z0-9_-]{16}$/) });
export const submissionInput = z.strictObject({ projectId: uuid, revision: revisionNumber });
export const reviewInput = z.strictObject({ feedback: z.string().trim().min(1).max(4000) });
const codeHash = (code: string) => createHash('sha256').update(code).digest('hex');
const columns = {
  id: classrooms.id, name: classrooms.name, description: classrooms.description, teacherId: classrooms.teacherId,
  aiEnabled: classrooms.aiEnabled, archivedAt: classrooms.archivedAt, joinCodeExpiresAt: classrooms.joinCodeExpiresAt,
};

async function access(db: Database, id: string, userId: string, staffOnly = false, lock = false) {
  const query = db.select(columns).from(classrooms).where(eq(classrooms.id, id));
  const [classroom] = await (lock ? query.for('update') : query);
  if (!classroom) missing('Classroom not found.');
  if (classroom.teacherId === userId) return { classroom, role: 'teacher' as const };
  const [member] = await db.select({ role: classroomMembers.role }).from(classroomMembers)
    .where(and(eq(classroomMembers.classroomId, id), eq(classroomMembers.userId, userId)));
  if (!member) missing('Classroom not found.');
  if (staffOnly && member.role !== 'co_teacher') throw new ApiError(403, 'FORBIDDEN', 'Classroom staff access is required.');
  return { classroom, role: member.role };
}
function requireOpen(classroom: { archivedAt: Date | null }) {
  if (classroom.archivedAt) throw new ApiError(403, 'FORBIDDEN', 'This classroom is archived.');
}
async function assignmentFor(db: Database, id: string) {
  const [assignment] = await db.select().from(assignments).where(eq(assignments.id, id));
  if (!assignment) missing('Assignment not found.');
  return assignment;
}
async function submissionFor(db: Database, id: string) {
  const [submission] = await db.select().from(submissions).where(eq(submissions.id, id));
  if (!submission) missing('Submission not found.');
  return submission;
}

export function educationRoutes(app: FastifyInstance, db: Database, sessions: Sessions) {
  app.get(classPath, async (request, reply) => {
    const { user } = await sessions.actor(request);
    const rows = await db.select({ classroom: columns, member: classroomMembers.role }).from(classrooms)
      .leftJoin(classroomMembers, and(eq(classroomMembers.classroomId, classrooms.id), eq(classroomMembers.userId, user.id)))
      .where(or(eq(classrooms.teacherId, user.id), eq(classroomMembers.userId, user.id)))
      .orderBy(asc(classrooms.archivedAt), desc(classrooms.createdAt));
    return result(reply, { items: rows.map(({ classroom, member }) => ({ ...classroom, role: member ?? 'teacher' })) });
  });
  app.post(classPath, { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { user, roles } = await sessions.actor(request, true);
    if (user.isMinorAccount || !roles.some(role => role === 'teacher' || role === 'admin')) {
      throw new ApiError(403, 'FORBIDDEN', 'A teacher or administrator account is required to create a classroom.');
    }
    const fields = parse(classroomInput, request.body);
    const [classroom] = await db.insert(classrooms).values({ ...fields, teacherId: user.id }).returning(columns);
    return result(reply, { ...classroom, role: 'teacher' }, 201);
  });
  app.get(classPath + '/:id', async (request, reply) => {
    const { user } = await sessions.actor(request);
    const { id } = parse(idSchema, request.params);
    const entry = await access(db, id, user.id);
    const { joinCodeExpiresAt, ...classroom } = entry.classroom;
    return result(reply, { ...classroom, role: entry.role,
      ...(entry.role !== 'student' ? { joinCodeExpiresAt } : {}) });
  });
  app.patch(classPath + '/:id', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema, request.params);
    const patch = parse(classroomPatch, request.body);
    const updated = await db.transaction(async tx => {
      const { role } = await access(tx, id, user.id, true, true);
      if (role !== 'teacher') throw new ApiError(403, 'FORBIDDEN', 'Only the classroom owner can change settings.');
      const [classroom] = await tx.update(classrooms).set({
        aiEnabled: patch.aiEnabled,
        ...(patch.archived === undefined ? {} : { archivedAt: patch.archived ? new Date() : null }),
        ...(patch.archived ? { joinCodeHash: null, joinCodeExpiresAt: null } : {}),
      }).where(eq(classrooms.id, id)).returning(columns);
      return { ...classroom, role };
    });
    return result(reply, updated);
  });
  app.post(classPath + '/:id/join-code', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema, request.params);
    const joinCode = randomBytes(12).toString('base64url');
    const expiresAt = new Date(Date.now() + 7 * 86400_000);
    await db.transaction(async tx => {
      const { classroom } = await access(tx, id, user.id, true, true);
      requireOpen(classroom);
      await tx.update(classrooms).set({ joinCodeHash: codeHash(joinCode), joinCodeExpiresAt: expiresAt })
        .where(eq(classrooms.id, id));
    });
    return result(reply, { joinCode, expiresAt });
  });
  app.delete(classPath + '/:id/join-code', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema, request.params);
    await db.transaction(async tx => {
      await access(tx, id, user.id, true, true);
      await tx.update(classrooms).set({ joinCodeHash: null, joinCodeExpiresAt: null }).where(eq(classrooms.id, id));
    });
    return result(reply, { revoked: true });
  });
  app.post(classPath + '/join', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { joinCode } = parse(joinInput, request.body);
    const joined = await db.transaction(async tx => {
      const [classroom] = await tx.select(columns).from(classrooms).where(and(
        eq(classrooms.joinCodeHash, codeHash(joinCode)), gt(classrooms.joinCodeExpiresAt, new Date()),
        isNull(classrooms.archivedAt))).for('update');
      if (!classroom) missing('Classroom code is invalid or expired.');
      if (classroom.teacherId === user.id) return { id: classroom.id };
      const [member] = await tx.insert(classroomMembers).values({ classroomId: classroom.id, userId: user.id })
        .onConflictDoNothing().returning();
      if (member) {
        await tx.update(users).set({ privacySettings: { publicProfile: false } }).where(eq(users.id, user.id));
        await notify(tx, classroom.teacherId, 'classroom_joined', 'A student joined ' + classroom.name,
          '/edu/classrooms/' + classroom.id);
      }
      return { id: classroom.id };
    });
    return result(reply, joined);
  });
  app.get(classPath + '/:id/members', async (request, reply) => {
    const { user } = await sessions.actor(request);
    const { id } = parse(idSchema, request.params);
    await access(db, id, user.id, true);
    const items = await db.select({ userId: users.id, username: users.username,
      displayName: users.displayName, role: classroomMembers.role }).from(classroomMembers)
      .innerJoin(users, eq(users.id, classroomMembers.userId))
      .where(eq(classroomMembers.classroomId, id)).orderBy(asc(users.username));
    return result(reply, { items });
  });
  app.post(classPath + '/:id/members', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema, request.params);
    const { username } = parse(z.strictObject({ username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/) }), request.body);
    await db.transaction(async tx => {
      const { role, classroom } = await access(tx, id, user.id, true, true);
      requireOpen(classroom);
      if (role !== 'teacher') throw new ApiError(403, 'FORBIDDEN', 'Only the classroom owner can assign a co-teacher.');
      const [colleague] = await tx.select({ id: users.id }).from(users)
        .innerJoin(userRoles, eq(users.id, userRoles.userId)).where(and(eq(users.username, username),
          eq(users.status, 'active'), eq(users.isMinorAccount, false),
          or(eq(userRoles.role, 'teacher'), eq(userRoles.role, 'co_teacher'))));
      if (!colleague || colleague.id === user.id) missing('Eligible co-teacher not found.');
      const [member] = await tx.insert(classroomMembers).values({ classroomId: id, userId: colleague.id, role: 'co_teacher' })
        .onConflictDoUpdate({ target: [classroomMembers.classroomId, classroomMembers.userId],
          set: { role: 'co_teacher' }, setWhere: eq(classroomMembers.role, 'student') }).returning();
      if (member) await notify(tx, colleague.id, 'classroom_staff', 'You were added as a co-teacher in ' + classroom.name,
        '/edu/classrooms/' + id);
    });
    return result(reply, { added: true });
  });
  app.delete(classPath + '/:id/members/:userId', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id, userId } = parse(idSchema.extend({ userId: uuid }), request.params);
    await db.transaction(async tx => {
      const { role } = await access(tx, id, user.id, true, true);
      await tx.delete(classroomMembers).where(and(eq(classroomMembers.classroomId, id), eq(classroomMembers.userId, userId),
        role === 'co_teacher' ? eq(classroomMembers.role, 'student') : undefined));
    });
    return result(reply, { removed: true });
  });
  app.get(classPath + '/:id/assignments', async (request, reply) => {
    const { user } = await sessions.actor(request);
    const { id } = parse(idSchema, request.params);
    await access(db, id, user.id);
    const items = await db.select().from(assignments).where(eq(assignments.classroomId, id)).orderBy(desc(assignments.createdAt));
    return result(reply, { items });
  });
  app.post(classPath + '/:id/assignments', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema, request.params);
    const { dueAt, ...fields } = parse(assignmentInput, request.body);
    const created = await db.transaction(async tx => {
      const { classroom } = await access(tx, id, user.id, true, true);
      requireOpen(classroom);
      const [assignment] = await tx.insert(assignments).values({ ...fields, classroomId: id,
        dueAt: dueAt ? new Date(dueAt) : null }).returning();
      const students = await tx.select({ userId: classroomMembers.userId }).from(classroomMembers)
        .where(and(eq(classroomMembers.classroomId, id), eq(classroomMembers.role, 'student')));
      if (students.length) {
        await tx.insert(notifications).values(students.map(({ userId }) => ({
          userId, type: 'assignment_created', payload: { title: 'New assignment: ' + assignment.title,
            href: '/edu/classrooms/' + id },
        })));
      }
      return assignment;
    });
    return result(reply, created, 201);
  });
  const submissionPath = root + '/assignments/:id/submissions';
  app.get(submissionPath, async (request, reply) => {
    const { user } = await sessions.actor(request);
    const { id } = parse(idSchema, request.params);
    const assignment = await assignmentFor(db, id);
    const { role } = await access(db, assignment.classroomId, user.id);
    const items = await db.select({ submission: submissions, username: users.username }).from(submissions)
      .innerJoin(users, eq(users.id, submissions.userId)).where(and(eq(submissions.assignmentId, id),
        role === 'student' ? eq(submissions.userId, user.id) : undefined)).orderBy(desc(submissions.submittedAt));
    return result(reply, { items: items.map(({ submission, username }) => ({ ...submission, username })) });
  });
  app.post(submissionPath, async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema, request.params);
    const fields = parse(submissionInput, request.body);
    const submitted = await db.transaction(async tx => {
      const assignment = await assignmentFor(tx, id);
      const { classroom, role } = await access(tx, assignment.classroomId, user.id, false, true);
      requireOpen(classroom);
      if (role !== 'student' || (assignment.dueAt && assignment.dueAt <= new Date())) {
        throw new ApiError(403, 'FORBIDDEN', 'An enrolled student must submit before the deadline.');
      }
      const { project } = await projectAccess(tx, fields.projectId, user.id, 'owner', false, true);
      if (project.projectType !== assignment.projectType) {
        throw new ApiError(422, 'INVALID_PARAMETERS', 'The project type must match the assignment.');
      }
      await snapshot(tx, fields.projectId, fields.revision);
      const [submission] = await tx.insert(submissions).values({ ...fields, assignmentId: id, userId: user.id }).returning();
      await notify(tx, classroom.teacherId, 'assignment_submitted', 'Submission received: ' + assignment.title,
        '/edu/classrooms/' + classroom.id);
      return submission;
    });
    return result(reply, submitted, 201);
  });
  app.get(root + '/submissions/:id', async (request, reply) => {
    const { user } = await sessions.actor(request);
    const { id } = parse(idSchema, request.params);
    const submission = await submissionFor(db, id);
    const assignment = await assignmentFor(db, submission.assignmentId);
    const { role } = await access(db, assignment.classroomId, user.id);
    if (role === 'student' && user.id !== submission.userId) missing('Submission not found.');
    const document = await snapshot(db, submission.projectId, submission.revision);
    return result(reply, { ...submission, document: { ...document, assetRefs: [] } });
  });
  app.post(root + '/submissions/:id/review', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema, request.params);
    const { feedback } = parse(reviewInput, request.body);
    const reviewed = await db.transaction(async tx => {
      const submission = await submissionFor(tx, id);
      const assignment = await assignmentFor(tx, submission.assignmentId);
      const { classroom } = await access(tx, assignment.classroomId, user.id, true, true);
      requireOpen(classroom);
      const [updated] = await tx.update(submissions).set({ feedback, reviewedAt: new Date() })
        .where(eq(submissions.id, id)).returning();
      if (feedback !== submission.feedback) await notify(tx, submission.userId, 'submission_reviewed',
        'Feedback available: ' + assignment.title, '/edu/classrooms/' + classroom.id);
      return updated;
    });
    return result(reply, reviewed);
  });
  app.get(root + '/learning-paths', async (_request, reply) => result(reply, { items: lessons }));
  app.get(root + '/lessons/progress', async (request, reply) => {
    const { user } = await sessions.actor(request);
    const items = await db.select({ lessonId: lessonProgress.lessonId, completedAt: lessonProgress.completedAt })
      .from(lessonProgress).where(eq(lessonProgress.userId, user.id));
    return result(reply, { items });
  });
  app.put(root + '/lessons/:lessonId/progress', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { lessonId } = parse(z.object({ lessonId: z.string().max(80) }), request.params);
    if (!lessons.some(lesson => lesson.id === lessonId)) missing('Lesson not found.');
    await db.insert(lessonProgress).values({ userId: user.id, lessonId }).onConflictDoNothing();
    return result(reply, { completed: true });
  });
}
