import { and, eq, isNull } from 'drizzle-orm';
import { classroomMembers, classrooms, users } from '@engineering-platform/database';
import type { Database } from '../http';

export function studentEnrollment(db: Database, userId: string | typeof users.id, aiOnly = false) {
  return db.select({ id: classroomMembers.classroomId }).from(classroomMembers)
    .innerJoin(classrooms, eq(classrooms.id, classroomMembers.classroomId))
    .where(and(eq(classroomMembers.userId, userId), eq(classroomMembers.role, 'student'),
      isNull(classrooms.archivedAt), aiOnly ? eq(classrooms.aiEnabled, false) : undefined));
}
