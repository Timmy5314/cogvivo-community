import { FaceGame, DEFAULT_DURATION } from '../game.js';
import { blend, type Face } from '../face.js';

/** An emoji to copy and the test whether the blendshapes show that expression. */
type Target = { emoji: string; matches: (bs: Record<string, number>) => boolean };
const TARGETS: Target[] = [
	{ emoji: '😮', matches: (bs) => (bs.jawOpen ?? 0) > 0.5 },
	{ emoji: '😁', matches: (bs) => blend(bs, 'mouthSmileLeft', 'mouthSmileRight') > 0.65 },
	{ emoji: '😉', matches: (bs) => Math.abs((bs.eyeBlinkLeft ?? 0) - (bs.eyeBlinkRight ?? 0)) > 0.4 && Math.max(bs.eyeBlinkLeft ?? 0, bs.eyeBlinkRight ?? 0) > 0.55 },
	{ emoji: '😗', matches: (bs) => (bs.mouthPucker ?? 0) > 0.55 },
	{ emoji: '🤨', matches: (bs) => Math.max(bs.browInnerUp ?? 0, blend(bs, 'browOuterUpLeft', 'browOuterUpRight')) > 0.45 },
	{ emoji: '😠', matches: (bs) => blend(bs, 'browDownLeft', 'browDownRight') > 0.38 },
	{ emoji: '😌', matches: (bs) => (bs.eyeBlinkLeft ?? 0) > 0.6 && (bs.eyeBlinkRight ?? 0) > 0.6 && blend(bs, 'mouthSmileLeft', 'mouthSmileRight') > 0.25 },
	{ emoji: '😲', matches: (bs) => (bs.jawOpen ?? 0) > 0.35 && (bs.browInnerUp ?? 0) > 0.3 }
];
/** how long each emoji is shown (ms) */
const SLOT_DURATION = 3000;
/** how long the expression must be held to count (ms) */
const HOLD_TIME = 600;

/**
 * Copy the emoji: every 3 s a new face emoji appears at the top. Make that expression and hold it for 0.6 s to score
 * a point. The same emoji never appears twice in a row.
 */
export class EmojiGame extends FaceGame {
	private sequence: Target[] = [];
	/** since when the current expression has been held */
	private holdingSince: number | null = null;
	/** the slots that were already scored */
	private completed = new Set<number>();
	/** slot for which holdingSince currently applies */
	private holdingSlot = -1;
	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		let previous = -1;
		for (let i = 0; i < DEFAULT_DURATION / SLOT_DURATION; i++) {
			let k = Math.floor(this.rand() * TARGETS.length);
			if (k === previous) k = (k + 1) % TARGETS.length;
			previous = k;
			this.sequence.push(TARGETS[k]);
		}
	}
	hint() {
		return 'emoji';
	}
	step(t: number, _dt: number, face: Face | null) {
		const i = Math.floor(t / SLOT_DURATION);
		if (i !== this.holdingSlot) {
			this.holdingSlot = i;
			this.holdingSince = null;
		}
		if (i >= this.sequence.length || this.completed.has(i)) return;
		if (face && this.sequence[i].matches(face.blendshapes)) {
			this.holdingSince ??= t;
			if (t - this.holdingSince >= HOLD_TIME) {
				this.completed.add(i);
				this.holdingSince = null;
				this.score(t, this.W / 2, this.H * 0.28, '✓ +1', '#2ec4b6');
			}
		} else this.holdingSince = null;
	}
	draw(c: CanvasRenderingContext2D, t: number) {
		const i = Math.floor(t / SLOT_DURATION);
		if (i < this.sequence.length) {
			const p = (t % SLOT_DURATION) / SLOT_DURATION;
			const x = this.W / 2;
			const y = this.H * 0.26;
			const r = this.unit * 0.13;
			// a dark disc with a ring that runs out as the slot's time passes
			c.save();
			c.beginPath();
			c.arc(x, y, r * 1.18, 0, Math.PI * 2);
			c.fillStyle = 'rgba(0,0,0,0.35)';
			c.fill();
			c.beginPath();
			c.arc(x, y, r * 1.18, -Math.PI / 2, -Math.PI / 2 + (1 - p) * Math.PI * 2);
			c.lineWidth = this.unit * 0.014;
			c.strokeStyle = this.completed.has(i) ? '#2ec4b6' : '#ffc83d';
			c.stroke();
			c.restore();
			const bounce = this.completed.has(i) ? 1 + Math.sin(Math.min(1, (t % SLOT_DURATION) / 200) * Math.PI) * 0.08 : 1;
			this.emoji(c, this.sequence[i].emoji, x, y, r * 1.5 * bounce);
			// progress bar while the expression is being held
			if (this.holdingSince !== null) {
				const v = Math.min(1, (t - this.holdingSince) / HOLD_TIME);
				c.fillStyle = '#2ec4b6';
				c.beginPath();
				c.roundRect(x - r, y + r * 1.4, r * 2 * v, this.unit * 0.02, this.unit * 0.01);
				c.fill();
			}
		}
		this.drawEffects(c, t);
	}
}
