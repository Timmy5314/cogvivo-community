/**
 * Reading the face from the camera, frame by frame, without making the game stutter.
 *
 * - Detection runs on a small copy of the frame (at most 480 px wide). Detecting straight from the video found no
 *   face at all on some computers when the model ran on the CPU; via a canvas it works everywhere.
 * - Finding a face can take 20-40 ms on a phone. The game draws every frame, but detection runs at most as often as
 *   the device keeps up with: never sooner than 1.5 times the last detection time (and at least every 66 ms).
 * - Three errors in a row mean the model got stuck (usually the GPU on a phone): a new model is loaded on the CPU.
 */
import { faceFromLandmarks, type Face, type FaceResult } from './face.js';
import { switchToCpu, type FaceCamera } from './tracker.js';

export type DetectorStats = {
	/** detections run */
	calls: number;
	/** detections that found a face */
	faces: number;
	errors: number;
	lastError: string;
	/** frames skipped because the video had no new frame */
	skippedSameFrame: number;
	/** frames skipped because the video was not ready */
	skippedNotReady: number;
	/** performance.now() of the first detection with a face, or -1 */
	firstFaceAt: number;
	/** highest jawOpen score seen (tells whether the mouth is recognised) */
	maxJawOpen: number;
	/** camera resolution, e.g. "640x480" */
	video: string;
	/** average detection time in ms */
	detectMs: number;
};

export class FrameDetector {
	readonly stats: DetectorStats = { calls: 0, faces: 0, errors: 0, lastError: '', skippedSameFrame: 0, skippedNotReady: 0, firstFaceAt: -1, maxJawOpen: 0, video: '', detectMs: 0 };
	private canvas = document.createElement('canvas');
	private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
	private lastVideoTime = -1;
	private lastDetect = 0;
	private errorRun = 0;
	private recovering = false;

	constructor(readonly camera: FaceCamera) {}

	/** Detects on the newest camera frame. undefined = nothing new (no new frame, throttled, or an error). */
	detect(): FaceResult | undefined {
		const video = this.camera.video;
		if (video.readyState < 2 || !video.videoWidth) {
			this.stats.skippedNotReady++;
			return undefined;
		}
		if (video.currentTime === this.lastVideoTime) {
			this.stats.skippedSameFrame++;
			return undefined;
		}
		const now = performance.now();
		if (now - this.lastDetect < Math.min(66, this.stats.detectMs * 1.5)) return undefined;
		this.lastDetect = now;
		this.lastVideoTime = video.currentTime;
		try {
			const scale = Math.min(1, 480 / video.videoWidth);
			const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
			if (this.canvas.width !== w || this.canvas.height !== h) {
				this.canvas.width = w;
				this.canvas.height = h;
			}
			this.ctx.drawImage(video, 0, 0, w, h);
			this.stats.calls++;
			this.stats.video = `${video.videoWidth}x${video.videoHeight}`;
			// the model needs ever increasing timestamps; performance.now() keeps doing that, also after the warm-up
			const result = this.camera.landmarker.detectForVideo(this.canvas, now);
			this.stats.detectMs = this.stats.detectMs * 0.8 + (performance.now() - now) * 0.2;
			this.errorRun = 0;
			if (result.faceLandmarks?.[0]) {
				this.stats.faces++;
				if (this.stats.firstFaceAt < 0) this.stats.firstFaceAt = performance.now();
				const jaw = result.faceBlendshapes?.[0]?.categories?.find((c) => c.categoryName === 'jawOpen')?.score ?? 0;
				if (jaw > this.stats.maxJawOpen) this.stats.maxJawOpen = Math.round(jaw * 100) / 100;
			}
			return result;
		} catch (e) {
			this.stats.errors++;
			this.stats.lastError = String(e).slice(0, 160);
			if (++this.errorRun >= 3 && !this.recovering) {
				this.recovering = true;
				const camera = this.camera;
				void switchToCpu(camera.landmarker).then((l) => {
					if (l) camera.landmarker = l;
					this.errorRun = 0;
					this.recovering = false;
				});
			}
			return undefined;
		}
	}
}

/** Without a new reading for this long (ms) the last face no longer counts: the camera froze or the page was hidden. */
export const FACE_MAX_AGE = 500;

/**
 * Gives the Face for a play area of W x H pixels, every frame. Between detections it keeps returning the last face,
 * so the game can step and draw at full frame rate. But only for half a second: when the camera stops giving
 * pictures (the page is in the background, the camera froze) nobody knows where the face is or whether the eyes are
 * open, so the reader says "no face". Otherwise a player could cover the camera or leave and keep the last face.
 */
export class FaceReader {
	readonly detector: FrameDetector;
	private face: Face | null = null;
	private readAt = -Infinity;
	constructor(camera: FaceCamera) {
		this.detector = new FrameDetector(camera);
	}
	/** `now` is performance.now(); only tests pass their own clock. */
	read(W: number, H: number, now = performance.now()): Face | null {
		const result = this.detector.detect();
		if (result === undefined) {
			if (now - this.readAt > FACE_MAX_AGE) this.face = null;
			return this.face;
		}
		this.readAt = now;
		const v = this.detector.camera.video;
		this.face = faceFromLandmarks(result, v.videoWidth, v.videoHeight, W, H);
		return this.face;
	}
}

export type EyeReading = { face: boolean; closed: number; t: number };

/**
 * How closed the eyes are (0 = open, 1 = closed, the average of left and right), for games you stop by closing your
 * eyes. Returns null when there is no new reading.
 */
export function createEyeReader(camera: FaceCamera) {
	const detector = new FrameDetector(camera);
	return (now: number): EyeReading | null => {
		const result = detector.detect();
		if (result === undefined) return null;
		const bs = result.faceBlendshapes?.[0]?.categories;
		if (!result.faceLandmarks?.[0] || !bs) return { face: false, closed: 0, t: now };
		const score = (n: string) => bs.find((c) => c.categoryName === n)?.score ?? 0;
		return { face: true, closed: (score('eyeBlinkLeft') + score('eyeBlinkRight')) / 2, t: now };
	};
}
