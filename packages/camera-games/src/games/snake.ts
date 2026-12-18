/**
 * Snake race: wiggle your head from side to side like a snake to move your snake forward.
 *
 * Every full swing of your nose from left to right (or back) is one step. Small jitter does not count: the nose has to
 * pass one of the two posts drawn left and right of your face (a fifth of your face width away from your own center,
 * which slowly follows you). The first to reach the finish (SNAKE_GOAL steps) wins; if nobody gets there in time, the
 * one who got furthest wins. The opponent's snake (a recording of their run, or the computer) wriggles along as a
 * ghost in the lane above yours, so you see straight away who is ahead. The race is short (SNAKE_DURATION): wiggling
 * your head is funny at first, but makes you dizzy if it goes on for too long.
 *
 * Scoring: every step is one point time (the server accepts at most SNAKE_GOAL, at most 7 per second; with equal
 * points, whoever got there first wins).
 */
import { FaceGame } from '../game.js';
import type { Face } from '../face.js';
import { Particles, Shake, smoothstep, glow, bigText, clamp, tone } from '../fx.js';

/** steps to the finish (about 2 swings a second gets you there just in time) */
export const SNAKE_GOAL = 30;
/** how long a race lasts (ms): kept short, or wiggling your head makes you dizzy */
export const SNAKE_DURATION = 15000;
/** how far (fraction of the face width) your nose has to move away from your center to reach a post */
const SWING_THRESHOLD = 0.2;
/** how slowly your center follows you (time constant in ms) */
const CENTER_TAU_MS = 1500;
/** balls in a snake body (close together, so it stays one body even when it wriggles fast) */
const BODY_SEGMENTS = 30;

type TrailPoint = { t: number; x: number };

