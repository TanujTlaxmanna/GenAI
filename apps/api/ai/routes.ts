import { randomUUID } from 'node:crypto';
import { and, eq, lt, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { uuid, revisionNumber } from '@engineering-platform/api-contracts';
import { aiUsage } from '@engineering-platform/database';
import { type AIProviderAdapter, ProviderFailure } from '../../../modules/ai-orchestration/provider.mjs';
import { capabilities, instructionsFor, promptVersion, redactPrompt } from '../../../modules/ai-orchestration/prompts.mjs';
import type { Sessions } from '../auth/session';
import { studentEnrollment } from '../community/policy';
import { ApiError, parse, result, unavailable, type Database } from '../http';
import { projectAccess } from '../projects/access';
import { assertRevision, snapshot } from '../projects/revisions';

const root = '/api/v1/ai';
const userLimit = 15;
const platformLimit = 500;
const dayKey = () => new Date().toISOString().slice(0, 10);
export const aiProposalInput = z.strictObject({
  capability: z.enum([...capabilities, 'cad_design', 'circuit_generation', 'code_generation']),
  projectId: uuid.optional(), revision: revisionNumber.optional(),
  contextSlice: z.record(z.string(), z.unknown()).optional(),
  userPrompt: z.string().trim().min(1).max(2500),
}).refine(value => Boolean(value.projectId) === Boolean(value.revision), 'Supply a project and revision together.');
const outputSchema = z.strictObject({
  answer: z.string().trim().min(1).max(7000),
  warnings: z.array(z.string().trim().min(1).max(320)).max(8),
});
const disclaimer = 'AI-generated advice. Verify calculations, designs and safety requirements independently.';

export function aiRoutes(app: FastifyInstance, db: Database, sessions: Sessions, provider?: AIProviderAdapter) {
  const permitted = async (user: { id: string; isMinorAccount: boolean }) =>
    !user.isMinorAccount && (await studentEnrollment(db, user.id, true)).length === 0;

  app.get(root + '/providers/status', async (request, reply) => {
    const { user } = await sessions.actor(request);
    const available = Boolean(provider) && await permitted(user);
    return result(reply, { available, provider: available ? provider?.name : null,
      capabilities: available ? capabilities : [], promptVersion });
  });
  app.get(root + '/usage', async (request, reply) => {
    const { user } = await sessions.actor(request);
    const day = dayKey();
    const [usage] = await db.select({ requests: aiUsage.requests }).from(aiUsage)
      .where(and(eq(aiUsage.scope, 'user:' + user.id), eq(aiUsage.day, day)));
    return result(reply, { day, requests: usage?.requests ?? 0, limit: userLimit });
  });
  app.post(root + '/proposals', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    if (!await permitted(user)) throw new ApiError(403, 'FORBIDDEN', 'AI is disabled by account or classroom policy.');
    if (!provider) unavailable('An AI provider is not configured in this environment.');
    const input = parse(aiProposalInput, request.body);
    const capability = input.capability;
    if (capability === 'cad_design' || capability === 'circuit_generation' || capability === 'code_generation') {
      unavailable('This proposal type requires the Gate 2 editor integration.');
    }
    if (input.contextSlice && JSON.stringify(input.contextSlice).length > 4000) {
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The AI context exceeds its size limit.');
    }
    let context: { projectType: string; sections: string[]; revision: number } | undefined;
    if (input.projectId && input.revision) {
      const { project } = await projectAccess(db, input.projectId, user.id);
      assertRevision(project, input.revision);
      const document = await snapshot(db, input.projectId, input.revision);
      context = { projectType: project.projectType, revision: input.revision,
        sections: Object.keys(document.sections).filter(section => ['cad', 'electronics', 'firmware', 'codeblocks', 'physics'].includes(section)) };
    }
    const day = dayKey();
    await db.transaction(async tx => {
      for (const [scope, limit] of [['user:' + user.id, userLimit], ['platform', platformLimit]] as const) {
        const [quota] = await tx.insert(aiUsage).values({ scope, day, requests: 1 }).onConflictDoUpdate({
          target: [aiUsage.scope, aiUsage.day], set: { requests: sql`${aiUsage.requests} + 1` },
          setWhere: lt(aiUsage.requests, limit),
        }).returning({ requests: aiUsage.requests });
        if (!quota) throw new ApiError(429, 'RESOURCE_LIMIT', 'The daily AI request budget is exhausted.');
      }
    });
    let answer: unknown;
    try {
      answer = await provider.generate({ instructions: instructionsFor(capability),
        input: JSON.stringify({ question: redactPrompt(input.userPrompt), context }) });
    } catch (error) {
      const reason = error instanceof ProviderFailure ? error.reason : 'unavailable';
      if (reason === 'limit') throw new ApiError(429, 'RESOURCE_LIMIT', 'The AI provider is busy. Try again later.');
      if (reason === 'refused') throw new ApiError(422, 'INVALID_PARAMETERS', 'The AI provider declined this request.');
      if (reason === 'invalid') throw new ApiError(502, 'SCHEMA_VALIDATION_FAILED', 'The AI provider did not return complete structured advice.');
      if (reason === 'timeout') throw new ApiError(504, 'FEATURE_UNAVAILABLE', 'The AI provider timed out.');
      unavailable('The AI provider is temporarily unavailable.');
    }
    const output = outputSchema.safeParse(answer);
    if (!output.success) throw new ApiError(502, 'SCHEMA_VALIDATION_FAILED', 'The AI provider returned invalid advice.');
    return result(reply, { proposalId: randomUUID(), capability, payload: { answer: output.data.answer },
      schemaValid: true, domainValidationStatus: 'not_required', warnings: output.data.warnings, disclaimer,
      contextRevision: context?.revision ?? null, promptVersion });
  });
}
