import type { PrintGeometry, PrintMargins } from "@/domain/artwork/geometry";
import type { ArtworkFrame } from "@/domain/artwork/framing";

export type ArtworkStudioStep = "retouch" | "crop" | "review";
export type ArtworkStudioCrop = ArtworkFrame;
export type ArtworkPreviewCallbacks = { onReady: () => void; onError: (message: string) => void };
export type ArtworkStudioFaces = {
  activeId: string;
  options: Array<{ id: string; label: string }>;
  onSelect: (id: string, step: ArtworkStudioStep) => void;
};
export type ArtworkFaceNavigation = {
  activeId: string;
  disabled: boolean;
  select: (id: string) => void;
};
export type ArtworkGuardedNavigation = (request: (action: () => void) => void, busy: boolean) => React.ReactNode;
export type ArtworkStudioAsset = {
  id: string;
  name: string;
  fileName: string;
  sourceUrl: string;
  preparedUrl?: string;
  draftUrl?: string;
  geometry: PrintGeometry | null;
  margins: PrintMargins;
  crop: ArtworkStudioCrop;
  approved: boolean;
  notes?: string;
};
