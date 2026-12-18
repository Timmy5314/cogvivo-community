/**
 * Laser dodge: keep your head out of the lasers.
 *
 * Laser cannons along the edges of the screen charge up visibly (a glowing lens, sparks being sucked in, a rising
 * hum), then show thin dashed aim lines, then fire: glowing beams, sparks and a shake of the whole picture. Five kinds
 * of attack are mixed together:
 * - curtain: a row of beams over the left, right or top part of the screen (later sometimes two parts at once);
 * - sweep: one beam that sweeps across the screen from one side and comes back;
 * - hole: a wall of beams with one round gap that your head has to be in;
 * - scissors: two vertical beams that close in like scissors, leaving a gap you have to be in;
 * - rotor: a spinning two-armed laser that you have to stay out of.
 *
 * The face controls a shield around your head (an ellipse from forehead to chin). Getting hit shatters the shield and
 * shakes the screen; every dodged attack scores +1 and grows a streak counter that shows from 3 in a row and catches
 * fire from 5. A dark layer with a grid is drawn over the camera image so the lasers really light up.
 *
 * Scoring: every dodged attack is one point time (the server accepts at most 30, at most 2 per second). No face in
 * view counts as a hit, otherwise you could escape the game by leaving the picture.
 */
import { DEFAULT_DURATION, FaceGame } from '../game.js';
import type { Face } from '../face.js';
import { Particles, Shake, smoothstep, glow, bigText, clamp, noiseBurst, tone, beam } from '../fx.js';

type Zone = 'left' | 'right' | 'top';
type AttackKind = 'curtain' | 'sweep' | 'hole' | 'scissors' | 'rotor';
type Attack = {
	kind: AttackKind;
	/** charging starts here (ms) */
	t: number;
	/** the laser burns from here ... */
	fire: number;
	/** ... until here */
	end: number;
	/** curtain: one or two areas; sweep: the side it comes from ('left' or 'right') */
	zones: Zone[];
	/** hole, scissors, rotor: the center, as a fraction of the width */
	centerX: number;
	/** hole, rotor: the center, as a fraction of the height */
	centerY: number;
	/** rotor: spin direction (1 or -1) */
	spin: number;
	/** the laser hit you */
	hit: boolean;
	/** the attack is over and has been scored (or not, when it hit you) */
	settled: boolean;
	/** the firing shake and sounds have played */
	fireFxPlayed: boolean;
	/** the charging sound has started */
	chargeFxPlayed: boolean;
};

/** how long each kind of attack burns (ms) */
const ACTIVE_MS: Record<AttackKind, number> = { curtain: 420, sweep: 900, hole: 460, scissors: 650, rotor: 1100 };
/** how far the sweeping beam reaches (fraction of the width) */
const SWEEP_REACH = 0.56;
/** radius of the hole in the wall (fraction of the width) */
const HOLE_RADIUS = 0.25;
/** half the width of the gap between the scissor beams (fraction of the width) */
const SCISSORS_HALF_GAP = 0.23;
/** how long the scissors take to close (ms) */
const SCISSORS_CLOSE_MS = 400;
/** radius of the rotor (fraction of the width) */
const ROTOR_RADIUS = 0.27;
/** beams in one curtain */
const CURTAIN_BEAMS = 5;

