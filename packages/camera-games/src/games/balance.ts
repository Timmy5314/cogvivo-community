import { FaceGame, DEFAULT_DURATION } from '../game.js';
import type { Face, XY } from '../face.js';

const STACK_ITEMS = ['📦', '📚', '🍔', '🎂', '🧱', '🍉', '🥞', '🧀', '🍩', '🎁'];
/** a new item is added this often, also after the stack toppled (ms) */
const ADD_INTERVAL = 2300;
/** how far the stack may lean before it topples (rad) */
const TOPPLE_ANGLE = 0.7;
/** how long we measure how the player normally holds their head (ms) */
const REST_CALIBRATION_TIME = 1500;
/** how long the wind cloud is visible before the gust starts pushing (ms) */
const GUST_WARNING = 1000;
/** A gust of wind; `force` is signed: positive pushes to the right. */
type Gust = { t: number; duration: number; force: number };
/** Items flying off the head after the stack toppled; `firstIndex` is the stack position of the first one. */
type Falling = { t: number; x: number; y: number; angle: number; items: string[]; firstIndex: number };

/**
 * Balance on your head: a plank sits on your head with a stack of items on it, and a new item is added every 2.3 s.
 * The stack wants to topple (faster the taller it is) and gusts of wind push against it. When it leans to one side,
 * tilt your head the other way. Every full second with two or more items is a point.
 *
 * Tuning, so the game stays fun:
 * - a gust is a nudge that an ordinary head tilt (about 15 degrees) can hold back, never more, and it is announced:
 *   the wind cloud appears on the side it comes from a second before it pushes;
 * - gusts are not too frequent (every 3.5-5.5 s, the first one after 5 s);
 * - tilting the head works strongly: a small tilt in time keeps even a tall stack upright;
 * - the player's own resting head tilt counts as level (someone who holds the phone or their head slightly crooked
 *   does not push the stack to one side all the time);
 * - when the stack topples, only the items on top fly off: the bottom item stays on the head.
 */
