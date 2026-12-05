import { FaceGame, DEFAULT_DURATION } from '../game.js';
import type { Face, XY } from '../face.js';

/** `returnAt`: when an inactive ball is dropped in again; `cooldownUntil`: no new header before this time. */
type Ball = { x: number; y: number; vx: number; vy: number; active: boolean; returnAt: number; spin: number; cooldownUntil: number };

/**
 * Header: keep a football in the air with your head. The ball drops in near one side of the screen; move your head
 * under it and it bounces off the top of your head. Every header is a point.
 *
 * To keep it challenging, every header sends the ball to a spot far away from your head (standing still earns
 * nothing; the flight time is always long enough to get there if you are quick), and a missed ball only returns after
 * 1.2 s. A new ball never drops in the middle. Over the course of the game it gets harder: gravity grows to double,
 * the ball bounces lower, it lands further away (0.32 to 0.48 of the width) and the hit area of your head shrinks.
 */
export class HeaderGame extends FaceGame {
	private balls: Ball[] = [{ x: 0, y: 0, vx: 0, vy: 0, active: false, returnAt: 1200, spin: 0, cooldownUntil: 0 }];
	private prevHead: XY | null = null;
	hint() {
		return 'header';
	}
	/** drop the ball in from the top, near the left or the right side */
	private launch(b: Ball, left: boolean) {
		const x = left ? 0.1 + this.rand() * 0.2 : 0.7 + this.rand() * 0.2;
		Object.assign(b, { x: x * this.W, y: -this.unit * 0.1, vx: 0, vy: this.H * 0.3, active: true, returnAt: 0, spin: 0 });
	}
	step(t: number, dt: number, face: Face | null) {
		const s = dt / 1000;
		const progress = Math.min(1, t / DEFAULT_DURATION);
		const gravity = this.H * (1.8 + 1.8 * progress);
		const r = this.unit * 0.075;
		let head: XY | null = null;
		let headRadius = 0;
		let headVelocity = { x: 0, y: 0 };
		if (face) {
			// the hit point sits just above the forehead, along the chin-to-forehead direction
			const up = { x: face.top.x - face.chin.x, y: face.top.y - face.chin.y };
			const l = Math.hypot(up.x, up.y) || 1;
			head = { x: face.top.x + (up.x / l) * face.width * 0.12, y: face.top.y + (up.y / l) * face.width * 0.12 };
			headRadius = face.width * (0.3 - 0.06 * progress); // shrinks from 0.3 to 0.24 of the face width
			if (this.prevHead && s > 0) headVelocity = { x: (head.x - this.prevHead.x) / s, y: (head.y - this.prevHead.y) / s };
			this.prevHead = head;
		} else {
			// Do not turn a period without a detected face into a large hit velocity.
			this.prevHead = null;
		}
		this.balls.forEach((b) => {
			if (!b.active) {
				if (t >= b.returnAt) this.launch(b, this.rand() < 0.5);
				return;
			}
			b.vy += gravity * s;
			b.x += b.vx * s;
			b.y += b.vy * s;
			b.spin += (b.vx / this.W) * s * 6;
			// bounce off the side walls
			if (b.x < r) {
				b.x = r;
				b.vx = Math.abs(b.vx) * 0.8;
			}
			if (b.x > this.W - r) {
				b.x = this.W - r;
				b.vx = -Math.abs(b.vx) * 0.8;
			}
			if (head) {
				const d = Math.hypot(b.x - head.x, b.y - head.y);
				if (d < r + headRadius && b.vy > -this.H * 0.2 && b.y < head.y && t > b.cooldownUntil) {
					b.cooldownUntil = t + 260;
					// an upward head movement adds a little to the bounce
					b.vy = -Math.sqrt(2 * gravity * this.H * (0.46 - 0.16 * progress)) + Math.min(0, headVelocity.y) * 0.3;
					b.y = head.y - headRadius - r;
					// The ball lands on a spot far away from the head (fair: the flight time is long enough to get there if
					// you are quick); where on the head it hits pushes it a bit further. The minimum distance grows from
					// 0.32 to 0.48 of the width during the game.
					const flightTime = (2 * -b.vy) / gravity;
					const minDistance = 0.32 + 0.16 * progress;
					const headX = head.x / this.W;
					let target = 0.1 + this.rand() * 0.8;
					if (Math.abs(target - headX) < minDistance) target = headX < 0.5 ? Math.min(0.9, headX + minDistance + this.rand() * 0.1) : Math.max(0.1, headX - minDistance - this.rand() * 0.1);
					b.vx = (target * this.W - b.x) / flightTime + ((b.x - head.x) / headRadius) * this.W * 0.08;
					this.score(t, b.x, b.y - r);
				}
			}
			// missed: the ball comes back after 1.2 s
			if (b.y > this.H + r * 2) {
				b.active = false;
				b.returnAt = t + 1200;
			}
		});
	}
	draw(c: CanvasRenderingContext2D, t: number) {
		for (const b of this.balls) if (b.active) this.emoji(c, '⚽', b.x, b.y, this.unit * 0.15, b.spin);
		this.drawEffects(c, t);
	}
}
