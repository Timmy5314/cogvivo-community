import { FaceGame, DEFAULT_DURATION } from '../game.js';
import { createRandom } from '../random.js';
import type { Face, XY } from '../face.js';

/**
 * `returnAt`: when an inactive ball is dropped in again; `dropX`: where it will drop in (0-1 of the width, shown by an
 * arrow before it comes); `cooldownUntil`: no new header before this time; `landX`/`landY`: where a headed ball comes
 * down again (a ring marks the spot while it flies).
 */
type Ball = {
	x: number;
	y: number;
	vx: number;
	vy: number;
	active: boolean;
	returnAt: number;
	dropX: number;
	spin: number;
	cooldownUntil: number;
	landX: number | null;
	landY: number;
};

/** how long the arrow at the top warns before a ball drops in (ms) */
const WARN = 1000;

/**
 * Header: keep a football in the air with your head. Every header is a point.
 *
 * Nothing comes out of nowhere (players found the old version random and too hard): before a ball drops in, an arrow
 * at the top shows where it will come, and it drops in close to your head (never right on top of it). After a header a
 * ring shows where the ball will come down, so you know where to move. The ball falls slowly at first; over the course
 * of the game gravity grows a little, the ball lands a bit further away (0.18 to 0.3 of the width) and the hit area of
 * your head shrinks a little. A missed ball comes back after 1.4 s.
 */
export class HeaderGame extends FaceGame {
	private balls: Ball[] = [
		{ x: 0, y: 0, vx: 0, vy: 0, active: false, returnAt: 1400, dropX: 0.35, spin: 0, cooldownUntil: 0, landX: null, landY: 0 }
	];
	private prevHead: XY | null = null;
	// Both players must get the same drops and bounces. this.rand() drew a different number of values depending on how
	// you played, so the sequences drifted apart. Now drops and bounces each have their own stream, with a fixed number
	// of draws per event: the n-th drop and the n-th bounce are the same for both players.
	private dropRand = createRandom(this.rand() * 4294967296);
	private bounceRand = createRandom(this.rand() * 4294967296);
	hint() {
		return 'header';
	}
	/** where the next ball drops in: next to your head, towards the middle, so you only need a small step */
	private pickDrop(b: Ball) {
		const headX = this.prevHead ? this.prevHead.x / this.W : 0.5;
		const [coin, spread] = [this.dropRand(), this.dropRand()];
		const side = headX > 0.5 ? -1 : headX < 0.5 ? 1 : coin < 0.5 ? -1 : 1;
		b.dropX = Math.max(0.15, Math.min(0.85, headX + side * (0.12 + spread * 0.1)));
	}
	/** drop the ball in from the top, slowly, at the spot the arrow showed */
	private launch(b: Ball) {
		Object.assign(b, { x: b.dropX * this.W, y: -this.unit * 0.1, vx: 0, vy: this.H * 0.12, active: true, returnAt: 0, spin: 0, landX: null });
	}
	step(t: number, dt: number, face: Face | null) {
		const s = dt / 1000;
		const progress = Math.min(1, t / DEFAULT_DURATION);
		const gravity = this.H * (1.2 + 0.8 * progress);
		const r = this.unit * 0.08;
		let head: XY | null = null;
		let headRadius = 0;
		let headVelocity = { x: 0, y: 0 };
		if (face) {
			// the hit point sits just above the forehead, along the chin-to-forehead direction
			const up = { x: face.top.x - face.chin.x, y: face.top.y - face.chin.y };
			const l = Math.hypot(up.x, up.y) || 1;
			head = { x: face.top.x + (up.x / l) * face.width * 0.12, y: face.top.y + (up.y / l) * face.width * 0.12 };
			headRadius = face.width * (0.42 - 0.06 * progress); // shrinks from 0.42 to 0.36 of the face width
			if (this.prevHead && s > 0) headVelocity = { x: (head.x - this.prevHead.x) / s, y: (head.y - this.prevHead.y) / s };
			this.prevHead = head;
		} else {
			// Do not turn a period without a detected face into a large hit velocity.
			this.prevHead = null;
		}
		this.balls.forEach((b) => {
			if (!b.active) {
				if (t >= b.returnAt) this.launch(b);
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
				if (d < r + headRadius && b.vy > -this.H * 0.2 && b.y < head.y + headRadius * 0.3 && t > b.cooldownUntil) {
					b.cooldownUntil = t + 260;
					// an upward head movement adds a little to the bounce
					b.vy = -Math.sqrt(2 * gravity * this.H * (0.5 - 0.08 * progress)) + Math.min(0, headVelocity.y) * 0.3;
					b.y = head.y - headRadius - r;
					// The ball lands a step away from the head (standing still earns nothing), and the flight is long enough
					// to get there calmly. The ring in draw() shows the spot.
					const flightTime = (2 * -b.vy) / gravity;
					const minDistance = 0.18 + 0.12 * progress;
					const headX = head.x / this.W;
					const [pick, extra] = [this.bounceRand(), this.bounceRand()];
					let target = 0.15 + pick * 0.7;
					if (Math.abs(target - headX) < minDistance)
						target = headX < 0.5 ? Math.min(0.85, headX + minDistance + extra * 0.06) : Math.max(0.15, headX - minDistance - extra * 0.06);
					b.vx = (target * this.W - b.x) / flightTime;
					b.landX = target * this.W;
					b.landY = head.y - headRadius;
					this.score(t, b.x, b.y - r);
				}
			}
			// missed: the ball comes back after 1.4 s, with the arrow first
			if (b.y > this.H + r * 2) {
				b.active = false;
				b.returnAt = t + 1400;
				b.landX = null;
				this.pickDrop(b);
			}
		});
	}
	draw(c: CanvasRenderingContext2D, t: number) {
		const u = this.unit;
		for (const b of this.balls) {
			if (!b.active) {
				// the arrow at the top: here comes the next ball
				const left = b.returnAt - t;
				if (left > WARN) continue;
				const x = b.dropX * this.W;
				const bob = Math.sin(t / 110) * u * 0.015;
				c.save();
				c.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(t / 160));
				this.emoji(c, '⚽', x, u * 0.07, u * 0.08);
				this.emoji(c, '⬇️', x, u * 0.17 + bob, u * 0.09);
				c.restore();
				continue;
			}
			// the ring where a headed ball comes down
			if (b.landX !== null && b.vy < this.H * 0.6) {
				const pulse = 1 + Math.sin(t / 120) * 0.08;
				c.save();
				c.beginPath();
				c.ellipse(b.landX, b.landY, u * 0.09 * pulse, u * 0.035 * pulse, 0, 0, Math.PI * 2);
				c.lineWidth = u * 0.012;
				c.strokeStyle = 'rgba(255,255,255,0.85)';
				c.setLineDash([u * 0.02, u * 0.015]);
				c.stroke();
				c.restore();
			}
			this.emoji(c, '⚽', b.x, b.y, u * 0.16, b.spin);
		}
		this.drawEffects(c, t);
	}
}
