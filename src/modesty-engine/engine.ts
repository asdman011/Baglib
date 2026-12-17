/**
 * Modesty engine page (KEY-624). Runs in one hidden BagLib window served from baglib-modesty://-/ and loads
 * LiteRT and HaramBlur 0.6.14's models once. Main calls `window.modestyCheck(jobUrl, settings)` with the address of
 * a picture it holds, and gets back the boxes to blur.
 */
import { Tensor, isWebGPUSupported, loadAndCompile, loadLiteRt, type CompiledModel } from '@litertjs/core';
import {
  MODESTY_MODELS, decodeDetections, letterbox, normalizeModestySettings, nsfwVerdict, objectScoreThreshold, padBox,
  rgbaToInput, toPicture, wantedClass, type ModestyDetectorModel, type ModestyResult,
} from '../shared/modesty';

type Accel = 'webgpu' | 'wasm';
const BASE = 'baglib-modesty://-/';
let accelerator: Accel = 'wasm';
let ready: Promise<void> | null = null;
const detectors = new Map<ModestyDetectorModel, Promise<CompiledModel>>();
let nsfwModel: Promise<CompiledModel> | null = null;

const compile = (file: string) => loadAndCompile(`${BASE}models/${file}`, { accelerator });

async function start(): Promise<void> {
  await loadLiteRt(`${BASE}wasm/`);
  accelerator = await Promise.resolve(isWebGPUSupported()).catch(() => false) ? 'webgpu' : 'wasm';
  if (accelerator === 'webgpu') {
    try { await compile(MODESTY_MODELS.small.file).then(m => m.delete()); } catch (error) {
      console.warn('[modesty] WebGPU unavailable, using WASM', error);
      accelerator = 'wasm';
    }
  }
}

const detector = (model: ModestyDetectorModel) => {
  // HaramBlur runs the small model on the CPU (WASM) backend.
  const key = accelerator === 'wasm' ? 'small' : model;
  let found = detectors.get(key);
  if (!found) { found = compile(MODESTY_MODELS[key].file); detectors.set(key, found); found.catch(() => detectors.delete(key)); }
  return { key, model: found };
};

async function run(model: CompiledModel, input: Float32Array, size: number): Promise<Float32Array> {
  let tensor = new Tensor(input, [1, size, size, 3]);
  if (accelerator === 'webgpu') { const moved = await tensor.moveTo('webgpu'); tensor = moved; }
  const outputs = await model.run(tensor);
  tensor.delete();
  try {
    const out = await outputs[0].moveTo('wasm');
    const data = new Float32Array(out.toTypedArray() as Float32Array);
    out.delete();
    return data;
  } finally { for (const t of outputs) if (!t.deleted) t.delete(); }
}

function pixels(bitmap: ImageBitmap, size: number) {
  const box = letterbox(bitmap.width, bitmap.height, size);
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, box.padX, box.padY, box.width, box.height);
  return { box, input: rgbaToInput(ctx.getImageData(0, 0, size, size).data, size, box) };
}

async function check(url: string, rawSettings: unknown, video = false): Promise<ModestyResult> {
  const t0 = performance.now();
  const settings = normalizeModestySettings(rawSettings);
  ready ??= start();
  await ready;
  const response = await fetch(url);
  if (!response.ok) throw Error(`picture ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob());
  const { width, height } = bitmap;
  try {
    if (settings.nudity) {
      nsfwModel ??= compile(MODESTY_MODELS.nsfw.file);
      const { input } = pixels(bitmap, MODESTY_MODELS.nsfw.size);
      const probabilities = await run(await nsfwModel, input, MODESTY_MODELS.nsfw.size);
      if (nsfwVerdict(probabilities, settings.strictness, video)) return { verdict: 'nsfw', width, height, boxes: [], ms: performance.now() - t0 };
    }
    if (!settings.blurFemale && !settings.blurMale) return { verdict: 'clear', width, height, boxes: [], ms: performance.now() - t0 };
    const { key, model } = detector(settings.model);
    const size = MODESTY_MODELS[key].size;
    const { box, input } = pixels(bitmap, size);
    const found = decodeDetections(await run(await model, input, size), objectScoreThreshold(settings.strictness))
      .filter(d => wantedClass(d.cls, settings.blurFemale, settings.blurMale));
    const boxes = toPicture(found, box, width, height).map(d => padBox(d, width, height));
    return { verdict: boxes.length ? 'face' : 'clear', width, height, boxes, ms: performance.now() - t0 };
  } finally { bitmap.close(); }
}

/**
 * KEY-731: the first run of a model on the graphics card builds its programs (about 12 s on a fresh profile, 3-7 s
 * later), and the first video frame waited behind it. Warming runs each model once on a blank picture instead.
 */
const warmedRuns = new WeakSet<CompiledModel>();
async function firstRun(model: CompiledModel, size: number): Promise<void> {
  if (warmedRuns.has(model)) return;
  await run(model, new Float32Array(size * size * 3), size);
  warmedRuns.add(model);
}

declare global { interface Window { modestyCheck: typeof check; modestyInfo: () => { accelerator: Accel }; modestyWarm: (settings: unknown) => Promise<boolean> } }
window.modestyCheck = (url, settings, video) => check(url, settings, video).catch((error: unknown): ModestyResult => {
  ready = ready && accelerator ? ready : null;
  return { verdict: 'error', width: 0, height: 0, boxes: [], error: error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 300) : String(error) };
});
window.modestyInfo = () => ({ accelerator });
/**
 * KEY-650: load LiteRT and the models the settings use before the first picture arrives. Loading them took about
 * 9 s, and the first page stayed covered all that time.
 */
window.modestyWarm = async (rawSettings) => {
  const settings = normalizeModestySettings(rawSettings);
  try {
    ready ??= start();
    await ready;
    if (settings.nudity) await firstRun(await (nsfwModel ??= compile(MODESTY_MODELS.nsfw.file)), MODESTY_MODELS.nsfw.size);
    if (settings.blurFemale || settings.blurMale) { const { key, model } = detector(settings.model); await firstRun(await model, MODESTY_MODELS[key].size); }
    return true;
  } catch { ready = null; return false; }
};
