/**
 * Visual and sound effects for the camera games: glow, laser beams, sparks, screen shake, short sounds and big titles.
 *
 * Everything here is built to stay fast on a cheap phone:
 * - a glow is a pre-rendered image added with 'lighter' (no `shadowBlur`, which is very slow on phones);
 * - sparks are small strokes and circles without shadows, and there are never more than a few hundred at once;
 * - sounds are generated from oscillators and noise, so nothing has to be downloaded.
 */
import { gameAudio } from './audio.js';

// ---------- glow ----------
const glowImages = new Map<string, HTMLCanvasElement>();
/** A soft round glow (white center, color around it, fading to nothing), 128 px. Draw it with glow(). */
function glowImage(color: string): HTMLCanvasElement {
	const cached = glowImages.get(color);
	if (cached) return cached;
	const c = document.createElement('canvas');
	c.width = c.height = 128;
	const g = c.getContext('2d')!;
	const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
	r.addColorStop(0, 'rgba(255,255,255,1)');
	r.addColorStop(0.18, color);
	r.addColorStop(0.45, color.replace(/,\s*[\d.]+\)$/, ',0.35)'));
	r.addColorStop(1, color.replace(/,\s*[\d.]+\)$/, ',0)'));
	g.fillStyle = r;
	g.fillRect(0, 0, 128, 128);
	glowImages.set(color, c);
	return c;
}

/** A glow at (x, y) with radius r. `color` must be written as 'rgba(r,g,b,1)'. */
export function glow(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, strength = 1) {
	if (r <= 0 || strength <= 0) return;
	c.save();
	c.globalCompositeOperation = 'lighter';
	c.globalAlpha = Math.min(1, strength);
	c.drawImage(glowImage(color), x - r, y - r, r * 2, r * 2);
	c.restore();
}

/** A laser beam from (x0, y0) to (x1, y1): a wide soft glow, a bright color and a white core. `width` is the core width. */
export function beam(c: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, width: number, color: string, strength = 1) {
	if (strength <= 0) return;
	c.save();
	c.lineCap = 'round';
	c.globalCompositeOperation = 'lighter';
	c.globalAlpha = 0.22 * strength;
	c.strokeStyle = color;
	c.lineWidth = width * 7;
	c.beginPath();
	c.moveTo(x0, y0);
	c.lineTo(x1, y1);
	c.stroke();
	c.globalAlpha = 0.45 * strength;
	c.lineWidth = width * 3.2;
	c.stroke();
	c.globalAlpha = 0.95 * strength;
	c.lineWidth = width * 1.6;
	c.stroke();
	c.strokeStyle = '#ffffff';
	c.globalAlpha = strength;
	c.lineWidth = width * 0.6;
	c.stroke();
	c.restore();
}

// ---------- sparks and shards ----------
export type ParticleKind = 'spark' | 'shard' | 'dust' | 'smoke';
type Particle = { x: number; y: number; vx: number; vy: number; t0: number; life: number; color: string; size: number; gravity: number; kind: ParticleKind };
export type BurstOptions = {
	/** base size in px (default 3) */
	size?: number;
	/** base lifetime in ms (default 600) */
	life?: number;
	/** direction in radians; without it the particles fly in all directions */
	angle?: number;
	/** spread around `angle` in radians (default 1) */
	spread?: number;
	/** downward acceleration in px/s² (default 0) */
	gravity?: number;
	kind?: ParticleKind;
};

/** A pool of particles. Call step() every frame and draw() after drawing the game. */
export class Particles {
	private list: Particle[] = [];
	constructor(private max = 260) {}
	/** `n` particles from (x, y) in all directions (or around `angle`), speed `v` in px/s */
	burst(t: number, x: number, y: number, n: number, v: number, color: string, o: BurstOptions = {}) {
		for (let i = 0; i < n; i++) {
			const a = o.angle === undefined ? Math.random() * Math.PI * 2 : o.angle + (Math.random() - 0.5) * (o.spread ?? 1);
			const s = v * (0.35 + Math.random() * 0.65);
			this.list.push({
				x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t0: t, life: (o.life ?? 600) * (0.6 + Math.random() * 0.4),
				color, size: (o.size ?? 3) * (0.6 + Math.random() * 0.8), gravity: o.gravity ?? 0, kind: o.kind ?? 'spark'
			});
		}
		if (this.list.length > this.max) this.list.splice(0, this.list.length - this.max);
	}
	/** one particle with its own velocity */
	emit(t: number, x: number, y: number, vx: number, vy: number, color: string, size: number, life: number, kind: ParticleKind = 'spark', gravity = 0) {
		this.list.push({ x, y, vx, vy, t0: t, life, color, size, gravity, kind });
		if (this.list.length > this.max) this.list.shift();
	}
	step(t: number, dt: number) {
		const s = dt / 1000;
		for (const d of this.list) {
			d.vy += d.gravity * s;
			d.x += d.vx * s;
			d.y += d.vy * s;
			if (d.kind === 'smoke' || d.kind === 'dust') {
				d.vx *= 1 - Math.min(1, s * 2.5);
				d.vy *= 1 - Math.min(1, s * 2.5);
			}
		}
		this.list = this.list.filter((d) => t - d.t0 < d.life);
	}
	draw(c: CanvasRenderingContext2D, t: number) {
		if (!this.list.length) return;
		c.save();
		for (const d of this.list) {
			const p = (t - d.t0) / d.life;
			if (p < 0 || p > 1) continue;
			if (d.kind === 'spark') {
				// a short glowing streak in the direction it flies
				c.globalCompositeOperation = 'lighter';
				c.globalAlpha = 1 - p;
				c.strokeStyle = d.color;
				c.lineWidth = d.size * (1 - p * 0.6);
				c.lineCap = 'round';
				c.beginPath();
				c.moveTo(d.x, d.y);
				c.lineTo(d.x - d.vx * 0.03, d.y - d.vy * 0.03);
				c.stroke();
			} else if (d.kind === 'shard') {
				c.globalCompositeOperation = 'source-over';
				c.globalAlpha = 1 - p;
				c.fillStyle = d.color;
				const r = d.size * (1 - p * 0.3);
				const a = (t - d.t0) / 80 + d.x;
				c.beginPath();
				c.moveTo(d.x + Math.cos(a) * r, d.y + Math.sin(a) * r);
				c.lineTo(d.x + Math.cos(a + 2.2) * r * 0.7, d.y + Math.sin(a + 2.2) * r * 0.7);
				c.lineTo(d.x + Math.cos(a + 4) * r * 0.9, d.y + Math.sin(a + 4) * r * 0.9);
				c.closePath();
				c.fill();
			} else {
				// dust and smoke: soft dots that grow and fade
				c.globalCompositeOperation = 'source-over';
				c.globalAlpha = (d.kind === 'smoke' ? 0.5 : 0.7) * (1 - p);
				c.fillStyle = d.color;
				c.beginPath();
				c.arc(d.x, d.y, d.size * (1 + p * 1.6), 0, Math.PI * 2);
				c.fill();
			}
		}
		c.restore();
	}
	get count() {
		return this.list.length;
	}
}

