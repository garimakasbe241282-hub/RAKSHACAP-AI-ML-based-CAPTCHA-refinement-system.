import crypto from 'node:crypto';
import { hashAnswer } from '../server/security.ts';

interface ImageCategoryDef {
  key: 'traffic_signal' | 'bicycle' | 'bridge' | 'crosswalk' | 'bus';
  label: string;
  imageUrl: string;
}

const IMAGE_CATEGORIES: ImageCategoryDef[] = [
  {
    key: 'traffic_signal',
    label: 'Traffic Light',
    imageUrl: '/src/assets/images/tile_traffic_signal_1795670134678.jpg',
  },
  {
    key: 'bicycle',
    label: 'Bicycle',
    imageUrl: '/src/assets/images/tile_city_bicycle_1795670134985.jpg',
  },
  {
    key: 'bridge',
    label: 'Steel Bridge',
    imageUrl: '/src/assets/images/tile_steel_bridge_1795670134805.jpg',
  },
  {
    key: 'crosswalk',
    label: 'Crosswalk',
    imageUrl: '/src/assets/images/tile_crosswalk_1795670135421.jpg',
  },
  {
    key: 'bus',
    label: 'City Bus',
    imageUrl: '/src/assets/images/tile_city_bus_1795670135646.jpg',
  },
];

// Subtle visual crop presets so repeated category tiles appear visually distinct
const CROP_PRESETS = [
  'object-center scale-100',
  'object-[35%_40%] scale-115',
  'object-[65%_55%] scale-115',
  'object-[50%_30%] scale-110',
  'object-[45%_65%] scale-110',
];

export interface ImageTileClient {
  tileId: string;
  imageUrl: string;
  cropClass: string;
  altLabel: string;
}

export interface ImageChallengeClientPayload {
  kind: 'image_grid';
  targetLabel: string;
  requiredCount: number;
  tiles: ImageTileClient[];
}

export interface GeneratedImageChallenge {
  challengeId: string;
  challengeType: 'Image';
  prompt: string;
  clientPayload: ImageChallengeClientPayload;
  expectedAnswerHash: string;
  expiresAt: string;
}

export function generateImageChallenge(ttlMs = 240_000): GeneratedImageChallenge {
  const challengeId = crypto.randomUUID();
  const targetIdx = crypto.randomInt(0, IMAGE_CATEGORIES.length);
  const targetCat = IMAGE_CATEGORIES[targetIdx];
  const decoyCats = IMAGE_CATEGORIES.filter((_, idx) => idx !== targetIdx);

  const targetCount = 3;
  const tilesInternal: Array<{ tile: ImageTileClient; isTarget: boolean }> = [];

  for (let i = 0; i < targetCount; i++) {
    const tileId = crypto.randomUUID();
    tilesInternal.push({
      isTarget: true,
      tile: {
        tileId,
        imageUrl: targetCat.imageUrl,
        cropClass: CROP_PRESETS[i % CROP_PRESETS.length],
        altLabel: `Verification tile ${i + 1}`,
      },
    });
  }

  for (let i = 0; i < 9 - targetCount; i++) {
    const decoy = decoyCats[i % decoyCats.length];
    const tileId = crypto.randomUUID();
    tilesInternal.push({
      isTarget: false,
      tile: {
        tileId,
        imageUrl: decoy.imageUrl,
        cropClass: CROP_PRESETS[(i + 1) % CROP_PRESETS.length],
        altLabel: `Verification tile ${targetCount + i + 1}`,
      },
    });
  }

  // Shuffle tiles securely
  for (let i = tilesInternal.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [tilesInternal[i], tilesInternal[j]] = [tilesInternal[j], tilesInternal[i]];
  }

  const expectedIds = tilesInternal
    .filter((entry) => entry.isTarget)
    .map((entry) => entry.tile.tileId)
    .sort()
    .join(',');

  const prompt = `Select all ${targetCount} tiles showing a ${targetCat.label}.`;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  return {
    challengeId,
    challengeType: 'Image',
    prompt,
    clientPayload: {
      kind: 'image_grid',
      targetLabel: targetCat.label,
      requiredCount: targetCount,
      tiles: tilesInternal.map((entry) => entry.tile),
    },
    expectedAnswerHash: hashAnswer(challengeId, expectedIds),
    expiresAt,
  };
}

export function normalizeImageAnswer(rawAnswer: unknown): string {
  if (!Array.isArray(rawAnswer)) return '';
  const cleaned = rawAnswer
    .filter((item): item is string => typeof item === 'string' && item.length <= 64)
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set(cleaned)).sort().join(',');
}
