/**
 * Red light, green light.
 *
 * A big doll (red-brown hair in two buns, teal dress) stands at the far end of a sandy track, next to a tree.
 * - Green light: the doll looks away and sings an eight-note song. The song always fills the whole green phase, so the
 *   faster she sings, the sooner she turns around. The player walks towards her by moving their head: the more the
 *   head moves, the faster the runner walks (up to 7 m/s). The runner's head is the player's own face, cut out of the
 *   camera image.
 * - Red light: after the last note she turns around (0.28 s) and looks. The player gets another 0.32 s to freeze. Moving
 *   after that (the head drifts more than 9% of the face width, or leaves the view) gets the player caught: back to the
 *   start.
 * - Sometimes she fakes it: she turns her head part of the way and back. Nothing happens then.
 * - The first to reach the finish under the doll (80 m) wins; if nobody gets there in 45 s, whoever got furthest wins.
 * - At the first green and the first red light, big words on screen explain what to do.
 *
 * Scoring: every meter walked is one point (its time is stored); getting caught throws all points away (the list
 * starts over). Walking speed is capped at 7 m/s, so a fair player scores at most 7 points per second.
 *
 * Standing still is measured as the distance from where the head was when she started looking, not as speed: that way
 * the jitter of the face tracking does not add up, but real movement does.
 */
import { FaceGame } from '../game.js';
import type { Face } from '../face.js';
import { Particles, Shake, smoothstep, glow, bigText, clamp, noiseBurst, tone, beam } from '../fx.js';

export const RED_LIGHT_DURATION = 45000;
/** meters to the finish; one point per meter */
export const RED_LIGHT_GOAL = 80;
/** how long the doll takes to turn around (ms) */
const TURN_MS = 280;
/** after turning, the player still has this long to freeze (ms) */
const GRACE_MS = 320;
/** how long turning back takes (ms; still red light) */
const TURN_BACK_MS = 400;
/** top walking speed (m/s) */
const MAX_SPEED = 7;
/** meters walked per face width that the head travels */
const METERS_PER_FACE_WIDTH = 7;
/** face widths per second that do not count (jitter of the face tracking) */
const DEAD_ZONE = 0.12;
/** how far the head may drift while she looks, as a fraction of the face width */
const MAX_DRIFT = 0.09;
/** moving this fast (face widths per second) while she looks is always caught */
const CAUGHT_SPEED = 1.3;
/** out of view this long while she looks = caught (ms) */
const CAUGHT_OFFSCREEN_MS = 500;
/** the doll's song in Hz (an original melody) */
const SONG = [659, 784, 784, 659, 523, 587, 659, 523];

/** One green/red round, as times in ms since the start. */
type Cycle = {
	/** green light starts */
	green: number;
	/** the doll starts turning around */
	turn: number;
	/** she faces the player: red light (the grace period starts) */
	red: number;
	/** she starts turning back */
	turnBack: number;
	/** the round is over and the next one starts */
	end: number;
	/** start of a fake turn during green light, or null */
	fake: number | null;
};
/** Head position (px), face width (px) and tilt (radians), smoothed. */
type HeadPose = { x: number; y: number; width: number; tilt: number };
type Phase = 'green' | 'turning' | 'grace' | 'watching' | 'turningBack';

