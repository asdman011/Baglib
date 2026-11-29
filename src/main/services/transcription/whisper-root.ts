import fs from 'node:fs';
import path from 'node:path';
import { addedResource } from '../added-resources';
import {
  DEFAULT_WHISPER_MODEL,
  sanitizeWhisperModelName,
  type WhisperAvailability,
  type WhisperModelInfo,
} from '../../../shared/transcription';

export interface WhisperRootOptions {
  customRoot?: string;
  resourcesPath?: string;
  devRoot?: string;
}

/** The whisper folder an installed app carries under resources/whisper, or null in development. */
export function bundledWhisperRoot(resourcesPath: string | undefined = process.resourcesPath): string | null {
  const bundled = resourcesPath ? path.join(resourcesPath, 'whisper') : null;
  return bundled && fs.existsSync(bundled) ? bundled : addedResource('whisper');
}

/** Resolves the whisper root: custom/env override -> process.resourcesPath/whisper -> .baglib-data/whisper. */
export function whisperRoot(options: WhisperRootOptions = {}): string {
  const override = options.customRoot ?? process.env.BAGLIB_WHISPER_ROOT;
  if (override && override.trim()) return path.resolve(override.trim());
  return bundledWhisperRoot(options.resourcesPath) ?? (options.devRoot ? path.resolve(options.devRoot) : path.resolve('.baglib-data', 'whisper'));
}

export function whisperBinaryCandidates(root: string, platform: NodeJS.Platform = process.platform): string[] {
  const exe = platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';
  return [
    path.join(root, 'bin', exe),
    path.join(root, 'bin', 'Release', exe),
    path.join(root, exe),
  ];
}

export function whisperBinaryPath(root: string = whisperRoot(), platform: NodeJS.Platform = process.platform): string {
  const candidates = whisperBinaryCandidates(root, platform);
  return candidates.find(candidate => {
    try {
      return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  }) ?? candidates[0];
}

function formatModelDisplayName(filename: string): string {
  const stem = filename.replace(/^ggml-/iu, '').replace(/\.bin$/iu, '');
  return stem || filename;
}

export function listWhisperModels(root: string = whisperRoot()): WhisperModelInfo[] {
  const modelsDir = path.join(root, 'models');
  if (!fs.existsSync(modelsDir)) return [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(modelsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const models: WhisperModelInfo[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const safe = sanitizeWhisperModelName(entry.name);
    if (!safe) continue;
    const fullPath = path.join(modelsDir, safe);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile() && stat.size > 0) {
        models.push({
          id: safe,
          name: formatModelDisplayName(safe),
          path: fullPath,
          sizeBytes: stat.size,
        });
      }
    } catch {
      // Ignore unreadable model files.
    }
  }
  return models.sort((a, b) => {
    if (a.id === DEFAULT_WHISPER_MODEL && b.id !== DEFAULT_WHISPER_MODEL) return -1;
    if (b.id === DEFAULT_WHISPER_MODEL && a.id !== DEFAULT_WHISPER_MODEL) return 1;
    return a.id.localeCompare(b.id);
  });
}

export function resolveWhisperModel(
  preferredModel?: string,
  root: string = whisperRoot()
): { selectedModel: string; modelPath: string | null; models: WhisperModelInfo[] } {
  const models = listWhisperModels(root);
  const requested = sanitizeWhisperModelName(preferredModel);
  if (requested) {
    const exact = models.find(m => m.id.toLowerCase() === requested.toLowerCase());
    if (exact) {
      return { selectedModel: exact.id, modelPath: exact.path, models };
    }
  }
  const def = models.find(m => m.id === DEFAULT_WHISPER_MODEL) ?? models[0];
  if (def) {
    return { selectedModel: def.id, modelPath: def.path, models };
  }
  return {
    selectedModel: requested ?? DEFAULT_WHISPER_MODEL,
    modelPath: null,
    models,
  };
}

export function checkWhisperAvailability(options: {
  root?: string;
  preferredModel?: string;
  platform?: NodeJS.Platform;
} = {}): WhisperAvailability {
  const root = options.root ? path.resolve(options.root) : whisperRoot();
  const binaryPath = whisperBinaryPath(root, options.platform);
  let binaryFound = false;
  try {
    binaryFound = fs.existsSync(binaryPath) && fs.statSync(binaryPath).isFile();
  } catch {
    binaryFound = false;
  }
  const { selectedModel, modelPath, models } = resolveWhisperModel(options.preferredModel, root);
  const modelFound = Boolean(modelPath && fs.existsSync(modelPath));
  const available = binaryFound && modelFound;
  const reason: WhisperAvailability['reason'] = available
    ? undefined
    : !binaryFound && !modelFound
      ? 'missing-both'
      : !binaryFound
        ? 'missing-binary'
        : 'missing-model';

  return {
    available,
    binaryFound,
    modelFound,
    root,
    binaryPath,
    selectedModel,
    modelPath: modelFound ? modelPath : null,
    models,
    ...(reason ? { reason } : {}),
  };
}