export class BalanceGame extends FaceGame {
	private stack: string[] = [];
	/** how far the stack leans (rad, positive = to the right on screen) */
	private lean = 0;
	private leanSpeed = 0;
	private nextItemAt = 0;
	/** since when two or more items have been standing */
	private countingSince: number | null = null;
	private gusts: Gust[] = [];
	private falling: Falling | null = null;
	private headTilt = 0;
	/** the point on top of the head where the plank sits */
	private base: XY | null = null;
	/** the player's normal head tilt (rad) */
	private restTilt = 0;
	private restSum = 0;
	private restCount = 0;
	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		for (let t = 5000; t < DEFAULT_DURATION - 500; t += 3500 + Math.floor(this.rand() * 2000)) {
			const p = t / DEFAULT_DURATION;
			this.gusts.push({ t, duration: 800 + Math.floor(this.rand() * 400), force: (this.rand() < 0.5 ? -1 : 1) * (0.6 + 0.8 * p) * (0.85 + this.rand() * 0.3) });
		}
	}
	hint() {
		return 'balance';
	}
	/** the wind's push at time t: it swells and fades during a gust */
	private windAt(t: number) {
		for (const g of this.gusts) if (t >= g.t && t < g.t + g.duration) return g.force * Math.sin(((t - g.t) / g.duration) * Math.PI);
		return 0;
	}
	/** start a new stack with a single item */
	private newStack(t: number) {
		this.stack = [STACK_ITEMS[Math.floor(this.rand() * STACK_ITEMS.length)]];
		this.lean = (this.rand() * 2 - 1) * 0.04;
		this.leanSpeed = 0;
		this.nextItemAt = t + ADD_INTERVAL;
		this.countingSince = null;
	}
	step(t: number, dt: number, face: Face | null) {
		const s = dt / 1000;
		if (face) {
			// the plank sits just above the forehead, along the chin-to-forehead direction
			const up = { x: face.top.x - face.chin.x, y: face.top.y - face.chin.y };
			const l = Math.hypot(up.x, up.y) || 1;
			this.base = { x: face.top.x + (up.x / l) * face.width * 0.1, y: face.top.y + (up.y / l) * face.width * 0.1 };
			this.headTilt = face.tilt;
			if (t < REST_CALIBRATION_TIME && Number.isFinite(face.tilt)) {
				this.restSum += face.tilt;
				this.restCount++;
				this.restTilt = Math.max(-0.2, Math.min(0.2, this.restSum / this.restCount));
			}
		}
		if (this.falling && t - this.falling.t > 1100) this.falling = null;
		if (!this.stack.length) {
			if (!this.falling && face) this.newStack(t);
			return;
		}
		if (t >= this.nextItemAt) {
			this.stack.push(STACK_ITEMS[Math.floor(this.rand() * STACK_ITEMS.length)]);
			this.leanSpeed += (this.rand() * 2 - 1) * 0.15; // a new item gives the stack a little push
			this.nextItemAt = t + ADD_INTERVAL;
		}
		const h = this.stack.length;
		// The stack topples faster the taller it is; tilting the head the other way pushes it back.
		// Without a face the player cannot correct.
		const toppleForce = 0.8 + 0.45 * h;
		const tiltForce = 10;
		const damping = 1.8;
		const tilt = face && Number.isFinite(face.tilt) ? Math.max(-0.5, Math.min(0.5, face.tilt - this.restTilt)) : 0;
		this.leanSpeed += (toppleForce * Math.sin(this.lean) + tiltForce * tilt - damping * this.leanSpeed + this.windAt(t)) * s;
		this.lean += this.leanSpeed * s;
		if (Math.abs(this.lean) > TOPPLE_ANGLE) {
			// Only the items on top fly off; the bottom item stays and springs back
			// (if there is only one item, it falls itself and a new one comes).
			const b = this.base ?? { x: this.W / 2, y: this.H * 0.3 };
			const side = this.lean > 0 ? 1 : -1;
			this.countingSince = null;
			if (h === 1) {
				this.falling = { t, x: b.x, y: b.y, angle: this.lean, items: this.stack, firstIndex: 0 };
				this.stack = [];
				return;
			}
			this.falling = { t, x: b.x, y: b.y, angle: this.lean, items: this.stack.slice(1), firstIndex: 1 };
			this.stack = this.stack.slice(0, 1);
			this.lean = side * TOPPLE_ANGLE * 0.99;
			this.leanSpeed = -side * 2.6;
			this.nextItemAt = t + ADD_INTERVAL;
			return;
		}
		// every full second with two or more items is a point
		if (h >= 2) {
			this.countingSince ??= t;
			if (t - this.countingSince >= 1000) {
				this.countingSince += 1000;
				const top = this.stackTop();
				this.score(t, top.x, top.y - this.unit * 0.05, '+1', '#2ec4b6');
			}
		} else this.countingSince = null;
	}
	/**
	 * The items get smaller as the stack grows, so the whole stack always stays on screen (also when the face is high
	 * in the frame), below the instruction at the top. This only affects drawing: toppling does not depend on the size.
	 */
	private targetItemSize() {
		const b = this.base ?? { x: this.W / 2, y: this.H * 0.3 };
		// items that are still falling off count too: everything keeps the same size until they are gone
		const n = Math.max(1, this.stack.length + (this.falling?.items.length ?? 0));
		const room = Math.max(this.unit * 0.1, b.y - this.H * 0.17);
		return Math.max(this.unit * 0.045, Math.min(this.unit * 0.12, room / (n * 0.92)));
	}
	// the item size grows and shrinks smoothly (over a quarter of a second) instead of jumping in one frame
	private smoothSize = 0;
	private sizeTime = -1;
	private itemSize() {
		return this.smoothSize || this.targetItemSize();
	}
	private updateItemSize(t: number) {
		const target = this.targetItemSize();
		const dt = this.sizeTime < 0 ? 0 : Math.max(0, t - this.sizeTime);
		this.sizeTime = t;
		this.smoothSize = this.smoothSize ? this.smoothSize + (target - this.smoothSize) * Math.min(1, dt / 250) : target;
	}
	private stackTop(): XY {
		const b = this.base ?? { x: this.W / 2, y: this.H * 0.3 };
		const height = this.stack.length * this.itemSize() * 0.92;
		return { x: b.x + Math.sin(this.lean) * height, y: b.y - Math.cos(this.lean) * height };
	}
	draw(c: CanvasRenderingContext2D, t: number) {
		const b = this.base;
		this.updateItemSize(t);
		const size = this.itemSize();
		if (b) {
			// a plank on the head (it tilts with the head and stays even when something just fell off)
			c.save();
			c.translate(b.x, b.y);
			c.rotate(this.headTilt);
			this.block(c, -size * 0.9, -size * 0.12, size * 1.8, size * 0.2, '#c98a4b', '#7a4a20');
			c.restore();
		}
		if (b && this.stack.length) {
			// the stack on top of it (leaning by this.lean)
			this.stack.forEach((e, i) => {
				const d = (i + 0.5) * size * 0.92;
				this.emoji(c, e, b.x + Math.sin(this.lean) * d, b.y - Math.cos(this.lean) * d, size, this.lean);
			});
			// the closer to toppling, the brighter the arrow that shows which way to tilt the head
			const danger = Math.abs(this.lean) / TOPPLE_ANGLE;
			if (danger > 0.35) {
				const top = this.stackTop();
				const side = this.lean > 0 ? -1 : 1;
				c.save();
				c.globalAlpha = Math.min(1, (danger - 0.35) / 0.4);
				c.font = '900 ' + Math.round(this.unit * 0.1) + 'px system-ui, sans-serif';
				c.textAlign = 'center';
				c.textBaseline = 'middle';
				c.fillStyle = danger > 0.7 ? '#ff3b5c' : '#ffc83d';
				c.strokeStyle = 'rgba(0,0,0,0.5)';
				c.lineWidth = this.unit * 0.01;
				const arrow = side < 0 ? '⬅' : '➡';
				c.strokeText(arrow, top.x + side * this.unit * 0.16, top.y);
				c.fillText(arrow, top.x + side * this.unit * 0.16, top.y);
				c.restore();
			}
		}
		// Gust: first the cloud waits for a second on the side the wind comes from (wobbling gently, becoming more
		// visible), then it blows across the screen while it pushes.
		for (const g of this.gusts) {
			const fromLeft = g.force > 0;
			const cloudSize = this.unit * 0.12;
			const margin = cloudSize * 0.7;
			const rotation = fromLeft ? Math.PI : 0;
			if (t >= g.t - GUST_WARNING && t < g.t) {
				const q = (t - (g.t - GUST_WARNING)) / GUST_WARNING;
				c.save();
				c.globalAlpha = 0.35 + 0.65 * q;
				const wobble = Math.sin(t / 70) * cloudSize * 0.06;
				this.emoji(c, '💨', (fromLeft ? margin : this.W - margin) + wobble, this.H * 0.18, cloudSize * (0.85 + 0.15 * q), rotation);
				c.restore();
				continue;
			}
			const p = (t - g.t) / g.duration;
			if (p < 0 || p > 1) continue;
			const x = margin + p * (this.W - margin * 2);
			this.emoji(c, '💨', fromLeft ? x : this.W - x, this.H * 0.18, cloudSize, rotation);
		}
		// the items falling off
		const falling = this.falling;
		if (falling) {
			const p = (t - falling.t) / 1100;
			const side = falling.angle > 0 ? 1 : -1;
			falling.items.forEach((e, j) => {
				const i = j + falling.firstIndex;
				const d = (i + 0.5) * size * 0.92;
				const x = falling.x + Math.sin(falling.angle) * d + side * p * this.unit * (0.3 + i * 0.08);
				const y = falling.y - Math.cos(falling.angle) * d + p * p * this.H * 1.2;
				this.emoji(c, e, x, y, size, falling.angle + side * p * 4);
			});
		}
		this.drawEffects(c, t);
	}
}
