import { readProgram } from '../../codeblocks-3d/src/program';
import type { CadFeature } from './document';

export type CadAIAdapter = { requestProposal(input: unknown): Promise<unknown> };

export async function requestCadProposal(adapter: CadAIAdapter, prompt: string,
  context: { projectId?: string; revision: number }, features: readonly CadFeature[]) {
  const userPrompt = prompt.trim();
  if (!userPrompt || userPrompt.length > 1500) throw new Error('Enter a design request of 1–1,500 characters.');
  const response = await adapter.requestProposal({
    ...context, capability: 'cad_design', userPrompt,
    contextSlice: { units: 'mm', objects: features.map(({ id, name, kind }) => ({ id, name, kind })) },
  });
  if (!response || typeof response !== 'object' || !('payload' in response) ||
      !('schemaValid' in response) || response.schemaValid !== true) {
    throw new Error('The platform did not return a validated CAD proposal envelope.');
  }
  const program = readProgram(response.payload);
  const details = 'warnings' in response && Array.isArray(response.warnings)
    ? response.warnings.filter(value => typeof value === 'string').slice(0, 8).map(value => value.slice(0, 200)) : [];
  if ('disclaimer' in response && typeof response.disclaimer === 'string') details.push(response.disclaimer.slice(0, 300));
  return { program, details };
}
