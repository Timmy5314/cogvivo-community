/**
 * The player's face, as the games see it.
 *
 * MediaPipe Face Landmarker gives 478 landmarks (0-1, relative to the camera image) and 52 blendshapes (0-1: how open
 * the mouth is, how high the eyebrows are, ...). `faceFromLandmarks()` turns that into screen pixels of the play area:
 * scaled like CSS `object-fit: cover` and mirrored like a selfie, so a point on the face lines up with what the player
 * sees of themselves. Nothing leaves the device: detection runs completely in the browser.
 */

export type XY = { x: number; y: number };

/** The face in play-area pixels (already mirrored) plus the blendshapes. */
export type Face = {
	/** landmark `i` (0-477, see the MediaPipe face mesh map) in play-area pixels */
	point: (i: number) => XY;
	/** center of the mouth (between the lips) */
	mouth: XY;
	/** distance between the mouth corners */
	mouthWidth: number;
	/** cheek to cheek */
	width: number;
	/** forehead to chin */
	height: number;
	/** tilt in radians: positive = the right side of the screen is lower */
	tilt: number;
	/** top of the forehead */
	top: XY;
	chin: XY;
	/** blendshape scores by name, 0-1 (for example `jawOpen`, `browInnerUp`, `eyeBlinkLeft`) */
	blendshapes: Record<string, number>;
};

type Landmark = { x: number; y: number; z: number };
type Blendshape = { categoryName: string; score: number };
/** The part of a MediaPipe FaceLandmarkerResult that the games use. */
export type FaceResult = { faceLandmarks?: Landmark[][]; faceBlendshapes?: { categories: Blendshape[] }[] };

// MediaPipe face mesh landmark numbers
const UPPER_LIP = 13;
const LOWER_LIP = 14;
const MOUTH_LEFT = 61;
const MOUTH_RIGHT = 291;
const EYE_OUTER_LEFT = 33;
const EYE_OUTER_RIGHT = 263;
const FOREHEAD = 10;
const CHIN = 152;
const CHEEK_LEFT = 234;
const CHEEK_RIGHT = 454;

/**
 * Converts a detection result to a Face in a play area of W x H pixels that shows a video of vw x vh pixels with
 * `object-fit: cover`, mirrored. Returns null when there is no face in the result.
 */
export function faceFromLandmarks(result: FaceResult, vw: number, vh: number, W: number, H: number): Face | null {
	const pts = result.faceLandmarks?.[0];
	if (!pts) return null;
	const s = Math.max(W / vw, H / vh);
	const dx = (W - vw * s) / 2;
	const dy = (H - vh * s) / 2;
	const point = (i: number) => ({ x: W - (dx + pts[i].x * vw * s), y: dy + pts[i].y * vh * s });
	const blendshapes: Record<string, number> = {};
	for (const c of result.faceBlendshapes?.[0]?.categories ?? []) blendshapes[c.categoryName] = c.score;
	const a = point(UPPER_LIP), b = point(LOWER_LIP), l = point(MOUTH_LEFT), r = point(MOUTH_RIGHT);
	const eyeL = point(EYE_OUTER_LEFT), eyeR = point(EYE_OUTER_RIGHT);
	// left and right on the screen (mirroring swaps them)
	const [sl, sr] = eyeL.x < eyeR.x ? [eyeL, eyeR] : [eyeR, eyeL];
	const top = point(FOREHEAD), chin = point(CHIN);
	return {
		point,
		mouth: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
		mouthWidth: Math.hypot(l.x - r.x, l.y - r.y),
		width: Math.hypot(point(CHEEK_LEFT).x - point(CHEEK_RIGHT).x, point(CHEEK_LEFT).y - point(CHEEK_RIGHT).y),
		height: Math.hypot(top.x - chin.x, top.y - chin.y),
		tilt: Math.atan2(sr.y - sl.y, sr.x - sl.x),
		top,
		chin,
		blendshapes
	};
}

/** The average of one or more blendshapes (missing ones count as 0). */
export const blend = (bs: Record<string, number>, ...names: string[]) => names.reduce((s, n) => s + (bs[n] ?? 0), 0) / names.length;
