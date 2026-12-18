/**
 * The front camera and the face model, shared by every camera game.
 *
 * One front camera and one MediaPipe Face Landmarker (with blendshapes: mouth open, eyebrows, cheeks, blinking) for
 * the whole visit. A live duel turns them on during the countdown, so the game runs from the first millisecond and
 * nobody loses time to loading. Detection runs completely in the browser; no image is sent anywhere.
 *
 * Robustness, learned on real phones:
 * - The model first tries the GPU. Some phones lose their WebGL context after a while and then fail on every frame;
 *   after three errors in a row the host calls `switchToCpu()`, and this device starts on the CPU from then on.
 * - The very first detection of a new model sets up the engine and can freeze a slow phone for seconds. The model is
 *   therefore warmed up right after loading, and once more on the first real camera frame.
 */
import type { FaceResult } from './face.js';

export type Landmarker = {
	detectForVideo(source: HTMLVideoElement | HTMLCanvasElement, timestamp: number): FaceResult;
	close(): void;
};
type VisionModule = {
	FilesetResolver: { forVisionTasks(path: string): Promise<unknown> };
	FaceLandmarker: { createFromOptions(fileset: unknown, options: Record<string, unknown>): Promise<Landmarker> };
};

/** The MediaPipe version the defaults load from the CDN. */
export const MEDIAPIPE_VERSION = '1.2.0';

export type TrackerConfig = {
	/** URL of `vision_bundle.mjs` from @mediapipe/tasks-vision */
	visionBundle: string;
	/** folder with the MediaPipe wasm files */
	wasmBase: string;
	/** URL of `face_landmarker.task` */
	model: string;
	/** localStorage key that remembers "this device needs the CPU" */
	cpuStorageKey: string;
};

const defaults = (): TrackerConfig => ({
	visionBundle: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`,
	wasmBase: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`,
	model: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
	cpuStorageKey: 'camera-games-cpu'
});
let configure: () => Partial<TrackerConfig> = () => ({});
const config = (): TrackerConfig => ({ ...defaults(), ...configure() });

/**
 * Where the model and MediaPipe files come from. By default they load from the jsDelivr CDN and Google's model
 * storage; an app can host them itself. Pass a function when the values depend on `location`.
 */
export function configureTracker(c: Partial<TrackerConfig> | (() => Partial<TrackerConfig>)) {
	configure = typeof c === 'function' ? c : () => c;
}

/** Diagnostics: which way the model went and what went wrong (numbers and messages only, never images). */
export const trackerStatus: { delegate?: string; gpuError?: string; error?: string; loadMs?: number; recoveries?: number } = {};

const cpuFirst = () => {
	try {
		return localStorage.getItem(config().cpuStorageKey) === '1';
	} catch {
		return false;
	}
};

let landmarkerLoading: Promise<Landmarker | null> | null = null;
let visionLoading: Promise<{ vision: VisionModule; fileset: unknown }> | null = null;
let visionAttempts = 0;
const loadVision = () =>
	(visionLoading ??= (async () => {
		const c = config();
		// A failed import() of a URL can stay failed for as long as the page lives. A fragment makes the next try a new
		// module for the browser, while the server still gets the same request.
		const url = visionAttempts++ ? `${c.visionBundle}#retry${visionAttempts}` : c.visionBundle;
		const vision = (await import(/* @vite-ignore */ url)) as VisionModule;
		const fileset = await vision.FilesetResolver.forVisionTasks(c.wasmBase);
		return { vision, fileset };
	})().catch((e) => {
		visionLoading = null;
		throw e;
	}));
const options = (delegate: 'GPU' | 'CPU') => ({
	baseOptions: { modelAssetPath: config().model, delegate },
	runningMode: 'VIDEO',
	numFaces: 1,
	outputFaceBlendshapes: true,
	minFaceDetectionConfidence: 0.5,
	minFacePresenceConfidence: 0.5,
	minTrackingConfidence: 0.5
});

/** Run one detection so the engine is set up before the game starts (on an empty square, or on a camera frame). */
function warmUp(l: Landmarker, source?: HTMLVideoElement) {
	try {
		const c = document.createElement('canvas');
		if (source?.videoWidth) {
			const s = Math.min(1, 480 / source.videoWidth);
			c.width = Math.round(source.videoWidth * s);
			c.height = Math.round(source.videoHeight * s);
			c.getContext('2d')!.drawImage(source, 0, 0, c.width, c.height);
		} else {
			c.width = c.height = 64;
			const g = c.getContext('2d')!;
			g.fillStyle = '#888';
			g.fillRect(0, 0, 64, 64);
		}
		l.detectForVideo(c, performance.now());
	} catch {
		/* warming up is optional */
	}
}