// ---------- screen shake ----------
/** A shake of the whole picture, dampening out. Start it with hit(), read the current offset with offset(). */
export class Shake {
	private t0 = -1e9;
	private force = 0;
	private duration = 300;
	hit(t: number, force: number, duration = 300) {
		if (t - this.t0 < this.duration && this.force > force) return;
		this.t0 = t;
		this.force = force;
		this.duration = duration;
	}
	/** the current offset [dx, dy] in px */
	offset(t: number): [number, number] {
		const p = (t - this.t0) / this.duration;
		if (p < 0 || p >= 1) return [0, 0];
		const k = this.force * (1 - p) * (1 - p);
		return [Math.sin(t * 0.09) * k, Math.cos(t * 0.11 + 1) * k * 0.8];
	}
}

// ---------- sound ----------
// Short sounds made from oscillators and noise. They only play when gameAudio() allows it (see audio.ts).
let noiseBuffer: AudioBuffer | null = null;
function noise(ctx: AudioContext) {
	if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
	const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
	const d = b.getChannelData(0);
	for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
	noiseBuffer = b;
	return b;
}

export type ToneOptions = { wave?: OscillatorType; volume?: number; delay?: number };
/** A tone that glides from frequency f0 to f1 (Hz) in `duration` seconds. */
export function tone(f0: number, f1: number, duration: number, o: ToneOptions = {}) {
	const ctx = gameAudio();
	if (!ctx) return;
	try {
		const t = ctx.currentTime + (o.delay ?? 0);
		const osc = ctx.createOscillator();
		const g = ctx.createGain();
		osc.type = o.wave ?? 'sine';
		osc.frequency.setValueAtTime(f0, t);
		osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + duration);
		const v = o.volume ?? 0.08;
		g.gain.setValueAtTime(0, t);
		g.gain.linearRampToValueAtTime(v, t + 0.008);
		g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
		osc.connect(g).connect(ctx.destination);
		osc.start(t);
		osc.stop(t + duration + 0.02);
	} catch {
		/* no sound */
	}
}

export type NoiseOptions = { freq?: number; volume?: number; q?: number; dropTo?: number };
/** A burst of filtered noise (bang, explosion, tearing) of `duration` seconds. */
export function noiseBurst(duration: number, o: NoiseOptions = {}) {
	const ctx = gameAudio();
	if (!ctx) return;
	try {
		const t = ctx.currentTime;
		const src = ctx.createBufferSource();
		src.buffer = noise(ctx);
		const f = ctx.createBiquadFilter();
		f.type = 'lowpass';
		f.frequency.setValueAtTime(o.freq ?? 1800, t);
		if (o.dropTo) f.frequency.exponentialRampToValueAtTime(o.dropTo, t + duration);
		f.Q.value = o.q ?? 0.8;
		const g = ctx.createGain();
		g.gain.setValueAtTime(o.volume ?? 0.25, t);
		g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
		src.connect(f).connect(g).connect(ctx.destination);
		src.start(t, Math.random() * 0.5);
		src.stop(t + duration + 0.02);
	} catch {
		/* no sound */
	}
}

// ---------- text ----------
export type BigTextOptions = { alpha?: number; scale?: number; rotate?: number };
/** Big text with a dark outline, for titles inside a game (GREEN LIGHT, CAUGHT!, FINISH). */
export function bigText(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, o: BigTextOptions = {}) {
	c.save();
	c.globalAlpha = o.alpha ?? 1;
	c.translate(x, y);
	if (o.rotate) c.rotate(o.rotate);
	const s = o.scale ?? 1;
	c.scale(s, s);
	c.font = `900 ${Math.round(size)}px system-ui, sans-serif`;
	c.textAlign = 'center';
	c.textBaseline = 'middle';
	c.lineJoin = 'round';
	c.lineWidth = size * 0.16;
	c.strokeStyle = 'rgba(0,0,0,0.7)';
	c.strokeText(text, 0, 0);
	c.fillStyle = color;
	c.fillText(text, 0, 0);
	c.restore();
}

/** Smooth transition from 0 to 1 (smoothstep). */
export const smoothstep = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/** Keep v between a and b. */
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
