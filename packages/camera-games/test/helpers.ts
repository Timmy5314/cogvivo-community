import type { Face } from '../src/index.js';

/**
 * A scripted face for tests: it moves around, opens its mouth, raises its eyebrows, puffs its cheeks and blinks in a
 * fixed rhythm, and disappears for a moment (like a player leaving the picture).
 */
export function scriptedFace(t: number, W: number, H: number, style: 'busy' | 'still' = 'busy'): Face | null {
	if (t > 5000 && t < 5500) return null;
	const move = style === 'still' ? 0.03 : 1;
	const cx = W * (0.5 + 0.25 * move * Math.sin(t / 900));
	const cy = H * (0.45 + 0.1 * move * Math.sin(t / 1300));
	const width = Math.min(W, H) * 0.4;
	const wave = (period: number, phase = 0) => Math.max(0, Math.min(1, 0.5 + 0.8 * Math.sin(t / period + phase)));
	const point = (i: number) => ({ x: cx + Math.cos(i) * width * 0.4, y: cy + Math.sin(i) * width * 0.5 });
	return {
		point,
		mouth: { x: cx, y: cy + width * 0.35 },
		mouthWidth: width * 0.4,
		width,
		height: width * 1.3,
		tilt: 0.4 * move * Math.sin(t / 700),
		top: { x: cx, y: cy - width * 0.65 },
		chin: { x: cx, y: cy + width * 0.65 },
		blendshapes: {
			jawOpen: wave(400),
			browInnerUp: wave(800, 1),
			browOuterUpLeft: wave(800, 1),
			browOuterUpRight: wave(800, 1),
			cheekPuff: wave(600, 2),
			mouthPucker: wave(900, 3),
			mouthSmileLeft: wave(1100, 4),
			mouthSmileRight: wave(1100, 4),
			eyeBlinkLeft: style === 'still' ? 0.05 : wave(1500, 5),
			eyeBlinkRight: style === 'still' ? 0.05 : wave(1500, 5)
		}
	};
}
