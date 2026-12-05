import { FaceGame, DEFAULT_DURATION } from '../game.js';
import type { Face, XY } from '../face.js';
import { COLLISION_COOLDOWN } from './shared.js';

/**
 * A wall across the whole width with one opening: `gapX` is the middle of the opening and `gapWidth` its width (both
 * 0-1 of the screen width); `fallTime` is how long it takes to fall from above the screen to below it (ms).
 */
type Wall = { t: number; gapX: number; gapWidth: number; fallTime: number; passed: boolean; hit: boolean };

/**
 * Head steering: walls with one opening fall down the screen. Steer the ball near the bottom through the openings by
 * moving your head sideways and by tilting it (both count, because people naturally do a bit of both). Every wall
 * passed cleanly is a point.
 *
 * The first 1.5 s measure where your nose is (that depends on how you hold the phone): that becomes the middle. The
 * steering signal is smoothed so the ball does not jitter from frame to frame. The first wall leaves the middle open;
 * after that the opening gets narrower (0.31 to 0.22 of the width) and jumps at most 0.5 of the width sideways. A
 * collision only costs that wall: the ball blinks for a moment and play continues until the time is up.
 */
export class SteerGame extends FaceGame {
	private x = 0;
	private walls: Wall[] = [];
	private lastHit = -1e9;
	/** where the last collision happened (for the explosion) */
	private crashAt: XY | null = null;
	/** when the face was last seen */
	private lastSeen = -1e9;
	/** nose positions measured during the first 1.5 s */
	private noseSamples: number[] = [];
	/** the nose position that counts as the middle (the median of the samples) */
	private center: number | null = null;
	private steerSmooth = 0;
	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		this.x = W / 2;
		let t = 2000;
		let previous = 0.5;
		while (t < DEFAULT_DURATION) {
			const progress = t / DEFAULT_DURATION;
			const first = !this.walls.length;
			const width = first ? 0.4 : 0.31 - progress * 0.09;
			const x = first ? 0.5 : Math.max(width / 2 + 0.04, Math.min(1 - width / 2 - 0.04, previous + (this.rand() * 2 - 1) * 0.5));
			previous = x;
			this.walls.push({ t, gapX: x, gapWidth: width, fallTime: 2000 - progress * 600, passed: false, hit: false });
			t += Math.round(1050 - progress * 300);
		}
	}
	hint() {
		return 'steer';
	}
	private wallY(wall: Wall, t: number) {
		const wallHeight = this.unit * 0.07;
		return -wallHeight + ((t - wall.t) / wall.fallTime) * (this.H + wallHeight * 2);
	}
	/** -1 (left) to 1 (right): moving the head sideways and tilting it both count */
	private steering(face: Face) {
		const nose = face.point(1);
		const middle = this.center ?? (this.noseSamples.length ? this.noseSamples.reduce((a, b) => a + b, 0) / this.noseSamples.length : this.W / 2);
		return Math.max(-1, Math.min(1, (nose.x - middle) / (this.W * 0.22) + face.tilt / 0.35));
	}
	step(t: number, dt: number, face: Face | null) {
		if (face) {
			this.lastSeen = t;
			if (t < 1500) this.noseSamples.push(face.point(1).x);
			else if (this.center === null && this.noseSamples.length) this.center = [...this.noseSamples].sort((a, b) => a - b)[Math.floor(this.noseSamples.length / 2)];
			this.steerSmooth += (this.steering(face) - this.steerSmooth) * Math.min(1, dt / 70);
		}
		const target = face ? this.W / 2 + this.steerSmooth * this.W * 0.42 : this.x;
		this.x += (target - this.x) * Math.min(1, dt / 60);
		const r = this.unit * 0.05;
		const ballY = this.H * 0.8;
		const wallHeight = this.unit * 0.07;
		for (const wall of this.walls) {
			if (t < wall.t || wall.passed) continue;
			const y = this.wallY(wall, t);
			if (!wall.hit) {
				// does the ball touch the wall left or right of the opening?
				const left = (wall.gapX - wall.gapWidth / 2) * this.W;
				const right = (wall.gapX + wall.gapWidth / 2) * this.W;
				const cy = Math.max(y, Math.min(ballY, y + wallHeight));
				const cxLeft = Math.min(this.x, left);
				const cxRight = Math.max(this.x, right);
				if (Math.hypot(this.x - cxLeft, ballY - cy) < r || Math.hypot(this.x - cxRight, ballY - cy) < r) {
					// hit: this wall does not count; right after a collision the ball blinks and no new one starts
					wall.hit = true;
					if (t - this.lastHit > COLLISION_COOLDOWN) {
						this.lastHit = t;
						this.crashAt = { x: this.x, y: ballY };
					}
				}
			}
			if (y > ballY + r) {
				wall.passed = true;
				// without a face in view the ball stands still, so the wall does not count (otherwise you could score
				// with the camera covered)
				if (!wall.hit && t - this.lastSeen < 600) this.score(t, this.x, ballY - this.unit * 0.1);
			}
		}
	}
	draw(c: CanvasRenderingContext2D, t: number) {
		const wallHeight = this.unit * 0.07;
		for (const wall of this.walls) {
			if (t < wall.t || t > wall.t + wall.fallTime) continue;
			const y = this.wallY(wall, t);
			// the wall left and right of the opening (extending just past the screen edge, so no gap shows at the edge)
			const left = (wall.gapX - wall.gapWidth / 2) * this.W;
			const right = (wall.gapX + wall.gapWidth / 2) * this.W;
			const [color, dark] = wall.hit ? ['#9aa0aa', '#4b5059'] : ['#ff6b81', '#a3122f'];
			if (left > 0) this.block(c, -12, y, left + 12, wallHeight, color, dark);
			if (right < this.W) this.block(c, right, y, this.W - right + 12, wallHeight, color, dark);
		}
		const ballY = this.H * 0.8;
		const sinceHit = t - this.lastHit;
		if (this.crashAt && sinceHit < 450) this.emoji(c, '💥', this.crashAt.x, this.crashAt.y, this.unit * (0.1 + (sinceHit / 450) * 0.06));
		if (sinceHit >= COLLISION_COOLDOWN || Math.floor(sinceHit / 110) % 2 === 1) this.ball(c, this.x, ballY, this.unit * 0.05, '#4da3ff');
		this.drawEffects(c, t);
	}
}
