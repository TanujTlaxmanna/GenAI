export const roles = ['registered_user', 'student', 'teacher', 'co_teacher', 'professional_user', 'moderator', 'admin'] as const;
export type PlatformRole = 'visitor' | typeof roles[number];
export type ProjectRole = 'owner' | 'editor' | 'viewer';
export type DeviceTier = 'phone' | 'tablet' | 'desktop';

export interface EngineeringWorkspaceProps {
  projectId: string;
  revision: number;
  initialSectionData: unknown;
  accessRole: ProjectRole;
  deviceTier: DeviceTier;
  capabilities: {
    canEdit: boolean; canSimulate: boolean; canUseAI: boolean; canExport: boolean;
    hasWebGL2: boolean; hasWebGPU: boolean; hasWebSerial: boolean;
  };
  saveAdapter: {
    saveRevision(patch: unknown, expectedRevision: number): Promise<{ revision: number }>;
    uploadAsset(file: File | Blob, meta: unknown): Promise<{ assetId: string }>;
    getAssetUrl(assetId: string): Promise<string>;
  };
  aiAdapter: { requestProposal(input: unknown): Promise<unknown> };
  onDirtyChange(dirty: boolean): void;
  onDiagnostics(diagnostics: unknown[]): void;
}
