import { sql } from 'drizzle-orm';
import { bigint, boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { projectTypes, type ProjectDocument } from '@engineering-platform/project-schema';

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
export const userStatus = pgEnum('user_status', ['active', 'suspended', 'deleted']);
export const platformRole = pgEnum('platform_role', ['registered_user', 'student', 'teacher', 'co_teacher', 'professional_user', 'moderator', 'admin']);
export const projectTypeEnum = pgEnum('project_type', projectTypes);
export const visibility = pgEnum('project_visibility', ['private', 'unlisted', 'public']);
export const projectRole = pgEnum('project_role', ['owner', 'editor', 'viewer']);
export const assetStatus = pgEnum('asset_status', ['pending_upload', 'scanning', 'ready', 'quarantined', 'deleted']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(), email: text('email').unique().notNull(),
  username: text('username').unique().notNull(), displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(), emailVerifiedAt: instant('email_verified_at'),
  isMinorAccount: boolean('is_minor_account').notNull(), status: userStatus('status').default('active').notNull(),
  privacySettings: jsonb('privacy_settings').$type<{ publicProfile: boolean }>().notNull().default({ publicProfile: false }),
  createdAt: instant('created_at').defaultNow().notNull(), updatedAt: instant('updated_at').defaultNow().notNull(),
  deletedAt: instant('deleted_at'),
});
export const userRoles = pgTable('user_roles', {
  userId: uuid('user_id').references(() => users.id).notNull(), role: platformRole('role').notNull(),
}, table => [primaryKey({ columns: [table.userId, table.role] })]);
export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(), userId: uuid('user_id').references(() => users.id).notNull(),
  tokenHash: text('token_hash').unique().notNull(), expiresAt: instant('expires_at').notNull(),
  revokedAt: instant('revoked_at'), createdAt: instant('created_at').defaultNow().notNull(),
}, table => [index('sessions_user_idx').on(table.userId)]);
export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(), ownerId: uuid('owner_id').references(() => users.id).notNull(),
  title: text('title').notNull(), description: text('description').default('').notNull(),
  projectType: projectTypeEnum('project_type').notNull(), visibility: visibility('visibility').default('private').notNull(),
  currentRevision: integer('current_revision').default(1).notNull(), archivedAt: instant('archived_at'), deletedAt: instant('deleted_at'),
  createdAt: instant('created_at').defaultNow().notNull(), updatedAt: instant('updated_at').defaultNow().notNull(),
}, table => [index('projects_owner_updated_idx').on(table.ownerId, table.updatedAt, table.id)]);
export const projectMembers = pgTable('project_members', {
  projectId: uuid('project_id').references(() => projects.id).notNull(), userId: uuid('user_id').references(() => users.id).notNull(),
  role: projectRole('role').notNull(), createdAt: instant('created_at').defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.projectId, table.userId] }), index('project_members_user_idx').on(table.userId)]);
export const projectRevisions = pgTable('project_revisions', {
  projectId: uuid('project_id').references(() => projects.id).notNull(), revision: integer('revision').notNull(),
  authorId: uuid('author_id').references(() => users.id).notNull(), envelopeVersion: text('envelope_version').notNull(),
  sectionVersions: jsonb('section_versions').$type<Record<string, string>>().notNull(),
  document: jsonb('document_json').$type<ProjectDocument>().notNull(), label: text('label'),
  isAutosave: boolean('is_autosave').default(false).notNull(), createdAt: instant('created_at').defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.projectId, table.revision] })]);
export const assets = pgTable('assets', {
  id: uuid('id').primaryKey().defaultRandom(), projectId: uuid('project_id').references(() => projects.id).notNull(),
  ownerId: uuid('owner_id').references(() => users.id).notNull(), storageKey: text('storage_key').unique().notNull(),
  originalName: text('original_name').notNull(), mediaType: text('media_type').notNull(),
  format: text('format').notNull(), byteLength: bigint('byte_length', { mode: 'number' }).notNull(), sha256: text('sha256').notNull(),
  status: assetStatus('status').default('pending_upload').notNull(), createdAt: instant('created_at').defaultNow().notNull(),
  deletedAt: instant('deleted_at'),
}, table => [index('assets_project_idx').on(table.projectId)]);
export const idempotency = pgTable('idempotency_keys', {
  userId: uuid('user_id').references(() => users.id).notNull(), route: text('route').notNull(), key: text('key').notNull(),
  fingerprint: text('fingerprint').notNull(), result: jsonb('result').notNull().default(sql`'{}'::jsonb`),
  createdAt: instant('created_at').defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.route, table.key] })]);