function loadLandmarker(): Promise<Landmarker | null> {
	return (landmarkerLoading ??= (async () => {
		try {
			const { vision, fileset } = await loadVision();
			const t0 = performance.now();
			const l = cpuFirst()
				? await vision.FaceLandmarker.createFromOptions(fileset, options('CPU')).then((x) => ((trackerStatus.delegate = 'CPU (remembered)'), x))
				: await vision.FaceLandmarker.createFromOptions(fileset, options('GPU'))
						.then((x) => ((trackerStatus.delegate = 'GPU'), x))
						.catch((e) => {
							trackerStatus.gpuError = String(e).slice(0, 200);
							return vision.FaceLandmarker.createFromOptions(fileset, options('CPU')).then((x) => ((trackerStatus.delegate = 'CPU'), x));
						});
			trackerStatus.loadMs = Math.round(performance.now() - t0);
			warmUp(l);
			return l;
		} catch (e) {
			trackerStatus.error = String(e).slice(0, 200);
			landmarkerLoading = null;
			return null;
		}
	})());
}

/** The model got stuck (repeated errors): load a new one on the CPU, and remember that for this device. */
let recovering: Promise<Landmarker | null> | null = null;
export function switchToCpu(old: Landmarker): Promise<Landmarker | null> {
	return (recovering ??= (async () => {
		try {
			localStorage.setItem(config().cpuStorageKey, '1');
		} catch {
			/* no storage */
		}
		try {
			old.close();
		} catch {
			/* already broken */
		}
		try {
			const { vision, fileset } = await loadVision();
			const l = await vision.FaceLandmarker.createFromOptions(fileset, options('CPU'));
			warmUp(l);
			trackerStatus.delegate = 'CPU (after errors)';
			trackerStatus.recoveries = (trackerStatus.recoveries ?? 0) + 1;
			landmarkerLoading = Promise.resolve(l);
			return l;
		} catch (e) {
			trackerStatus.error = String(e).slice(0, 200);
			return null;
		} finally {
			recovering = null;
		}
	})());
}

/** A running camera with a loaded model. `landmarker` can be replaced after a switch to the CPU. */
export type FaceCamera = { video: HTMLVideoElement; landmarker: Landmarker };
let cameraLoading: Promise<FaceCamera | null> | null = null;
let previewLoading: Promise<HTMLVideoElement | null> | null = null;
let stream: MediaStream | null = null;
let video: HTMLVideoElement | null = null;
// Counts every stopFaceCamera(). When the camera arrives after a stop (the player left while the phone was still
// asking for permission or starting the camera), it is turned off right away; otherwise the camera light stayed on.
let generation = 0;

/** Only the camera image (without the model): the player sees themselves right away, also while the model loads. null: no camera. */
export function cameraPreview(): Promise<HTMLVideoElement | null> {
	const mine = generation;
	return (previewLoading ??= (async () => {
		try {
			const s = await navigator.mediaDevices.getUserMedia({
				video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
				audio: false
			});
			if (mine !== generation) {
				s.getTracks().forEach((t) => t.stop());
				return null;
			}
			stream = s;
			const v = document.createElement('video');
			v.muted = true;
			v.playsInline = true;
			v.autoplay = true;
			v.srcObject = s;
			video = v;
			await v.play().catch(() => {});
			if (mine !== generation) return null; // stopped while starting: stopFaceCamera() already cleaned up
			return v;
		} catch {
			return null;
		}
	})());
}

/** Start loading the model (several MB) as soon as a player picks a camera game, not only when the duel begins. */
export function preloadFaceModel() {
	void loadLandmarker();
}

/**
 * Turn on the front camera and the model, together (once; after that it resolves immediately). null: no camera or no
 * model. When the camera picture is there (`cameraPreview()` gave a video) and this still returns null, the model
 * failed to load: call it again to retry, the camera stays on.
 */
export function startFaceCamera(): Promise<FaceCamera | null> {
	const mine = generation;
	return (cameraLoading ??= (async () => {
		try {
			const [v, landmarker] = await Promise.all([cameraPreview(), loadLandmarker()]);
			// stopped in the meantime: turn nothing on (and do not turn off the camera of a later start)
			if (mine !== generation) return null;
			if (!v) throw new Error('camera');
			// No model (it failed to load): the camera stays on for the picture and the recording; the next start tries
			// the model again.
			if (!landmarker) {
				cameraLoading = null;
				return null;
			}
			// warm up once more on the real picture (with a face), as soon as there is a frame
			if (v.readyState >= 2) warmUp(landmarker, v);
			else v.addEventListener('loadeddata', () => warmUp(landmarker, v), { once: true });
			return { video: v, landmarker };
		} catch {
			stopFaceCamera();
			return null;
		}
	})());
}

/** Camera off (after the game, or when the player leaves). */
export function stopFaceCamera() {
	generation++;
	stream?.getTracks().forEach((t) => t.stop());
	stream = null;
	video?.remove();
	video = null;
	cameraLoading = null;
	previewLoading = null;
}

/** Is there a camera and may we use it? Asks permission and turns it off again right away. */
export async function cameraAllowed(): Promise<boolean> {
	try {
		const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
		s.getTracks().forEach((t) => t.stop());
		return true;
	} catch {
		return false;
	}
}
