'use client';

import { CadWorkspace } from '../src/CadWorkspace';

export default function Preview() {
  return <CadWorkspace revision={0} accessRole="owner" fileControls
    capabilities={{ canEdit: true, canSimulate: true, hasWebGL2: true }} />;
}