export class SnakeGame extends FaceGame {
	/** the resting x position of your nose in px (slowly follows it) */
	private center: number | null = null;
	/** the post you passed last: -1 left, 1 right, 0 none yet */
	private side = 0;
	/** your nose now, in post distances from your center: -1 = at the left post, 1 = at the right post (and beyond) */
	private swing = 0;
	/** where your head was recently (makes the body wriggle the way you move) */
	private trail: TrailPoint[] = [];
	/** where my snake is drawn, in steps (glides towards the real count) */
	private myShown = 0;
	/** where the opponent's snake is drawn, in steps */
	private opponentShown = 0;
	/** the post passed last, and when */
	private lastPass = { side: 0, t: -1e9 };
	private particles = new Particles(200);
	private shake = new Shake();
	private lastDraw = 0;
	private finishedAt = -1;
	private track: HTMLCanvasElement | null = null;
	private trackSize = '';
	private nose: { x: number; y: number; faceWidth: number } | null = null;

	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		this.ending = 'finish';
		this.duration = SNAKE_DURATION;
	}
	hint() {
		return 'snake';
	}

	step(t: number, dt: number, face: Face | null) {
		if (!face) {
			this.nose = null;
			// Relax the visual body motion without changing step detection or score.
			this.swing *= Math.exp(-Math.max(0, dt) / 500);
			return;
		}
		const n = face.point(1); // landmark 1: the tip of the nose
		const faceWidth = Math.max(1, face.width);
		this.nose = { x: n.x, y: n.y, faceWidth };
		if (this.center === null) this.center = n.x;
		// your center slowly follows you (so if you sit at an angle or shift sideways, you don't have to keep returning
		// to the same spot)
		this.center += (n.x - this.center) * Math.min(1, dt / CENTER_TAU_MS);
		const reach = faceWidth * SWING_THRESHOLD;
		this.swing = (n.x - this.center) / reach;
		const now = this.swing <= -1 ? -1 : this.swing >= 1 ? 1 : 0;
		if (now !== 0 && now !== this.side) {
			// reaching the other post is a step (reaching the first post at the start is not)
			if (this.side !== 0 && this.points.length < SNAKE_GOAL) {
				this.score(t, n.x, n.y, '', '#9dff6a');
				if (this.points.length >= SNAKE_GOAL && !this.done) {
					this.done = true;
					this.finishedAt = t;
				}
			}
			this.side = now;
			this.lastPass = { side: now, t };
		}
	}

	/** the sand track at the bottom (rendered once per size) */
	private trackImage() {
		const W = this.W, H = this.H;
		const key = `${Math.round(W)}x${Math.round(H)}`;
		if (this.track && this.trackSize === key) return this.track;
		this.trackSize = key;
		const dpr = Math.min(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
		const trackH = H * 0.27;
		const img = document.createElement('canvas');
		img.width = Math.max(1, Math.round(W * dpr));
		img.height = Math.max(1, Math.round(trackH * dpr));
		const g = img.getContext('2d')!;
		g.scale(dpr, dpr);
		// sand with a soft top edge
		const lg = g.createLinearGradient(0, 0, 0, trackH);
		lg.addColorStop(0, 'rgba(240,196,120,0)');
		lg.addColorStop(0.12, 'rgba(236,190,112,0.92)');
		lg.addColorStop(1, 'rgba(196,140,70,0.97)');
		g.fillStyle = lg;
		g.fillRect(0, 0, W, trackH);
		// ripples in the sand
		g.strokeStyle = 'rgba(160,104,48,0.35)';
		g.lineWidth = 1.5;
		for (let i = 0; i < 14; i++) {
			const y = trackH * (0.2 + (i % 7) * 0.11) + (i > 6 ? trackH * 0.05 : 0);
			const x0 = ((i * 97) % 100) / 100 * W;
			g.beginPath();
			g.moveTo(x0, y);
			g.quadraticCurveTo(x0 + W * 0.05, y - trackH * 0.04, x0 + W * 0.1, y);
			g.stroke();
		}
		// two lanes with a dashed line between them
		g.setLineDash([W * 0.03, W * 0.025]);
		g.strokeStyle = 'rgba(255,255,255,0.55)';
		g.lineWidth = 2;
		g.beginPath();
		g.moveTo(0, trackH * 0.56);
		g.lineTo(W, trackH * 0.56);
		g.stroke();
		g.setLineDash([]);
		// cacti and a rock along the edge
		g.font = `${Math.round(trackH * 0.2)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
		g.textAlign = 'center';
		g.textBaseline = 'middle';
		g.globalAlpha = 0.9;
		g.fillText('🌵', W * 0.03, trackH * 0.22);
		g.fillText('🪨', W * 0.52, trackH * 0.18);
		g.fillText('🌵', W * 0.97, trackH * 0.24);
		g.globalAlpha = 1;
		// start line and a checkered finish
		const start = W * 0.07, finish = W * 0.93;
		g.fillStyle = 'rgba(255,255,255,0.85)';
		g.fillRect(start - 1.5, trackH * 0.3, 3, trackH * 0.66);
		const cell = trackH * 0.066;
		for (let y = trackH * 0.3, i = 0; y < trackH * 0.96; y += cell, i++) {
			for (let k = 0; k < 2; k++) {
				g.fillStyle = (i + k) % 2 ? '#111' : '#fff';
				g.fillRect(finish - cell + k * cell, y, cell, cell);
			}
		}
		this.track = img;
		return img;
	}

	/**
	 * A snake: head at (x, y), body trailing to the left, curving by wave(i) (-1..1) for segment i (0 = the head).
	 * r = thickness; colors = [base, dark, light]; ghost = drawn half transparent (the opponent).
	 */
	private drawSnake(c: CanvasRenderingContext2D, x: number, y: number, r: number, wave: (i: number) => number, colors: [string, string, string], t: number, ghost: boolean) {
		const spacing = r * 0.62;
		const amplitude = r * 1.6;
		const segments: { x: number; y: number; r: number }[] = [];
		// from the tail to the head: thin at the tail, the curve damped near the head
		for (let i = BODY_SEGMENTS; i >= 0; i--) {
			const radius = r * (0.38 + 0.62 * Math.min(1, (BODY_SEGMENTS - i) / 6 + 0.15) * (1 - (i / BODY_SEGMENTS) * 0.55));
			segments.push({ x: x - i * spacing, y: y + wave(i) * amplitude * Math.min(1, i / 3 + 0.25), r: radius });
		}
		c.save();
		if (ghost) c.globalAlpha = 0.6;
		// shadow on the sand
		c.fillStyle = 'rgba(80,50,20,0.25)';
		for (const p of segments) {
			c.beginPath();
			c.ellipse(p.x + r * 0.15, p.y + r * 0.55, p.r, p.r * 0.45, 0, 0, Math.PI * 2);
			c.fill();
		}
		// the body: shaded balls, every third one darker (a scale pattern up close)
		segments.forEach((p, i) => {
			const lg = c.createRadialGradient(p.x - p.r * 0.3, p.y - p.r * 0.4, p.r * 0.1, p.x, p.y, p.r);
			lg.addColorStop(0, colors[2]);
			lg.addColorStop(0.45, i % 3 === 0 ? colors[1] : colors[0]);
			lg.addColorStop(1, colors[1]);
			c.fillStyle = lg;
			c.beginPath();
			c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
			c.fill();
		});
		// the head, turned along the last part of the body
		const head = segments[segments.length - 1];
		const hx = head.x + r * 0.5, hy = head.y;
		const angle = Math.atan2(head.y - segments[segments.length - 3].y, head.x - segments[segments.length - 3].x);
		c.translate(hx, hy);
		c.rotate(angle);
		// the forked tongue: flicks out for a moment every 1.3 s
		const tongueOut = (t % 1300) < 220;
		if (tongueOut) {
			c.strokeStyle = '#ff2d55';
			c.lineWidth = Math.max(1.5, r * 0.14);
			c.lineCap = 'round';
			const len = r * (1.1 + 0.25 * Math.sin(t / 25));
			c.beginPath();
			c.moveTo(r * 0.9, 0);
			c.lineTo(r * 0.9 + len, 0);
			c.moveTo(r * 0.9 + len, 0);
			c.lineTo(r * 0.9 + len + r * 0.3, -r * 0.22);
			c.moveTo(r * 0.9 + len, 0);
			c.lineTo(r * 0.9 + len + r * 0.3, r * 0.22);
			c.stroke();
		}
		const lg = c.createRadialGradient(-r * 0.2, -r * 0.4, r * 0.1, 0, 0, r * 1.3);
		lg.addColorStop(0, colors[2]);
		lg.addColorStop(0.5, colors[0]);
		lg.addColorStop(1, colors[1]);
		c.fillStyle = lg;
		c.beginPath();
		c.ellipse(0, 0, r * 1.3, r * 1.0, 0, 0, Math.PI * 2);
		c.fill();
		// eyes
		for (const s of [-1, 1]) {
			c.fillStyle = '#fff';
			c.beginPath();
			c.ellipse(r * 0.45, s * r * 0.45, r * 0.32, r * 0.3, 0, 0, Math.PI * 2);
			c.fill();
			c.fillStyle = '#111';
			c.beginPath();
			c.ellipse(r * 0.55, s * r * 0.45, r * 0.12, r * 0.22, 0, 0, Math.PI * 2);
			c.fill();
		}
		c.restore();
	}

	/** the x position on the track after n steps */
	private trackX(n: number) {
		const start = this.W * 0.07, finish = this.W * 0.93;
		return start + (finish - start) * clamp(n / SNAKE_GOAL, 0, 1);
	}

	draw(c: CanvasRenderingContext2D, t: number, face: Face | null) {
		const dt = Math.min(80, Math.max(0, t - this.lastDraw));
		this.lastDraw = t;
		const W = this.W, H = this.H, u = this.unit;
		const mine = this.points.length;
		// the snakes glide to their real position (so a step is a lunge forward, not a jump)
		this.myShown += (mine - this.myShown) * Math.min(1, dt / 90);
		this.opponentShown += (this.opponent - this.opponentShown) * Math.min(1, dt / 140);
		// your recent head movement: the body wriggles the way you move
		this.trail.push({ t, x: clamp(this.swing, -1.4, 1.4) });
		while (this.trail.length > 2 && this.trail[0].t < t - 1200) this.trail.shift();

		// just reached a post: dust behind the head and a short sound that rises with your step count
		if (t - this.lastPass.t >= 0 && t - this.lastPass.t < 18 && mine > 0) {
			const x = this.trackX(this.myShown) - u * 0.06;
			const y = H - H * 0.27 + H * 0.27 * 0.78;
			this.particles.burst(t, x, y, 6, u * 0.5, 'rgba(225,180,110,1)', { kind: 'dust', size: u * 0.012, life: 500, angle: Math.PI, spread: 1.4 });
			tone(380 + Math.min(SNAKE_GOAL, mine) * 9, 520 + Math.min(SNAKE_GOAL, mine) * 9, 0.06, { wave: 'triangle', volume: 0.035 });
		}
		if (this.finishedAt >= 0 && t - this.finishedAt >= 0 && t - this.finishedAt < 18) {
			// finished: confetti, a shake and a rising arpeggio
			const confettiColors = ['rgba(255,210,63,1)', 'rgba(157,255,106,1)', 'rgba(255,95,162,1)', 'rgba(125,249,255,1)'];
			for (const color of confettiColors) this.particles.burst(t, this.trackX(SNAKE_GOAL), H * 0.82, 14, u * 1.6, color, { kind: 'shard', size: u * 0.012, life: 1100, gravity: u * 1.2, angle: -Math.PI / 2, spread: 2.4 });
			this.shake.hit(t, u * 0.015, 300);
			[523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.18, { wave: 'triangle', volume: 0.07, delay: i * 0.09 }));
		}
		this.particles.step(t, dt);
		const [sx, sy] = this.shake.offset(t);
		c.save();
		c.translate(sx, sy);

		// the posts left and right of your nose: the next one to reach lights up
		if (face && this.nose && this.center !== null && !this.done) {
			const reach = this.nose.faceWidth * SWING_THRESHOLD;
			const y = this.nose.y;
			for (const s of [-1, 1] as const) {
				// drawn a little beyond the threshold, so the nose visibly reaches the post
				const x = this.center + s * reach * 1.08;
				const isNext = this.side === 0 || this.side !== s;
				const justPassed = this.lastPass.side === s ? Math.max(0, 1 - (t - this.lastPass.t) / 350) : 0;
				const pulse = isNext ? 0.6 + 0.4 * Math.sin(t / 110) : 0.25;
				glow(c, x, y, u * (0.05 + 0.05 * justPassed + (isNext ? 0.02 : 0)), justPassed > 0 ? 'rgba(157,255,106,1)' : 'rgba(255,220,90,1)', 0.35 + 0.6 * pulse + justPassed);
				c.save();
				c.strokeStyle = justPassed > 0 ? `rgba(200,255,160,${0.6 + 0.4 * justPassed})` : `rgba(255,236,150,${0.35 + 0.55 * pulse})`;
				c.lineWidth = Math.max(2, u * 0.008);
				c.lineCap = 'round';
				c.beginPath();
				c.moveTo(x, y - u * 0.08);
				c.lineTo(x, y + u * 0.08);
				c.stroke();
				// an arrow pointing that way
				if (isNext) {
					const px = x + s * u * (0.035 + 0.01 * Math.sin(t / 110));
					c.fillStyle = `rgba(255,236,150,${0.5 + 0.5 * pulse})`;
					c.beginPath();
					c.moveTo(px + s * u * 0.025, y);
					c.lineTo(px, y - u * 0.022);
					c.lineTo(px, y + u * 0.022);
					c.closePath();
					c.fill();
				}
				c.restore();
			}
			// your nose: a small dot
			glow(c, this.nose.x, this.nose.y, u * 0.03, 'rgba(255,255,255,1)', 0.8);
		}

		// the track at the bottom with the two snakes
		const trackH = H * 0.27;
		const y0 = H - trackH;
		c.drawImage(this.trackImage(), 0, y0, W, trackH);
		const r = u * 0.026;
		const trail = this.trail;
		// my body follows where my head was: segment i shows the head position of i * 38 ms ago
		const myWave = (i: number) => {
			const tt = t - i * 38;
			let x = trail[0]?.x ?? 0;
			for (let k = trail.length - 1; k >= 0; k--) {
				if (trail[k].t <= tt) {
					x = trail[k].x;
					break;
				}
			}
			return clamp(x, -1.2, 1.2) * 0.7;
		};
		// the opponent's body wriggles by itself, harder while it is moving forward
		const opponentWave = (i: number) => Math.sin(t / 140 - i * 0.55) * 0.6 * Math.min(1, Math.abs(this.opponent - this.opponentShown) * 2 + 0.25);
		// (t + 600: so the two tongues don't flick at the same moment)
		this.drawSnake(c, this.trackX(this.opponentShown), y0 + trackH * 0.43, r * 0.85, opponentWave, ['#b48cff', '#5b3aa8', '#efe3ff'], t + 600, true);
		this.drawSnake(c, this.trackX(this.myShown), y0 + trackH * 0.78, r, myWave, ['#57d66b', '#1f7a35', '#e6ffd0'], t, false);
		// the step count: in the sand above the lanes (the bottom edge is left to the host's overlays and your snake)
		c.save();
		c.font = `900 ${Math.round(u * 0.042)}px system-ui, sans-serif`;
		c.textAlign = 'center';
		c.textBaseline = 'middle';
		c.lineWidth = u * 0.008;
		c.strokeStyle = 'rgba(0,0,0,0.55)';
		const lx = W * 0.3;
		const ly = y0 + trackH * 0.18;
		c.strokeText(`${mine}/${SNAKE_GOAL}`, lx, ly);
		c.fillStyle = '#fff';
		c.fillText(`${mine}/${SNAKE_GOAL}`, lx, ly);
		c.restore();
		this.particles.draw(c, t);
		c.restore();

		// finish: a title that pops in, and your time
		if (this.finishedAt >= 0) {
			const p = (t - this.finishedAt) / 400;
			const s = 0.6 + 0.4 * smoothstep(p) + (p < 1 ? Math.sin(p * Math.PI) * 0.25 : 0);
			bigText(c, '🏁 FINISH', W / 2, H * 0.36, u * 0.12, '#ffd23f', { scale: s });
			bigText(c, `${(this.finishedAt / 1000).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`, W / 2, H * 0.47, u * 0.08, '#ffffff', { alpha: smoothstep(p) });
		}
		this.drawEffects(c, t);
	}
}