export class RedLightGame extends FaceGame {
	private cycles: Cycle[] = [];
	private meters = 0;
	private pose: HeadPose | null = null;
	private lastFace: Face | null = null;
	private lastFaceT = 0;
	/** how long the face has been out of view (ms) */
	private missingMs = 0;
	/** how fast the head moves, in face widths per second (smoothed) */
	private motion = 0;
	/** the head pose when she started looking */
	private anchor: HeadPose | null = null;
	private anchorCycle = -1;
	private caught: { t: number; from: number; cycle: number } | null = null;
	private caughtCycle = -1;
	/** phase of the runner's stride */
	private stride = 0;
	private finishedAt = -1;
	private sparks = new Particles(220);
	private shake = new Shake();
	private lastDrawT = 0;
	/** sounds that have already played */
	private played = new Set<string>();
	private field: HTMLCanvasElement | null = null;
	private fieldSize = '';
	private notes: { t: number; x: number }[] = [];

	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		this.duration = RED_LIGHT_DURATION;
		this.ending = 'finish';
		let t = 0;
		while (t < RED_LIGHT_DURATION) {
			const p = t / RED_LIGHT_DURATION;
			// Green: the first one is calm (3.4-4.3 s); after that 2.6-5 s at the start, getting shorter and more
			// erratic towards the end (1.2-2.6 s).
			const greenMs = Math.round(this.cycles.length === 0 ? 3400 + this.rand() * 900 : (2600 - 1400 * p) + this.rand() * (2400 - 1000 * p));
			const redMs = Math.round(1600 + this.rand() * 1600);
			const turnAt = t + greenMs;
			// After the first round and the first 15% of the game, a long green has a 40% chance of a fake turn.
			const fake = this.cycles.length > 0 && p > 0.15 && greenMs > 2200 && this.rand() < 0.4 ? Math.round(t + greenMs * (0.3 + this.rand() * 0.3)) : null;
			const c: Cycle = { green: t, turn: turnAt, red: turnAt + TURN_MS, turnBack: turnAt + TURN_MS + redMs, end: turnAt + TURN_MS + redMs + TURN_BACK_MS, fake };
			this.cycles.push(c);
			t = c.end;
		}
	}

	/** Which round are we in, and which phase of it? */
	private phaseAt(t: number): { index: number; cycle: Cycle; phase: Phase } {
		let index = this.cycles.findIndex((c) => t < c.end);
		if (index < 0) index = this.cycles.length - 1;
		const cycle = this.cycles[index];
		const phase = t < cycle.turn ? 'green' : t < cycle.red ? 'turning' : t < cycle.red + GRACE_MS ? 'grace' : t < cycle.turnBack ? 'watching' : 'turningBack';
		return { index, cycle, phase };
	}
	/** How far the doll has turned around: 0 = back to the player, 1 = facing the player. */
	private dollTurn(t: number) {
		const { cycle, phase } = this.phaseAt(t);
		if (phase === 'green') {
			// a fake: she turns her head part of the way and back again
			if (cycle.fake !== null && t >= cycle.fake && t < cycle.fake + 700) {
				const q = (t - cycle.fake) / 700;
				return 0.38 * Math.sin(Math.PI * q);
			}
			return 0;
		}
		if (phase === 'turning') return smoothstep((t - cycle.turn) / TURN_MS);
		if (phase === 'turningBack') return 1 - smoothstep((t - cycle.turnBack) / TURN_BACK_MS);
		return 1;
	}

	hint() {
		// No instruction bar at the top: it would cover the doll. The big words on screen and the traffic light say it.
		return '';
	}

	step(t: number, dt: number, face: Face | null) {
		if (this.done) return;
		const f = this.phaseAt(t);
		if (!face) {
			this.missingMs += dt;
			this.lastFace = null;
			// A lost face is not moving; forget momentum before it returns.
			this.motion *= Math.exp(-Math.max(0, dt) / 150);
		} else this.missingMs = 0;
		// A new measurement of the face: how far did the head move?
		if (face && face !== this.lastFace) {
			// Forehead, nose and outer eye corners: they stay put when the player laughs or talks. The chin does not,
			// which would get the player caught unfairly.
			const nose = face.point(1), eyeL = face.point(33), eyeR = face.point(263);
			const cx = (face.top.x + nose.x + eyeL.x + eyeR.x) / 4;
			const cy = (face.top.y + nose.y + eyeL.y + eyeR.y) / 4;
			const current: HeadPose = { x: cx, y: cy, width: Math.max(1, face.width), tilt: face.tilt };
			const faceDt = t - this.lastFaceT;
			if (!this.pose || !this.lastFace || faceDt > 300 || faceDt <= 0) {
				this.pose = current;
			} else {
				// exponential smoothing (time constant 90 ms)
				const a = 1 - Math.exp(-faceDt / 90);
				const prev = this.pose;
				const next: HeadPose = { x: prev.x + (current.x - prev.x) * a, y: prev.y + (current.y - prev.y) * a, width: prev.width + (current.width - prev.width) * a, tilt: prev.tilt + (current.tilt - prev.tilt) * a };
				// distance in face widths: sideways/up-down shift, plus moving towards or away from the camera, plus tilt
				const path = Math.hypot(next.x - prev.x, next.y - prev.y) / next.width + (Math.abs(next.width - prev.width) / next.width) * 0.7 + Math.abs(next.tilt - prev.tilt) * 0.5;
				const speed = path / (faceDt / 1000);
				const k = 1 - Math.exp(-faceDt / 150);
				this.motion += (speed - this.motion) * k;
				this.pose = next;
				// green light (and while she turns around): walk
				if ((f.phase === 'green' || f.phase === 'turning') && !(this.caught && f.index === this.caughtCycle)) {
					const v = Math.min(MAX_SPEED, Math.max(0, speed - DEAD_ZONE) * METERS_PER_FACE_WIDTH);
					this.meters += v * (faceDt / 1000);
					this.stride += v * (faceDt / 1000) * 1.6;
					while (this.points.length < Math.min(RED_LIGHT_GOAL, Math.floor(this.meters))) {
						this.points.push(Math.max(0, Math.min(this.duration, Math.round(t))));
					}
					if (this.points.length >= RED_LIGHT_GOAL) {
						this.done = true;
						this.finishedAt = t;
						return;
					}
				}
			}
			this.lastFace = face;
			this.lastFaceT = t;
		}
		// She is looking: is the player standing still?
		if (f.phase === 'watching' && this.caughtCycle !== f.index) {
			if (this.anchorCycle !== f.index) {
				this.anchorCycle = f.index;
				this.anchor = this.pose ? { ...this.pose } : null;
			}
			let moved = this.missingMs > CAUGHT_OFFSCREEN_MS;
			if (!moved && this.pose && this.anchor) {
				const anchor = this.anchor, pose = this.pose;
				const drift = Math.hypot(pose.x - anchor.x, pose.y - anchor.y) / anchor.width + (Math.abs(pose.width - anchor.width) / anchor.width) * 0.8 + Math.abs(pose.tilt - anchor.tilt) * 0.6;
				moved = drift > MAX_DRIFT || this.motion > CAUGHT_SPEED;
			} else if (!this.anchor && face) {
				this.anchor = this.pose ? { ...this.pose } : null;
			}
			if (moved) {
				this.caughtCycle = f.index;
				this.caught = { t, from: this.meters, cycle: f.index };
				this.meters = 0;
				this.points.length = 0;
			}
		}
	}

	// ---------- drawing ----------

	/** The field: a sandy track from the bottom (start) to the doll (finish), and the tree. Cached per screen size. */
	private fieldImage() {
		const W = this.W, H = this.H;
		const key = `${Math.round(W)}x${Math.round(H)}`;
		if (this.field && this.fieldSize === key) return this.field;
		this.fieldSize = key;
		const dpr = Math.min(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(W * dpr));
		canvas.height = Math.max(1, Math.round(H * dpr));
		const g = canvas.getContext('2d')!;
		g.scale(dpr, dpr);
		// sky at the top (behind the doll), so she stands out from the camera image
		const sky = g.createLinearGradient(0, 0, 0, H * 0.46);
		sky.addColorStop(0, 'rgba(255,236,200,0.85)');
		sky.addColorStop(0.75, 'rgba(250,220,170,0.6)');
		sky.addColorStop(1, 'rgba(250,220,170,0)');
		g.fillStyle = sky;
		g.fillRect(0, 0, W, H * 0.46);
		// the wall behind the doll
		g.fillStyle = 'rgba(214,170,120,0.75)';
		g.fillRect(0, H * 0.33, W, H * 0.05);
		// the track in perspective
		const yBottom = H * 0.99, yTop = this.depthY(1);
		g.beginPath();
		g.moveTo(W * 0.06, yBottom);
		g.lineTo(W * 0.94, yBottom);
		g.lineTo(W * 0.6, yTop);
		g.lineTo(W * 0.4, yTop);
		g.closePath();
		const sand = g.createLinearGradient(0, yTop, 0, yBottom);
		sand.addColorStop(0, 'rgba(232,196,140,0.55)');
		sand.addColorStop(1, 'rgba(214,170,110,0.2)');
		g.fillStyle = sand;
		g.fill();
		g.strokeStyle = 'rgba(255,255,255,0.45)';
		g.lineWidth = 2;
		g.stroke();
		// a line across the track every 10 m
		g.strokeStyle = 'rgba(255,255,255,0.18)';
		g.lineWidth = 1;
		for (let meter = 10; meter < RED_LIGHT_GOAL; meter += 10) {
			const f = meter / RED_LIGHT_GOAL;
			const y = this.depthY(f);
			const half = (0.44 - 0.34 * this.depthScale(f)) * W;
			g.beginPath();
			g.moveTo(W / 2 - half, y);
			g.lineTo(W / 2 + half, y);
			g.stroke();
		}
		// start line (white) and finish line (red and white checks)
		g.fillStyle = 'rgba(255,255,255,0.8)';
		g.fillRect(W * 0.08, this.depthY(0) - 2, W * 0.84, 4);
		const finishY = this.depthY(1);
		const square = W * 0.02;
		for (let x = W * 0.4, i = 0; x < W * 0.6; x += square, i++) {
			g.fillStyle = i % 2 ? '#e8283f' : '#ffffff';
			g.fillRect(x, finishY - square * 0.5, square, square);
		}
		// the tree to the left of the doll: a trunk and four round clumps of leaves
		g.fillStyle = '#5b3a22';
		g.fillRect(W * 0.16, H * 0.14, W * 0.035, H * 0.22);
		for (const [x, y, r] of [[0.18, 0.12, 0.11], [0.1, 0.17, 0.08], [0.26, 0.17, 0.08], [0.17, 0.05, 0.08]]) {
			const leaves = g.createRadialGradient(W * x - W * r * 0.3, H * y - W * r * 0.4, W * r * 0.1, W * x, H * y, W * r);
			leaves.addColorStop(0, '#5fbf5a');
			leaves.addColorStop(1, '#1f6b2c');
			g.fillStyle = leaves;
			g.beginPath();
			g.arc(W * x, H * y, W * r, 0, Math.PI * 2);
			g.fill();
		}
		this.field = canvas;
		return canvas;
	}
	/** Perspective scale at track position f (0 = start at the bottom, 1 = finish at the doll): 1 close by, 0.25 far away. */
	private depthScale(f: number) {
		return 1 / (1 + 3 * clamp(f, 0, 1));
	}
	/** Screen y of track position f. */
	private depthY(f: number) {
		const y0 = this.H * 0.95, yHorizon = this.H * 0.27;
		return yHorizon + (y0 - yHorizon) * this.depthScale(f);
	}

	/** The doll. turn: 0 = back to the player, 1 = facing the player; anger > 0 makes her eyes glow red. */
	private drawDoll(c: CanvasRenderingContext2D, turn: number, anger: number, t: number) {
		const W = this.W, H = this.H;
		const S = H * 0.31; // total height
		const x = W * 0.5, y = H * 0.035;
		const facing = turn > 0.5;
		// squeezed horizontally halfway through the turn, so it looks like she rotates
		const squeeze = Math.max(0.06, Math.abs(Math.cos(Math.PI * turn)));
		const skin = '#ffdcbf', hair = '#8a2f1b', hairLight = '#b8482a', dress = '#1f9e93', dressDark = '#13706a';
		c.save();
		c.translate(x, y);
		// shadow on the ground
		c.fillStyle = 'rgba(0,0,0,0.2)';
		c.beginPath();
		c.ellipse(0, S * 0.99, S * 0.2, S * 0.035, 0, 0, Math.PI * 2);
		c.fill();
		c.save();
		c.scale(squeeze, 1);
		// legs and shoes
		for (const s of [-1, 1]) {
			c.fillStyle = '#fff';
			c.fillRect(s * S * 0.06 - S * 0.03, S * 0.78, S * 0.06, S * 0.17);
			c.fillStyle = '#20202a';
			c.beginPath();
			c.ellipse(s * S * 0.06, S * 0.96, S * 0.045, S * 0.025, 0, 0, Math.PI * 2);
			c.fill();
		}
		// arms (white sleeves, small hands)
		for (const s of [-1, 1]) {
			c.fillStyle = '#f4f4f4';
			c.beginPath();
			c.roundRect(s * S * 0.13 - S * 0.035, S * 0.36, S * 0.07, S * 0.26, S * 0.03);
			c.fill();
			c.fillStyle = skin;
			c.beginPath();
			c.arc(s * S * 0.13, S * 0.64, S * 0.03, 0, Math.PI * 2);
			c.fill();
		}
		// dress
		const dressGradient = c.createLinearGradient(-S * 0.2, 0, S * 0.2, 0);
		dressGradient.addColorStop(0, dressDark);
		dressGradient.addColorStop(0.45, dress);
		dressGradient.addColorStop(1, dressDark);
		c.fillStyle = dressGradient;
		c.beginPath();
		c.moveTo(-S * 0.1, S * 0.34);
		c.lineTo(S * 0.1, S * 0.34);
		c.lineTo(S * 0.21, S * 0.8);
		c.quadraticCurveTo(0, S * 0.84, -S * 0.21, S * 0.8);
		c.closePath();
		c.fill();
		if (facing) {
			// white collar and buttons
			c.fillStyle = '#fff';
			c.beginPath();
			c.ellipse(-S * 0.045, S * 0.355, S * 0.05, S * 0.025, 0.3, 0, Math.PI * 2);
			c.ellipse(S * 0.045, S * 0.355, S * 0.05, S * 0.025, -0.3, 0, Math.PI * 2);
			c.fill();
			c.fillStyle = '#ffe066';
			for (const yy of [0.45, 0.53]) {
				c.beginPath();
				c.arc(0, S * yy, S * 0.012, 0, Math.PI * 2);
				c.fill();
			}
		}
		// head
		const headY = S * 0.19, headR = S * 0.16;
		// hair buns (behind the head)
		for (const s of [-1, 1]) {
			const bun = c.createRadialGradient(s * headR * 0.95 - headR * 0.1, headY - headR * 0.75, headR * 0.05, s * headR * 0.95, headY - headR * 0.6, headR * 0.45);
			bun.addColorStop(0, hairLight);
			bun.addColorStop(1, hair);
			c.fillStyle = bun;
			c.beginPath();
			c.arc(s * headR * 0.95, headY - headR * 0.6, headR * 0.42, 0, Math.PI * 2);
			c.fill();
		}
		if (facing) {
			c.fillStyle = skin;
			c.beginPath();
			c.arc(0, headY, headR, 0, Math.PI * 2);
			c.fill();
			// fringe
			c.fillStyle = hair;
			c.beginPath();
			c.arc(0, headY, headR * 1.02, Math.PI * 1.02, Math.PI * 1.98);
			c.quadraticCurveTo(headR * 0.5, headY - headR * 0.35, 0, headY - headR * 0.42);
			c.quadraticCurveTo(-headR * 0.5, headY - headR * 0.35, -headR * 1.02, headY - headR * 0.05);
			c.fill();
			// rosy cheeks
			c.fillStyle = 'rgba(255,120,140,0.45)';
			for (const s of [-1, 1]) {
				c.beginPath();
				c.ellipse(s * headR * 0.55, headY + headR * 0.3, headR * 0.17, headR * 0.11, 0, 0, Math.PI * 2);
				c.fill();
			}
			// eyes: big and black with a highlight; they glow red when she is angry
			for (const s of [-1, 1]) {
				c.fillStyle = anger > 0.05 ? `rgb(${40 + 215 * anger},${20},${30})` : '#1d1b22';
				c.beginPath();
				c.ellipse(s * headR * 0.38, headY + headR * 0.05, headR * 0.15, headR * 0.2, 0, 0, Math.PI * 2);
				c.fill();
				c.fillStyle = '#fff';
				c.beginPath();
				c.arc(s * headR * 0.38 - headR * 0.05, headY - headR * 0.05, headR * 0.05, 0, Math.PI * 2);
				c.fill();
			}
			// mouth
			c.strokeStyle = '#b4485a';
			c.lineWidth = Math.max(1.5, headR * 0.06);
			c.lineCap = 'round';
			c.beginPath();
			c.arc(0, headY + headR * 0.42, headR * 0.12, 0.2 * Math.PI, 0.8 * Math.PI);
			c.stroke();
		} else {
			// from behind: only hair
			const hairGradient = c.createRadialGradient(-headR * 0.3, headY - headR * 0.4, headR * 0.1, 0, headY, headR * 1.05);
			hairGradient.addColorStop(0, hairLight);
			hairGradient.addColorStop(1, hair);
			c.fillStyle = hairGradient;
			c.beginPath();
			c.arc(0, headY, headR * 1.02, 0, Math.PI * 2);
			c.fill();
			c.strokeStyle = 'rgba(0,0,0,0.18)';
			c.lineWidth = Math.max(1, headR * 0.04);
			c.beginPath();
			c.moveTo(0, headY - headR);
			c.lineTo(0, headY + headR * 0.9);
			c.stroke();
		}
		c.restore();
		c.restore();
		// the glow of her eyes
		if (facing && anger > 0.05) {
			for (const s of [-1, 1]) glow(c, x + s * headR * 0.38 * squeeze, y + headY + headR * 0.05, S * 0.06 * (0.8 + 0.2 * Math.sin(t / 60)), 'rgba(255,30,50,1)', anger);
		}
	}
	/** Where the doll's eyes are (the origin of her laser gaze). */
	private dollEyes(): [number, number] {
		const S = this.H * 0.31;
		return [this.W * 0.5, this.H * 0.035 + S * 0.2];
	}

	/** The player's runner at track position `progress` (0-1), with the player's own face as its head. */
	private drawRunner(c: CanvasRenderingContext2D, progress: number, face: Face | null, _t: number, running: boolean, red: number) {
		const k = this.depthScale(progress);
		const x = this.W * 0.5;
		const y = this.depthY(progress);
		const s = this.H * 0.2 * k; // total height
		c.save();
		c.translate(x, y);
		// shadow
		c.fillStyle = 'rgba(0,0,0,0.28)';
		c.beginPath();
		c.ellipse(0, 0, s * 0.22, s * 0.05, 0, 0, Math.PI * 2);
		c.fill();
		const swing = running ? Math.sin(this.stride * 2.2) : 0;
		const suit = red > 0 ? `rgb(${140 + 80 * red},${70},${80})` : '#2f9e6e';
		const suitDark = red > 0 ? '#6b2a33' : '#1b6b49';
		c.lineCap = 'round';
		// legs
		c.strokeStyle = suitDark;
		c.lineWidth = s * 0.09;
		for (const side of [-1, 1]) {
			c.beginPath();
			c.moveTo(side * s * 0.05, -s * 0.38);
			c.lineTo(side * s * 0.06 + swing * side * s * 0.1, -s * 0.03);
			c.stroke();
		}
		// body (tracksuit with a white stripe)
		c.fillStyle = suit;
		c.beginPath();
		c.roundRect(-s * 0.13, -s * 0.72, s * 0.26, s * 0.38, s * 0.06);
		c.fill();
		c.fillStyle = 'rgba(255,255,255,0.8)';
		c.fillRect(-s * 0.012, -s * 0.72, s * 0.024, s * 0.38);
		// arms
		c.strokeStyle = suit;
		c.lineWidth = s * 0.08;
		for (const side of [-1, 1]) {
			c.beginPath();
			c.moveTo(side * s * 0.12, -s * 0.66);
			c.lineTo(side * s * 0.2 - swing * side * s * 0.08, -s * 0.46);
			c.stroke();
		}
		// head: the player's own face from the camera, cut out in a circle
		const headR = s * 0.2;
		const headY = -s * 0.86;
		c.save();
		c.beginPath();
		c.arc(0, headY, headR, 0, Math.PI * 2);
		c.closePath();
		c.fillStyle = '#ffd9b8';
		c.fill();
		const video = this.video;
		if (face && video && video.readyState >= 2 && video.videoWidth) {
			c.clip();
			const W = this.W, H = this.H;
			const scale = Math.max(W / video.videoWidth, H / video.videoHeight);
			const dx = (W - video.videoWidth * scale) / 2, dy = (H - video.videoHeight * scale) / 2;
			const cx = (face.top.x + face.chin.x) / 2, cy = (face.top.y + face.chin.y) / 2;
			const cropSize = face.height * 1.25;
			// from the (mirrored) screen back to camera-image coordinates
			const srcX = (W - cx - dx) / scale, srcY = (cy - dy) / scale, srcSize = cropSize / scale;
			try {
				c.save();
				c.translate(0, headY);
				c.scale(-1, 1);
				c.drawImage(video, srcX - srcSize / 2, srcY - srcSize / 2, srcSize, srcSize, -headR, -headR, headR * 2, headR * 2);
				c.restore();
			} catch {
				/* no camera image */
			}
			if (red > 0) {
				c.fillStyle = `rgba(255,0,40,${0.45 * red})`;
				c.fillRect(-headR, headY - headR, headR * 2, headR * 2);
			}
		} else {
			// no camera image: a simple face
			c.fillStyle = '#1d1b22';
			c.beginPath();
			c.arc(-headR * 0.35, headY - headR * 0.05, headR * 0.12, 0, Math.PI * 2);
			c.arc(headR * 0.35, headY - headR * 0.05, headR * 0.12, 0, Math.PI * 2);
			c.fill();
		}
		c.restore();
		c.strokeStyle = 'rgba(255,255,255,0.9)';
		c.lineWidth = Math.max(1.5, s * 0.025);
		c.beginPath();
		c.arc(0, headY, headR, 0, Math.PI * 2);
		c.stroke();
		c.restore();
	}

	draw(c: CanvasRenderingContext2D, t: number, face: Face | null) {
		const dt = Math.min(80, Math.max(0, t - this.lastDrawT));
		this.lastDrawT = t;
		const W = this.W, H = this.H, unit = this.unit;
		const f = this.phaseAt(t);
		const turn = this.dollTurn(t);
		const watching = f.phase === 'grace' || f.phase === 'watching';
		const green = f.phase === 'green';

		// Sound: the song during green light (eight notes spread over the whole green phase, so faster singing means she
		// turns around sooner), a click when she turns, a hum while she looks, and a loud buzzer when the player is caught.
		if (green) {
			const length = f.cycle.turn - f.cycle.green;
			const n = Math.floor(((t - f.cycle.green) / length) * SONG.length);
			const key = `note${f.index}-${n}`;
			if (n >= 0 && n < SONG.length && !this.played.has(key)) {
				this.played.add(key);
				const noteLength = Math.max(0.09, Math.min(0.35, length / SONG.length / 1000 * 0.85));
				tone(SONG[n], SONG[n], noteLength, { wave: 'triangle', volume: 0.07 });
				this.notes.push({ t, x: W * 0.5 + (n % 2 ? 1 : -1) * unit * 0.09 });
			}
		}
		if (f.phase === 'turning' && !this.played.has(`turn${f.index}`)) {
			this.played.add(`turn${f.index}`);
			tone(1047, 1400, 0.12, { wave: 'sine', volume: 0.08 });
			noiseBurst(0.12, { freq: 900, volume: 0.08 });
		}
		if (f.phase === 'watching' && !this.played.has(`watch${f.index}`)) {
			this.played.add(`watch${f.index}`);
			tone(140, 120, Math.max(0.2, (f.cycle.turnBack - t) / 1000), { wave: 'sawtooth', volume: 0.025 });
		}
		if (this.caught && t - this.caught.t >= 0 && !this.played.has(`caught${this.caught.t}`)) {
			this.played.add(`caught${this.caught.t}`);
			tone(220, 200, 0.6, { wave: 'square', volume: 0.09 });
			tone(233, 210, 0.6, { wave: 'square', volume: 0.06 });
			this.shake.hit(t, unit * 0.035, 500);
			const from = this.caught.from / RED_LIGHT_GOAL;
			this.sparks.burst(t, W * 0.5, this.depthY(from) - H * 0.12 * this.depthScale(from), 22, unit * 1.2, 'rgba(255,60,80,1)', { size: unit * 0.008, life: 600 });
		}
		if (this.finishedAt >= 0 && t - this.finishedAt >= 0 && !this.played.has('finish')) {
			this.played.add('finish');
			const colors = ['rgba(255,210,63,1)', 'rgba(46,214,140,1)', 'rgba(255,95,162,1)', 'rgba(125,249,255,1)'];
			for (const color of colors) this.sparks.burst(t, W * 0.5, this.depthY(1) - H * 0.05, 16, unit * 1.5, color, { kind: 'shard', size: unit * 0.012, life: 1200, gravity: unit * 1.2, angle: -Math.PI / 2, spread: 2.6 });
			[523, 659, 784, 1047].forEach((freq, i) => tone(freq, freq, 0.2, { wave: 'triangle', volume: 0.08, delay: i * 0.1 }));
		}
		this.sparks.step(t, dt);

		const [sx, sy] = this.shake.offset(t);
		c.save();
		c.translate(sx, sy);
		// the edge of the picture glows green or red
		const edgeColor = green ? '46,214,120' : '255,30,60';
		const vignette = c.createRadialGradient(W / 2, H * 0.55, unit * 0.35, W / 2, H * 0.55, Math.hypot(W, H) * 0.62);
		vignette.addColorStop(0, `rgba(${edgeColor},0)`);
		vignette.addColorStop(1, `rgba(${edgeColor},${watching ? 0.5 : green ? 0.28 : 0.35})`);
		c.fillStyle = vignette;
		c.fillRect(-20, -20, W + 40, H + 40);
		if (watching) {
			c.fillStyle = 'rgba(255,0,40,0.08)';
			c.fillRect(-20, -20, W + 40, H + 40);
		}
		c.drawImage(this.fieldImage(), 0, 0, W, H);

		// the traffic light, top right
		const lx = W * 0.85, ly = H * 0.09, lr = unit * 0.055;
		c.save();
		c.fillStyle = '#1b1d26';
		c.beginPath();
		c.roundRect(lx - lr * 1.35, ly - lr * 2.5, lr * 2.7, lr * 5, lr * 0.6);
		c.fill();
		for (const [rgb, lampY, on] of [['255,40,60', ly - lr * 1.15, !green], ['46,214,120', ly + lr * 1.15, green]] as const) {
			c.fillStyle = on ? `rgb(${rgb})` : `rgba(${rgb},0.22)`;
			c.beginPath();
			c.arc(lx, lampY, lr, 0, Math.PI * 2);
			c.fill();
			if (on) glow(c, lx, lampY, lr * 3.2, `rgba(${rgb},1)`, 0.7 + 0.3 * Math.sin(t / 120));
		}
		c.restore();

		// the doll, with notes rising from her while she sings
		const anger = watching ? 1 : f.phase === 'turning' ? turn : f.phase === 'turningBack' ? turn * 0.6 : 0;
		this.drawDoll(c, turn, anger, t);
		this.notes = this.notes.filter((n) => t - n.t < 900);
		for (const n of this.notes) {
			const p = (t - n.t) / 900;
			bigText(c, '♪', n.x + Math.sin(p * 6) * unit * 0.02, H * 0.06 - p * unit * 0.05, unit * 0.06, '#ffffff', { alpha: 1 - p });
		}
		// while she looks, her gaze sweeps across the field
		const [eyeX, eyeY] = this.dollEyes();
		if (f.phase === 'watching' && !(this.caught && this.caught.cycle === f.index)) {
			const sweep = Math.sin((t - f.cycle.red) / 420) * 0.36;
			const targetX = W * (0.5 + sweep), targetY = H * 0.88;
			beam(c, eyeX - unit * 0.03, eyeY, targetX - unit * 0.02, targetY, unit * 0.003, 'rgba(255,30,60,1)', 0.55);
			beam(c, eyeX + unit * 0.03, eyeY, targetX + unit * 0.02, targetY, unit * 0.003, 'rgba(255,30,60,1)', 0.55);
		}

		// the runner; when caught it pauses briefly, then flies back to the start
		let progress = clamp(this.meters / RED_LIGHT_GOAL, 0, 1);
		let runnerRed = 0;
		if (this.caught) {
			const q = (t - this.caught.t) / 900;
			if (q >= 0 && q < 1) {
				const from = this.caught.from / RED_LIGHT_GOAL;
				progress = q < 0.35 ? from : from + (progress - from) * smoothstep((q - 0.35) / 0.65);
				runnerRed = 1 - q * 0.6;
			}
		}
		const running = (green || f.phase === 'turning') && this.motion > DEAD_ZONE * 1.5 && !this.done;
		this.drawRunner(c, progress, face, t, running, runnerRed);
		// caught: her eyes fire at the runner and at the player's real face
		if (this.caught && t - this.caught.t < 900) {
			const q = (t - this.caught.t) / 900;
			const runnerY = this.depthY(this.caught.from / RED_LIGHT_GOAL) - this.H * 0.17 * this.depthScale(this.caught.from / RED_LIGHT_GOAL);
			beam(c, eyeX, eyeY, W * 0.5, runnerY, unit * 0.008, 'rgba(255,30,60,1)', 1 - q);
			if (face) beam(c, eyeX, eyeY, (face.top.x + face.chin.x) / 2, (face.top.y + face.chin.y) / 2, unit * 0.006, 'rgba(255,30,60,1)', 0.8 * (1 - q));
		}
		this.sparks.draw(c, t);
		c.restore();

		// meters, bottom right (the host's recording indicator sits bottom left)
		c.save();
		c.font = `900 ${Math.round(unit * 0.05)}px system-ui, sans-serif`;
		c.textAlign = 'right';
		c.textBaseline = 'middle';
		c.lineWidth = unit * 0.009;
		c.strokeStyle = 'rgba(0,0,0,0.6)';
		const label = `${Math.floor(this.meters)} / ${RED_LIGHT_GOAL} m`;
		c.strokeText(label, W * 0.97, H * 0.955);
		c.fillStyle = '#fff';
		c.fillText(label, W * 0.97, H * 0.955);
		c.restore();

		// big words: with an explanation at the first green and the first red light, then briefly at every change
		const firstGreen = f.index === 0 && green;
		const caughtNow = !!this.caught && t - this.caught.t < 1500;
		if (green && !caughtNow && t - f.cycle.green < (firstGreen ? 2200 : 700)) {
			const p = (t - f.cycle.green) / (firstGreen ? 2200 : 700);
			const a = p < 0.15 ? p / 0.15 : p > 0.75 ? (1 - p) / 0.25 : 1;
			bigText(c, this.text('green', 'GREEN LIGHT'), W / 2, H * 0.5, unit * 0.1, '#5dff9a', { alpha: a, scale: 0.9 + 0.1 * smoothstep(p * 3) });
			if (firstGreen) bigText(c, this.text('greenHelp', 'Move your head to walk!'), W / 2, H * 0.58, unit * 0.055, '#ffffff', { alpha: a });
		}
		if (!caughtNow && (f.phase === 'grace' || (f.phase === 'watching' && t - f.cycle.red < (f.index === 0 ? 1800 : 700)))) {
			const length = f.index === 0 ? 1800 : 700;
			const p = (t - f.cycle.red) / length;
			const a = p > 0.75 ? Math.max(0, (1 - p) / 0.25) : 1;
			bigText(c, this.text('red', 'RED LIGHT'), W / 2, H * 0.5, unit * 0.1, '#ff4d6a', { alpha: a, scale: 1 + 0.15 * (1 - smoothstep(p * 4)) });
			if (f.index === 0) bigText(c, this.text('redHelp', 'Freeze! Don’t move!'), W / 2, H * 0.58, unit * 0.055, '#ffffff', { alpha: a });
		}
		if (this.caught && t - this.caught.t < 1500) {
			const p = (t - this.caught.t) / 1500;
			const a = p > 0.7 ? (1 - p) / 0.3 : 1;
			const s = 1.6 - 0.6 * smoothstep(p * 5);
			bigText(c, this.text('caught', 'CAUGHT!'), W / 2, H * 0.5, unit * 0.13, '#ff2d4f', { alpha: a, scale: s, rotate: -0.12 });
			bigText(c, this.text('back', 'Back to the start'), W / 2, H * 0.6, unit * 0.05, '#ffffff', { alpha: a });
		}
		if (this.finishedAt >= 0) {
			const p = (t - this.finishedAt) / 400;
			bigText(c, '🏁 FINISH', W / 2, H * 0.5, unit * 0.12, '#ffd23f', { scale: 0.6 + 0.4 * smoothstep(p) + (p < 1 ? Math.sin(p * Math.PI) * 0.25 : 0) });
			bigText(c, `${(this.finishedAt / 1000).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`, W / 2, H * 0.6, unit * 0.08, '#ffffff', { alpha: smoothstep(p) });
		}
	}
}
