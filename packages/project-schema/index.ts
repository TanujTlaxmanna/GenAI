import { z } from 'zod';

export const envelopeVersion = '1.0.0';
export const projectTypes = ['3d', 'circuit', 'embedded', 'physics', 'combined'] as const;
export const projectType = z.enum(projectTypes);
export const version = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
export const units = {
  authoredLength: 'mm', simulationSystem: 'SI', upAxis: 'Z',
  handedness: 'right', rotationFormat: 'quaternion_xyzw_rad',
} as const;
export const section = z.object({ schemaVersion: version, data: z.json() }).passthrough();
export const sections = z.record(z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/i), section)
  .refine(value => Object.keys(value).length <= 32, 'At most 32 sections are supported.');
export const assetRef = z.strictObject({
  assetId: z.uuid(), role: z.enum(['mesh', 'pcb_snapshot', 'thumbnail', 'export']),
  sha256: z.string().regex(/^[a-f0-9]{64}$/), mediaType: z.string().max(100),
  byteLength: z.number().int().nonnegative(),
});
export const documentEnvelope = z.strictObject({
  envelopeVersion: version, projectId: z.uuid(), revision: z.number().int().min(1),
  projectType,
  units: z.strictObject({
    authoredLength: z.literal(units.authoredLength), simulationSystem: z.literal(units.simulationSystem),
    upAxis: z.literal(units.upAxis), handedness: z.literal(units.handedness),
    rotationFormat: z.literal(units.rotationFormat),
  }),
  sections, assetRefs: z.array(assetRef).max(128),
});

export type ProjectDocument = z.infer<typeof documentEnvelope>;
export type ProjectType = z.infer<typeof projectType>;
export type ProjectSection = z.infer<typeof section>;

export function createDocument(projectId: string, projectType: ProjectType): ProjectDocument {
  return { envelopeVersion, projectId, projectType, revision: 1, units, sections: {}, assetRefs: [] };
}
