import { FaceGame, DEFAULT_DURATION } from '../game.js';
import { blend, type Face } from '../face.js';
import { CALIBRATION_TIME, COLLISION_COOLDOWN } from './shared.js';

/** A pair of posts with a gap; `gapCenter` is the middle of the gap (0-1 of the height). */
type Gate = { t: number; gapCenter: number; passed: boolean; hit: boolean };

/**
 * Eyebrow kite: a little bird flies through the gaps between green posts. Raise your eyebrows to fly up, relax them
 * to sink. Every gap passed cleanly is a point.
 *
 * The first 1.5 s measure your resting eyebrow level. The top and bottom of the screen are not walls you crash into
 * (the bird just stays there), and hitting a post only costs that gap: the bird is dizzy for a moment and keeps
 * flying until the time is up.
 */
export class KiteGame extends FaceGame {
	private y = 0;
	private vy = 0;
	private baseline: number[] = [];
	/** the resting eyebrow level measured during calibration */
	private browRest = 0.15;
	private rising = false;
	private gates: Gate[] = [];
	private lastHit = -1e9;
	private browSmooth = 0;
	/** when the face was last seen */
	private lastSeen = -1e9;
	/** the resting eyebrow level and the highest raise above it, for the host to read after the game */
	calibration: { zero: number; peak: number } = { zero: 0, peak: 0 };
	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		this.y = H * 0.45;
		for (let t = 2600; t < DEFAULT_DURATION; t += 1600) this.gates.push({ t, gapCenter: 0.28 + this.rand() * 0.44, passed: false, hit: false });
	}
	hint(t: number) {
		return t < CALIBRATION_TIME ? 'calibrate' : 'kite';
	}
	private gateX(gate: Gate, t: number) {
		const postWidth = this.unit * 0.16;
		return this.W + postWidth - ((t - gate.t) / 3400) * (this.W + postWidth * 2);
	}
	step(t: number, dt: number, face: Face | null) {
		const brow = face ? Math.max(blend(face.blendshapes, 'browInnerUp'), blend(face.blendshapes, 'browOuterUpLeft', 'browOuterUpRight')) : 0;
		if (t < CALIBRATION_TIME) {
			if (face) {
				this.baseline.push(brow);
				this.smoothBrow(brow, dt);
			}
			this.y = this.H * 0.45;
			return;
		}
		if (this.baseline.length) {
			// capped at 0.3: a player who starts with raised eyebrows would otherwise set the resting level too high
			this.browRest = Math.min(0.3, this.baseline.reduce((a, b) => a + b, 0) / this.baseline.length);
			this.baseline = [];
		}
		// the signal is smoothed, and rising uses separate on and off thresholds so it does not flicker around one value
		if (face) {
			this.smoothBrow(brow, dt);
			this.lastSeen = t;
		}
		const raised = this.browSmooth - this.browRest;
		this.calibration = { zero: this.browRest, peak: Math.max(this.calibration.peak, raised) };
		const s = dt / 1000;
		// Gentle rising and sinking, so the detection lag does not make the bird overshoot. No face = no rising.
		if (!face) this.rising = false;
		else if (this.rising ? raised < 0.06 : raised > 0.12) this.rising = !this.rising;
		this.vy += (this.rising ? -this.H * 1.4 : this.H * 0.8) * s;
		this.vy = Math.max(-this.H * 0.45, Math.min(this.H * 0.55, this.vy));
		this.y += this.vy * s;
		const x = this.W * 0.28;
		const r = this.unit * 0.045;
		const postWidth = this.unit * 0.16;
		// top and bottom edge: the bird simply stays there
		if (this.y < r) {
			this.y = r;
			this.vy = Math.max(0, this.vy);
		} else if (this.y > this.H - r) {
			this.y = this.H - r;
			this.vy = Math.min(0, this.vy);
		}
		for (const gate of this.gates) {
			if (t < gate.t || gate.passed) continue;
			const px = this.gateX(gate, t);
			const gapHeight = this.H * 0.36;
			const gapTop = gate.gapCenter * this.H - gapHeight / 2;
			const gapBottom = gate.gapCenter * this.H + gapHeight / 2;
			if (!gate.hit && x + r > px && x - r < px + postWidth && (this.y - r < gapTop || this.y + r > gapBottom)) {
				// hit a post: this gap does not count, and the bird is dizzy for a moment
				gate.hit = true;
				if (t - this.lastHit > COLLISION_COOLDOWN) this.lastHit = t;
			}
			if (px + postWidth < x - r) {
				gate.passed = true;
				// without a face in view a gap does not count (otherwise you could score with the camera covered)
				if (!gate.hit && t - this.lastSeen < 600) this.score(t, x, this.y - this.unit * 0.08);
			}
		}
	}
	private smoothBrow(b: number, dt: number) {
		this.browSmooth += (b - this.browSmooth) * Math.min(1, dt / 45);
	}
	draw(c: CanvasRenderingContext2D, t: number) {
		const postWidth = this.unit * 0.16;
		for (const gate of this.gates) {
			if (t < gate.t) continue;
			const px = this.gateX(gate, t);
			if (px > this.W || px + postWidth < 0) continue;
			const gapHeight = this.H * 0.36;
			const gapTop = gate.gapCenter * this.H - gapHeight / 2;
			const gapBottom = gate.gapCenter * this.H + gapHeight / 2;
			this.block(c, px, -20, postWidth, gapTop + 20, '#58d26a', '#1f7a35');
			this.block(c, px, gapBottom, postWidth, this.H - gapBottom + 20, '#58d26a', '#1f7a35');
		}
		const x = this.W * 0.28;
		const lean = Math.max(-0.6, Math.min(0.6, this.vy / (this.H * 1.2)));
		const dizzy = t - this.lastHit < COLLISION_COOLDOWN;
		if (!dizzy || Math.floor((t - this.lastHit) / 110) % 2 === 1) this.emoji(c, dizzy ? '😵' : '🐤', x, this.y, this.unit * 0.1, lean);
		if (this.rising && !dizzy) this.emoji(c, '💨', x - this.unit * 0.07, this.y + this.unit * 0.05, this.unit * 0.05);
		this.drawEffects(c, t);
	}
}