export const projectPublications = pgTable('project_publications', {
  projectId: uuid('project_id').primaryKey().references(() => projects.id),
  revision: integer('revision').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  tags: jsonb('tags').$type<string[]>().default([]).notNull(),
  shareTokenHash: text('share_token_hash').unique(),
  publishedAt: instant('published_at').defaultNow().notNull(),
}, table => [index('publications_feed_idx').on(table.publishedAt, table.projectId)]);

export const projectReactions = pgTable('project_reactions', {
  projectId: uuid('project_id').references(() => projects.id).notNull(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  createdAt: instant('created_at').defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.projectId, table.userId] })]);

export const classrooms = pgTable('classrooms', {
  id: uuid('id').primaryKey().defaultRandom(),
  teacherId: uuid('teacher_id').references(() => users.id).notNull(),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  joinCodeHash: text('join_code_hash').unique(),
  joinCodeExpiresAt: instant('join_code_expires_at'),
  aiEnabled: boolean('ai_enabled').default(false).notNull(),
  archivedAt: instant('archived_at'),
  createdAt: instant('created_at').defaultNow().notNull(),
}, table => [index('classrooms_teacher_idx').on(table.teacherId)]);

export const classroomRole = pgEnum('classroom_role', ['student', 'co_teacher']);
export const classroomMembers = pgTable('classroom_members', {
  classroomId: uuid('classroom_id').references(() => classrooms.id).notNull(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  role: classroomRole('role').default('student').notNull(),
  joinedAt: instant('joined_at').defaultNow().notNull(),
}, table => [
  primaryKey({ columns: [table.classroomId, table.userId] }),
  index('classroom_members_user_idx').on(table.userId),
]);

export const assignments = pgTable('assignments', {
  id: uuid('id').primaryKey().defaultRandom(),
  classroomId: uuid('classroom_id').references(() => classrooms.id).notNull(),
  title: text('title').notNull(),
  instructions: text('instructions').notNull(),
  projectType: projectTypeEnum('project_type').notNull(),
  dueAt: instant('due_at'),
  createdAt: instant('created_at').defaultNow().notNull(),
}, table => [index('assignments_classroom_idx').on(table.classroomId, table.dueAt)]);

export const submissions = pgTable('submissions', {
  id: uuid('id').primaryKey().defaultRandom(),
  assignmentId: uuid('assignment_id').references(() => assignments.id).notNull(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  projectId: uuid('project_id').references(() => projects.id).notNull(),
  revision: integer('revision').notNull(),
  feedback: text('feedback'),
  submittedAt: instant('submitted_at').defaultNow().notNull(),
  reviewedAt: instant('reviewed_at'),
}, table => [index('submissions_assignment_idx').on(table.assignmentId, table.submittedAt)]);

export const lessonProgress = pgTable('lesson_progress', {
  userId: uuid('user_id').references(() => users.id).notNull(),
  lessonId: text('lesson_id').notNull(),
  completedAt: instant('completed_at').defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.lessonId] })]);

export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  type: text('type').notNull(),
  payload: jsonb('payload').$type<{ title: string; href: string }>().notNull(),
  readAt: instant('read_at'),
  createdAt: instant('created_at').defaultNow().notNull(),
}, table => [index('notifications_inbox_idx').on(table.userId, table.readAt, table.createdAt, table.id)]);

export const aiUsage = pgTable('ai_usage', {
  scope: text('scope').notNull(),
  day: text('day').notNull(),
  requests: integer('requests').notNull().default(0),
}, table => [primaryKey({ columns: [table.scope, table.day] })]);