export class LaserGame extends FaceGame {
	private attacks: Attack[] = [];
	private sparks = new Particles(320);
	private shake = new Shake();
	private hitAt = -1e9;
	private hitPos = { x: 0, y: 0 };
	private dodgedAt = -1e9;
	/** attacks dodged in a row */
	private streak = 0;
	private streakAt = -1e9;
	private lastDraw = 0;
	private backdrop: HTMLCanvasElement | null = null;
	private backdropSize = '';

	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		let t = 1400;
		let previousZone: Zone | null = null;
		let previousKind: AttackKind | null = null;
		const zones3: Zone[] = ['left', 'right', 'top'];
		while (t < DEFAULT_DURATION - 900) {
			const p = t / DEFAULT_DURATION;
			// the first few are plain curtains (so you get the idea), after that everything is mixed, but never the same
			// special kind twice in a row
			let kind: AttackKind = 'curtain';
			if (p > 0.12) {
				const w = this.rand();
				kind = w < 0.34 ? 'curtain' : w < 0.5 ? 'sweep' : w < 0.67 ? 'hole' : w < 0.84 ? 'scissors' : 'rotor';
				if (kind !== 'curtain' && kind === previousKind) kind = 'curtain';
			}
			const extraWarning = kind === 'curtain' || kind === 'sweep' ? 0 : 160; // the harder kinds get a bit more time to read
			const warning = Math.round(900 - 460 * p) + extraWarning; // charging takes 0.9 s at the start, 0.44 s at the end
			let first = zones3[Math.floor(this.rand() * 3)];
			if (kind === 'sweep') first = this.rand() < 0.5 ? 'left' : 'right';
			if (first === previousZone && this.rand() < 0.6) first = kind === 'sweep' ? (first === 'left' ? 'right' : 'left') : zones3[(zones3.indexOf(first) + 1 + Math.floor(this.rand() * 2)) % 3];
			const zones: Zone[] = [first];
			// from a quarter of the game on, sometimes two curtains at once (never left and right together: that would
			// leave no way out)
			if (kind === 'curtain' && p > 0.25 && this.rand() < 0.25 + 0.5 * p) zones.push(first === 'top' ? (this.rand() < 0.5 ? 'left' : 'right') : 'top');
			previousZone = first;
			previousKind = kind;
			const fire = t + warning;
			const end = fire + ACTIVE_MS[kind];
			if (end > DEFAULT_DURATION - 200) break;
			let centerX = 0.5, centerY = 0.5;
			if (kind === 'hole') {
				centerX = 0.3 + this.rand() * 0.4;
				centerY = 0.4 + this.rand() * 0.22;
			} else if (kind === 'scissors') {
				centerX = 0.32 + this.rand() * 0.36;
			} else if (kind === 'rotor') {
				centerX = this.rand() < 0.5 ? 0.22 + this.rand() * 0.1 : 0.68 + this.rand() * 0.1;
				centerY = 0.32 + this.rand() * 0.3;
			}
			this.attacks.push({ kind, t, fire, end, zones, centerX, centerY, spin: this.rand() < 0.5 ? 1 : -1, hit: false, settled: false, fireFxPlayed: false, chargeFxPlayed: false });
			t = end + Math.round(300 - 180 * p + this.rand() * 200);
		}
	}
	hint(t: number) {
		// only at the start: later the hint bar would cover the cannons at the top
		return t < 4000 ? 'laser' : '';
	}

	/** the area of a curtain in pixels: [x0, y0, x1, y1] */
	private curtainRect(z: Zone): [number, number, number, number] {
		if (z === 'left') return [0, 0, this.W * 0.56, this.H];
		if (z === 'right') return [this.W * 0.44, 0, this.W, this.H];
		return [0, 0, this.W, this.H * 0.52];
	}
	/** your head as an ellipse: center and half sizes */
	private head(face: Face) {
		return { cx: (face.top.x + face.chin.x) / 2, cy: (face.top.y + face.chin.y) / 2, rx: face.width * 0.42, ry: face.height * 0.5 };
	}
	/** where the sweeping beam is now (x in px) */
	private sweepX(a: Attack, t: number) {
		const q = clamp((t - a.fire) / (a.end - a.fire), 0, 1);
		const x = this.W * SWEEP_REACH * Math.sin(Math.PI * q);
		return a.zones[0] === 'left' ? x : this.W - x;
	}
	/** the scissor beams now: [left, right] in px */
	private scissorsX(a: Attack, t: number): [number, number] {
		const e = smoothstep((t - a.fire) / SCISSORS_CLOSE_MS);
		const l = (a.centerX - SCISSORS_HALF_GAP) * this.W;
		const r = (a.centerX + SCISSORS_HALF_GAP) * this.W;
		return [l * e, this.W - (this.W - r) * e];
	}
	/** does the laser of this attack hit your head now? */
	private hits(a: Attack, face: Face, t: number) {
		const head = this.head(face);
		switch (a.kind) {
			case 'curtain':
				return a.zones.some((z) => {
					const [x0, y0, x1, y1] = this.curtainRect(z);
					return head.cx + head.rx > x0 && head.cx - head.rx < x1 && head.cy + head.ry > y0 && head.cy - head.ry < y1;
				});
			case 'sweep':
				return Math.abs(head.cx - this.sweepX(a, t)) < head.rx * 0.85 + this.unit * 0.012;
			case 'hole':
				return Math.hypot(head.cx - a.centerX * this.W, head.cy - a.centerY * this.H) > HOLE_RADIUS * this.W - head.rx * 0.4;
			case 'scissors': {
				const [l, r] = this.scissorsX(a, t);
				// a narrower head than the other attacks, so the gap is fair
				const rx = face.width * 0.3;
				return head.cx - rx < l || head.cx + rx > r;
			}
			case 'rotor':
				return Math.hypot(head.cx - a.centerX * this.W, head.cy - a.centerY * this.H) < ROTOR_RADIUS * this.W + head.rx * 0.5;
		}
	}

	/** Trigger one-shot audio and shake events from simulation time, not render timing. */
	private playAttackEffects(t: number) {
		for (const a of this.attacks) {
			if (!a.chargeFxPlayed && t >= a.t) {
				a.chargeFxPlayed = true;
				// only the part of the charge that is still to come (a slow frame may land halfway, or past it)
				const left = (a.fire - t) / 1000;
				if (left > 0.05 && !this.catchingUp) tone(160, 520, left, { wave: 'sawtooth', volume: 0.025 });
			}
			if (!a.fireFxPlayed && t >= a.fire) {
				a.fireFxPlayed = true;
				// a gap the player did not see (app switched away) stays quiet: otherwise every laser in it fires at once
				if (this.catchingUp) continue;
				this.shake.hit(t, this.unit * 0.012, 220);
				tone(1300, 140, 0.28, { wave: 'sawtooth', volume: 0.06 });
				noiseBurst(0.22, { freq: 3200, dropTo: 400, volume: 0.12 });
			}
		}
	}

	step(t: number, _dt: number, face: Face | null) {
		this.playAttackEffects(t);
		for (const a of this.attacks) {
			if (a.settled || t < a.fire) continue;
			if (t <= a.end && !a.hit && (!face || this.hits(a, face, t))) {
				a.hit = true;
				this.hitAt = t;
				const head = face ? this.head(face) : { cx: this.W / 2, cy: this.H / 2 };
				this.hitPos = { x: head.cx, y: head.cy };
				this.streak = 0;
				if (!this.catchingUp) {
					this.shake.hit(t, this.unit * 0.035, 420);
					this.sparks.burst(t, this.hitPos.x, this.hitPos.y, 26, this.unit * 1.6, 'rgba(120,220,255,1)', { kind: 'shard', size: this.unit * 0.018, life: 700, gravity: this.unit * 1.5 });
					this.sparks.burst(t, this.hitPos.x, this.hitPos.y, 18, this.unit * 2.2, 'rgba(255,90,90,1)', { size: this.unit * 0.008, life: 450 });
					noiseBurst(0.35, { freq: 1600, dropTo: 200, volume: 0.3 });
					tone(220, 70, 0.35, { wave: 'square', volume: 0.05 });
				}
			}
			if (t > a.end) {
				a.settled = true;
				if (!a.hit) {
					this.streak++;
					this.streakAt = t;
					this.dodgedAt = t;
					if (this.streak >= 3 && !this.catchingUp) tone(880 + Math.min(10, this.streak) * 60, 1760, 0.14, { volume: 0.05 });
					if (this.streak >= 3 && this.streak % 5 === 0) this.sparks.burst(t, this.W * 0.86, this.H * 0.1, 30, this.unit * 1.2, 'rgba(255,176,46,1)', { size: this.unit * 0.008, life: 600 });
					const head = face ? this.head(face) : { cx: this.W / 2, cy: this.H / 2, ry: 0 };
					this.score(t, head.cx, head.cy - (face ? this.head(face).ry : 0) - this.unit * 0.04, '+1', this.streak >= 5 ? '#ffb02e' : '#7df9ff');
				}
			}
		}
	}

	// ---------- drawing ----------

	/** the dark layer with a grid (rendered once per size) and a slow scan line */
	private drawBackdrop(c: CanvasRenderingContext2D, t: number) {
		const W = this.W, H = this.H;
		const key = `${Math.round(W)}x${Math.round(H)}`;
		if (!this.backdrop || this.backdropSize !== key) {
			this.backdropSize = key;
			const dpr = Math.min(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
			const layer = document.createElement('canvas');
			layer.width = Math.max(1, Math.round(W * dpr));
			layer.height = Math.max(1, Math.round(H * dpr));
			const g = layer.getContext('2d')!;
			g.scale(dpr, dpr);
			// dark, a bit darker towards the bottom
			const lg = g.createLinearGradient(0, 0, 0, H);
			lg.addColorStop(0, 'rgba(6,8,26,0.34)');
			lg.addColorStop(1, 'rgba(4,4,16,0.5)');
			g.fillStyle = lg;
			g.fillRect(0, 0, W, H);
			// a floor in perspective in the lower part
			g.strokeStyle = 'rgba(90,170,255,0.16)';
			g.lineWidth = 1;
			const horizon = H * 0.62;
			for (let i = 0; i <= 10; i++) {
				const y = horizon + (H - horizon) * Math.pow(i / 10, 1.8);
				g.beginPath();
				g.moveTo(0, y);
				g.lineTo(W, y);
				g.stroke();
			}
			for (let i = -8; i <= 8; i++) {
				g.beginPath();
				g.moveTo(W / 2 + i * W * 0.06, horizon);
				g.lineTo(W / 2 + i * W * 0.32, H);
				g.stroke();
			}
			// fine dots above the horizon
			g.fillStyle = 'rgba(140,200,255,0.12)';
			for (let x = W * 0.05; x < W; x += W * 0.1) for (let y = H * 0.05; y < horizon; y += W * 0.1) g.fillRect(x, y, 1.5, 1.5);
			this.backdrop = layer;
		}
		c.drawImage(this.backdrop, 0, 0, W, H);
		// a scan line that slowly moves down
		const y = ((t / 3200) % 1) * H;
		const sg = c.createLinearGradient(0, y - H * 0.06, 0, y);
		sg.addColorStop(0, 'rgba(120,200,255,0)');
		sg.addColorStop(1, 'rgba(120,200,255,0.1)');
		c.fillStyle = sg;
		c.fillRect(0, y - H * 0.06, W, H * 0.06);
	}

	/**
	 * A laser cannon: a metal box with a lens. p = how far it has charged (0-1); direction = its rotation in radians
	 * (0 fires down, -PI/2 fires to the right).
	 */
	private cannon(c: CanvasRenderingContext2D, x: number, y: number, direction: number, p: number, t: number, firing: boolean) {
		const s = this.unit * 0.045;
		c.save();
		c.translate(x, y);
		c.rotate(direction);
		// the box
		const lg = c.createLinearGradient(-s, 0, s, 0);
		lg.addColorStop(0, '#2a2f45');
		lg.addColorStop(0.5, '#59607e');
		lg.addColorStop(1, '#22263a');
		c.fillStyle = lg;
		c.beginPath();
		c.roundRect(-s * 0.7, -s * 0.9, s * 1.4, s * 1.1, s * 0.25);
		c.fill();
		c.fillStyle = '#14172a';
		c.fillRect(-s * 0.45, s * 0.05, s * 0.9, s * 0.35);
		// the lens
		c.beginPath();
		c.arc(0, s * 0.25, s * 0.32, 0, Math.PI * 2);
		c.fillStyle = firing ? '#fff' : `rgb(${120 + 135 * p},${30 + 20 * p},${50 + 20 * p})`;
		c.fill();
		c.restore();
		// the glow of the lens: grows while charging and pulses faster
		const ux = -Math.sin(direction), uy = Math.cos(direction);
		const lx = x + ux * s * 0.25, ly = y + uy * s * 0.25;
		const pulse = 0.85 + 0.15 * Math.sin(t / (60 - 30 * p));
		glow(c, lx, ly, this.unit * (0.03 + 0.07 * p) * pulse * (firing ? 1.4 : 1), 'rgba(255,40,80,1)', 0.5 + 0.5 * p);
	}

	/** draw one attack: charging (the warning) or burning */
	private drawAttack(c: CanvasRenderingContext2D, a: Attack, t: number) {
		const W = this.W, H = this.H, u = this.unit;
		const charging = t < a.fire;
		const p = charging ? (t - a.t) / (a.fire - a.t) : 1;
		const fade = t > a.end ? Math.max(0, 1 - (t - a.end) / 160) : 1; // after the attack the beams die out quickly
		const beamWidth = u * 0.011 * (0.85 + 0.15 * Math.sin(t / 25));
		const red = 'rgba(255,40,80,1)';
		const flicker = 0.6 + 0.4 * Math.sin(t / (70 - 35 * p));
		const aimLine = (x0: number, y0: number, x1: number, y1: number) => {
			c.save();
			c.setLineDash([u * 0.022, u * 0.018]);
			c.lineDashOffset = -t / 20;
			c.strokeStyle = `rgba(255,70,100,${0.18 + 0.45 * p * flicker})`;
			c.lineWidth = Math.max(1.5, u * 0.004);
			c.beginPath();
			c.moveTo(x0, y0);
			c.lineTo(x1, y1);
			c.stroke();
			c.restore();
		};
		// charging: sparks get sucked into the cannons (a few per frame)
		const suckIn = (x: number, y: number) => {
			if (!charging || Math.random() > 0.35) return;
			const h = Math.random() * Math.PI * 2;
			const d = u * (0.08 + Math.random() * 0.06);
			const dur = 260;
			this.sparks.emit(t, x + Math.cos(h) * d, y + Math.sin(h) * d, (-Math.cos(h) * d) / (dur / 1000), (-Math.sin(h) * d) / (dur / 1000), 'rgba(255,110,140,1)', u * 0.006, dur);
		};
		// burning: sparks where the beam hits the edge
		const splash = (x: number, y: number, angle: number) => {
			if (charging || Math.random() > 0.5) return;
			this.sparks.burst(t, x, y, 2, u * 1.4, 'rgba(255,200,120,1)', { angle, spread: 1.6, size: u * 0.006, life: 380, gravity: u * 2 });
		};

		if (a.kind === 'curtain') {
			for (const z of a.zones) {
				const [x0, y0, x1, y1] = this.curtainRect(z);
				const vertical = z !== 'top';
				// the area itself: a soft red fill
				c.save();
				c.fillStyle = charging ? `rgba(255,30,70,${0.05 + 0.1 * p})` : `rgba(255,30,70,${0.16 * fade})`;
				c.fillRect(x0, y0, x1 - x0, y1 - y0);
				c.restore();
				for (let i = 0; i < CURTAIN_BEAMS; i++) {
					const f = (i + 0.5) / CURTAIN_BEAMS;
					if (vertical) {
						const x = x0 + (x1 - x0) * f;
						this.cannon(c, x, u * 0.035, 0, p, t + i * 40, !charging);
						if (charging) {
							aimLine(x, u * 0.07, x, H);
							suckIn(x, u * 0.06);
						} else {
							beam(c, x + Math.sin(t / 30 + i * 2) * u * 0.003, u * 0.06, x, H, beamWidth, red, fade);
							splash(x, H - 2, -Math.PI / 2);
						}
					} else {
						const y = y0 + (y1 - y0) * f;
						this.cannon(c, u * 0.035, y, -Math.PI / 2, p, t + i * 40, !charging);
						if (charging) {
							aimLine(u * 0.07, y, W, y);
							suckIn(u * 0.06, y);
						} else {
							beam(c, u * 0.06, y + Math.sin(t / 30 + i * 2) * u * 0.003, W, y, beamWidth, red, fade);
							splash(W - 2, y, Math.PI);
						}
					}
				}
			}
		} else if (a.kind === 'sweep') {
			const fromLeft = a.zones[0] === 'left';
			const edge = fromLeft ? u * 0.035 : W - u * 0.035;
			const farthest = fromLeft ? W * SWEEP_REACH : W - W * SWEEP_REACH;
			if (charging) {
				// the strip it is about to sweep, with arrows running in its direction
				c.save();
				c.fillStyle = `rgba(255,30,70,${0.04 + 0.08 * p})`;
				c.fillRect(Math.min(0, farthest) + (fromLeft ? 0 : farthest), 0, fromLeft ? farthest : W - farthest, H);
				c.fillStyle = `rgba(255,90,120,${0.25 + 0.5 * p * flicker})`;
				const n = 4;
				for (let i = 0; i < n; i++) {
					const f = ((i / n + t / 900) % 1) * (fromLeft ? farthest : W - farthest);
					const x = fromLeft ? f : W - f;
					const y = H * 0.5;
					const s = u * 0.04 * (fromLeft ? 1 : -1);
					c.beginPath();
					c.moveTo(x - s * 0.5, y - Math.abs(s));
					c.lineTo(x + s * 0.5, y);
					c.lineTo(x - s * 0.5, y + Math.abs(s));
					c.closePath();
					c.fill();
				}
				c.restore();
				aimLine(farthest, 0, farthest, H);
				this.cannon(c, edge, u * 0.035, 0, p, t, false);
				suckIn(edge, u * 0.06);
			} else {
				const x = this.sweepX(a, t);
				// an afterglow: where the beam just was still glows for a moment
				for (let k = 3; k >= 1; k--) {
					const xPast = this.sweepX(a, t - k * 22);
					beam(c, xPast, 0, xPast, H, beamWidth * 1.2, red, 0.18 * fade);
				}
				beam(c, x, 0, x, H, beamWidth * 1.5, red, fade);
				glow(c, x, H - 4, u * 0.08, 'rgba(255,120,60,1)', 0.8 * fade);
				splash(x, H - 2, -Math.PI / 2);
				this.cannon(c, x, u * 0.035, 0, 1, t, true);
			}
		} else if (a.kind === 'hole') {
			const cx = a.centerX * W, cy = a.centerY * H, R = HOLE_RADIUS * W;
			const rows = 15;
			// the safe spot: a bright ring that your head has to find
			c.save();
			c.lineWidth = u * 0.012;
			c.strokeStyle = `rgba(120,255,220,${charging ? 0.55 + 0.45 * flicker : 0.9 * fade})`;
			c.setLineDash(charging ? [u * 0.03, u * 0.02] : []);
			c.lineDashOffset = t / 30;
			c.beginPath();
			c.arc(cx, cy, R, 0, Math.PI * 2);
			c.stroke();
			c.restore();
			glow(c, cx, cy, R * 1.25, 'rgba(60,255,200,1)', (charging ? 0.18 : 0.12) * fade);
			// horizontal beams, each one cut where it crosses the hole
			for (let i = 0; i < rows; i++) {
				const y = ((i + 0.5) / rows) * H;
				const dy = y - cy;
				const halfChord = Math.abs(dy) < R ? Math.sqrt(R * R - dy * dy) : 0;
				const segments: [number, number][] = halfChord ? [[0, cx - halfChord], [cx + halfChord, W]] : [[0, W]];
				if (charging) {
					for (const [x0, x1] of segments) if (x1 - x0 > 2) aimLine(x0, y, x1, y);
				} else {
					for (const [x0, x1] of segments) if (x1 - x0 > 2) beam(c, x0, y, x1, y, beamWidth * 0.8, red, fade);
					if (halfChord) {
						splash(cx - halfChord, y, Math.PI);
						splash(cx + halfChord, y, 0);
					}
				}
			}
			// the cannons along the left edge, one for every other row
			for (let i = 0; i < rows; i += 2) {
				const y = ((i + 0.5) / rows) * H;
				this.cannon(c, u * 0.03, y, -Math.PI / 2, p, t + i * 30, !charging);
			}
		} else if (a.kind === 'scissors') {
			const [l, r] = charging ? [0, W] : this.scissorsX(a, t);
			const gapLeft = (a.centerX - SCISSORS_HALF_GAP) * W, gapRight = (a.centerX + SCISSORS_HALF_GAP) * W;
			if (charging) {
				// the gap you have to move into: teal, with arrows pointing inwards from both edges
				c.save();
				c.fillStyle = `rgba(60,255,200,${0.07 + 0.08 * p})`;
				c.fillRect(gapLeft, 0, gapRight - gapLeft, H);
				c.fillStyle = `rgba(255,30,70,${0.04 + 0.08 * p})`;
				c.fillRect(0, 0, gapLeft, H);
				c.fillRect(gapRight, 0, W - gapRight, H);
				c.restore();
				aimLine(gapLeft, 0, gapLeft, H);
				aimLine(gapRight, 0, gapRight, H);
				for (const [x, s] of [[gapLeft * (0.3 + 0.4 * ((t / 700) % 1)), 1], [W - (W - gapRight) * (0.3 + 0.4 * ((t / 700) % 1)), -1]] as const) {
					c.save();
					c.fillStyle = `rgba(255,90,120,${0.3 + 0.5 * p * flicker})`;
					const y = H * 0.5, q = u * 0.035 * s;
					c.beginPath();
					c.moveTo(x - q * 0.5, y - Math.abs(q));
					c.lineTo(x + q * 0.5, y);
					c.lineTo(x - q * 0.5, y + Math.abs(q));
					c.closePath();
					c.fill();
					c.restore();
				}
				this.cannon(c, u * 0.035, u * 0.035, 0, p, t, false);
				this.cannon(c, W - u * 0.035, u * 0.035, 0, p, t + 50, false);
				suckIn(u * 0.035, u * 0.06);
				suckIn(W - u * 0.035, u * 0.06);
			} else {
				c.save();
				c.fillStyle = `rgba(255,30,70,${0.18 * fade})`;
				c.fillRect(0, 0, l, H);
				c.fillRect(r, 0, W - r, H);
				c.restore();
				beam(c, l, 0, l, H, beamWidth * 1.4, red, fade);
				beam(c, r, 0, r, H, beamWidth * 1.4, red, fade);
				splash(l, H - 2, -Math.PI / 2);
				splash(r, H - 2, -Math.PI / 2);
				this.cannon(c, l, u * 0.035, 0, 1, t, true);
				this.cannon(c, r, u * 0.035, 0, 1, t, true);
			}
		} else {
			// rotor
			const cx = a.centerX * W, cy = a.centerY * H, R = ROTOR_RADIUS * W;
			c.save();
			c.fillStyle = charging ? `rgba(255,30,70,${0.05 + 0.1 * p})` : `rgba(255,30,70,${0.14 * fade})`;
			c.beginPath();
			c.arc(cx, cy, R, 0, Math.PI * 2);
			c.fill();
			c.setLineDash([u * 0.025, u * 0.02]);
			c.lineDashOffset = (t / 20) * a.spin;
			c.strokeStyle = `rgba(255,70,100,${charging ? 0.3 + 0.5 * p * flicker : 0.6 * fade})`;
			c.lineWidth = Math.max(1.5, u * 0.005);
			c.stroke();
			c.restore();
			// turns slowly while charging, then 2.2 turns per second once it fires (continuing from the same angle)
			const angle = charging ? a.spin * (t - a.t) / 900 : a.spin * ((a.fire - a.t) / 900 + ((t - a.fire) / 1000) * Math.PI * 2 * 2.2);
			for (let k = 0; k < 2; k++) {
				const armAngle = angle + k * Math.PI;
				const x1 = cx + Math.cos(armAngle) * R, y1 = cy + Math.sin(armAngle) * R;
				if (charging) aimLine(cx, cy, x1, y1);
				else {
					beam(c, cx, cy, x1, y1, beamWidth * 1.3, red, fade);
					splash(x1, y1, armAngle);
				}
			}
			// the hub
			glow(c, cx, cy, u * (0.04 + 0.05 * p), 'rgba(255,40,80,1)', 0.9);
			c.save();
			c.fillStyle = '#3b4160';
			c.beginPath();
			c.arc(cx, cy, u * 0.028, 0, Math.PI * 2);
			c.fill();
			c.fillStyle = charging ? `rgb(${140 + 115 * p},40,70)` : '#fff';
			c.beginPath();
			c.arc(cx, cy, u * 0.014, 0, Math.PI * 2);
			c.fill();
			c.restore();
			suckIn(cx, cy);
		}
	}

	/** the shield around your head: blue (orange on a streak of 5), brightens when you dodge, cracks red when you are hit */
	private drawShield(c: CanvasRenderingContext2D, face: Face, t: number) {
		const head = this.head(face);
		const sinceHit = t - this.hitAt;
		const broken = sinceHit >= 0 && sinceHit < 900;
		const sinceDodge = t - this.dodgedAt;
		const dodgeFlash = sinceDodge >= 0 && sinceDodge < 400 ? 1 - sinceDodge / 400 : 0;
		const rx = head.rx * 1.22, ry = head.ry * 1.08;
		c.save();
		c.translate(head.cx, head.cy);
		c.rotate(face.tilt);
		const rgb = broken ? '255,60,80' : this.streak >= 5 ? '255,176,46' : '110,220,255';
		// a soft fill and a glowing edge
		c.fillStyle = `rgba(${rgb},${broken ? 0.12 : 0.06 + 0.1 * dodgeFlash})`;
		c.beginPath();
		c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
		c.fill();
		c.globalCompositeOperation = 'lighter';
		c.strokeStyle = `rgba(${rgb},${0.18 + 0.3 * dodgeFlash})`;
		c.lineWidth = this.unit * 0.03;
		c.stroke();
		c.strokeStyle = `rgba(${rgb},${broken ? 0.9 * (1 - sinceHit / 900) + 0.1 : 0.65 + 0.35 * dodgeFlash})`;
		c.lineWidth = Math.max(2, this.unit * 0.007);
		c.stroke();
		// a highlight at the top
		c.strokeStyle = `rgba(255,255,255,${0.35 + 0.4 * dodgeFlash})`;
		c.lineWidth = Math.max(1.5, this.unit * 0.005);
		c.beginPath();
		c.ellipse(0, 0, rx * 0.88, ry * 0.9, 0, Math.PI * 1.15, Math.PI * 1.55);
		c.stroke();
		c.globalCompositeOperation = 'source-over';
		// cracks from the center
		if (broken) {
			const alpha = 1 - sinceHit / 900;
			c.strokeStyle = `rgba(255,255,255,${0.9 * alpha})`;
			c.lineWidth = Math.max(1.5, this.unit * 0.004);
			for (let i = 0; i < 7; i++) {
				const h = i * 0.9 + 0.4;
				c.beginPath();
				c.moveTo(Math.cos(h) * rx * 0.15, Math.sin(h) * ry * 0.15);
				c.lineTo(Math.cos(h + 0.2) * rx * 0.55, Math.sin(h + 0.2) * ry * 0.55);
				c.lineTo(Math.cos(h - 0.1) * rx * 0.98, Math.sin(h - 0.1) * ry * 0.98);
				c.stroke();
			}
		}
		c.restore();
		// dodged: a ring that flies off the shield
		if (dodgeFlash > 0) {
			c.save();
			c.strokeStyle = `rgba(${rgb},${dodgeFlash})`;
			c.lineWidth = this.unit * 0.008 * dodgeFlash;
			c.beginPath();
			c.ellipse(head.cx, head.cy, rx * (1 + (1 - dodgeFlash) * 0.5), ry * (1 + (1 - dodgeFlash) * 0.5), face.tilt, 0, Math.PI * 2);
			c.stroke();
			c.restore();
		}
	}

	draw(c: CanvasRenderingContext2D, t: number, face: Face | null) {
		const dt = Math.min(80, Math.max(0, t - this.lastDraw));
		this.lastDraw = t;
		const W = this.W, H = this.H, u = this.unit;

		this.sparks.step(t, dt);

		const [sx, sy] = this.shake.offset(t);
		c.save();
		c.translate(sx, sy);
		this.drawBackdrop(c, t);
		for (const a of this.attacks) {
			if (t < a.t || t > a.end + 160) continue;
			this.drawAttack(c, a, t);
		}
		if (face) this.drawShield(c, face, t);
		this.sparks.draw(c, t);
		c.restore();

		// hit: a red vignette that fades out
		const pf = (t - this.hitAt) / 550;
		if (pf >= 0 && pf < 1) {
			c.save();
			const vg = c.createRadialGradient(W / 2, H / 2, u * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.6);
			vg.addColorStop(0, 'rgba(255,0,40,0)');
			vg.addColorStop(1, `rgba(255,0,40,${0.6 * (1 - pf)})`);
			c.fillStyle = vg;
			c.fillRect(0, 0, W, H);
			c.restore();
		}
		// the dodge streak, top right (from 3 in a row; on fire from 5)
		if (this.streak >= 3) {
			const pop = Math.max(0, 1 - (t - this.streakAt) / 260);
			const hot = this.streak >= 5;
			if (hot) glow(c, W * 0.86, H * 0.1, u * (0.09 + 0.01 * Math.sin(t / 80)), 'rgba(255,140,30,1)', 0.7);
			bigText(c, `${hot ? '🔥' : ''}×${this.streak}`, W * 0.86, H * 0.1, u * 0.07, hot ? '#ffd23f' : '#7df9ff', { scale: 1 + pop * 0.5 });
		}
		this.drawEffects(c, t);
	}
}
