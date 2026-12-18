/**
 * The base class of every camera game.
 *
 * A game is drawn on a 2D canvas on top of the player's own (mirrored) camera image. The host calls, every frame:
 *
 *   game.resize(W, H);              // play-area size in CSS pixels (always 3:4 in Cogvivo)
 *   advanceGame(game, previousT, t, face); // t = ms since the start, face = Face or null; see advanceGame below
 *   game.draw(ctx, t, face);
 *   hintText = myTranslations[game.hint(t)];
 *
 * advanceGame() calls `game.step(t, dt, face)` in small steps (dt = ms since the last step).
 *
 * A game scores by calling `this.score(t, x, y)`: that stores the time of the point in `points` (ms since the start,
 * never decreasing). In a duel only those times are sent to the server, which checks them; the player with the most
 * points wins. A game that ends early (crashed, blinked, crossed the finish) sets `done = true`.
 *
 * Emojis are the images: every phone draws them nicely itself and nothing has to be downloaded.
 */
import { createRandom } from './random.js';
import type { Face } from './face.js';

/** How long a game lasts unless it sets its own `duration` (ms). */
export const DEFAULT_DURATION = 30000;

/** A live duel where the two phones send each other messages (Pong, Space battle). */
export type NetLink = {
	role: 'a' | 'b';
	/** true: a real opponent plays at the same time; false: the computer plays the other side */
	live: boolean;
	send: (payload: Record<string, unknown>) => void;
};

/** How a game that ended early is shown: 'out' ("Out!"), 'finish' (a race) or 'self' (the game draws its own ending). */
export type Ending = 'out' | 'finish' | 'self';

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

type Effect = { x: number; y: number; t: number; label: string; color: string };

// Draw an emoji once (with a shadow) and reuse it as an image afterwards: text with a soft shadow is very slow on a
// phone. Sizes are rounded to steps of 4 px so the cache stays small.
const sprites = new Map<string, HTMLCanvasElement>();
export function emojiSprite(e: string, size: number): HTMLCanvasElement {
	const m = Math.max(8, Math.round(size / 4) * 4);
	const dpr = Math.min(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
	const key = e + '|' + m + '|' + dpr;
	const cached = sprites.get(key);
	if (cached) return cached;
	const c = document.createElement('canvas');
	const margin = Math.ceil(m * 0.3);
	c.width = Math.ceil((m + margin * 2) * dpr);
	c.height = Math.ceil((m + margin * 2) * dpr);
	const g = c.getContext('2d')!;
	g.scale(dpr, dpr);
	g.font = `${m}px ${EMOJI_FONT}`;
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	g.shadowColor = 'rgba(0,0,0,0.35)';
	g.shadowBlur = m * 0.12;
	g.shadowOffsetY = m * 0.06;
	g.fillText(e, m / 2 + margin, m / 2 + margin);
	if (sprites.size > 300) sprites.clear();
	sprites.set(key, c);
	return c;
}

// An emoji in another color (the balloons): drawn once through a hue filter.
const tinted = new Map<string, HTMLCanvasElement>();
export function tintedEmojiSprite(e: string, size: number, hue: number): HTMLCanvasElement {
	const source = emojiSprite(e, size);
	if (!hue) return source;
	const key = e + '|' + size + '|' + hue;
	const cached = tinted.get(key);
	if (cached) return cached;
	const c = document.createElement('canvas');
	c.width = source.width;
	c.height = source.height;
	const g = c.getContext('2d')!;
	if ('filter' in g) g.filter = `hue-rotate(${hue}deg)`;
	g.drawImage(source, 0, 0);
	tinted.set(key, c);
	return c;
}

/** A gap between two frames longer than this (ms) was not played: the page was hidden or the phone froze. */
export const AWAY_AFTER = 400;
/** The longest step a game gets (ms): one frame at 60 Hz. */
const MAX_STEP = 17;

/**
 * Moves a game from the previous frame to this one. `from` and `to` are ms since the start of the game; before the
 * first frame, pass `-Infinity` as `from`.
 *
 * The time in between is played in steps of at most 17 ms, so the game runs the same on every screen and nothing is
 * skipped when a frame comes late. A long gap (the player switched apps, a notification covered the page, the phone
 * froze) is played without a face: obstacles that came by in that time count as missed. Jumping over the gap in one
 * step would hand out all its points at the same moment, which looks like cheating to a server that checks the
 * point times, and stepping it with the last face seen would let a player score while away.
 */
export function advanceGame(game: FaceGame, from: number, to: number, face: Face | null) {
	const end = Math.min(to, game.duration);
	let t = Math.max(0, Math.min(from, end));
	const seen = to - from > AWAY_AFTER ? null : face;
	while (t < end && !game.done) {
		const dt = Math.min(MAX_STEP, end - t);
		t += dt;
		// sounds belong to what the player sees: while a long gap is played back, only its last moments make noise
		game.catchingUp = seen === null && end - t > AWAY_AFTER;
		game.step(t, dt, seen);
	}
	game.catchingUp = false;
}

export abstract class FaceGame {
	/** the time of every point, in ms since the start */
	points: number[] = [];
	/** true while advanceGame() plays back a long gap the player did not see: games make no sound then */
	catchingUp = false;
	/** the game ended early (crashed, blinked, finished) */
	done = false;
	/** how long this game lasts (ms) */
	duration = DEFAULT_DURATION;
	/** the opponent's current score (a recording or a live player), for the races */
	opponent = 0;
	/** the camera image, for games that draw the player's own face into the game */
	video: HTMLVideoElement | null = null;
	/** what is shown when the game ends early */
	ending: Ending = 'out';
	/**
	 * Words the game draws on the canvas itself (GREEN LIGHT, CAUGHT!), in the player's language. The host fills
	 * this; see ENGLISH_TEXTS in texts.ts for every key.
	 */
	texts: Record<string, string> = {};
	protected text(key: string, fallback: string) {
		return this.texts[key] || fallback;
	}
	protected effects: Effect[] = [];
	/** seeded random numbers: the same for both players of a duel */
	protected rand: () => number;
	constructor(seed: number, protected W: number, protected H: number) {
		this.rand = createRandom(seed >>> 0);
	}
	/** a message from the other phone (live duels) */
	receive(_payload: Record<string, unknown>, _t: number) {}
	/** extra data for the result, next to the point times (Space battle against the computer: its hits) */
	extra(): Record<string, unknown> | null {
		return null;
	}
	/** the opponent's score when the game knows it itself (Space battle: how often they hit you); null = from the host */
	opponentScore(): number | null {
		return null;
	}
	/** a tap on the play area (Space battle without a microphone: shoot) */
	tap() {}
	resize(W: number, H: number) {
		this.W = W;
		this.H = H;
	}
	/** the short side of the play area: use it for sizes so the game looks the same on every screen */
	protected get unit() {
		return Math.min(this.W, this.H);
	}
	protected score(t: number, x: number, y: number, label = '+1', color = '#ffc83d') {
		const ms = Math.max(0, Math.min(this.duration, Math.round(t)));
		if (this.points.length && ms < this.points[this.points.length - 1]) return;
		this.points.push(ms);
		this.effects.push({ x, y, t, label, color });
		if (this.effects.length > 12) this.effects.shift();
	}
	/** the key of the short instruction at the top (it may change during the game); see ENGLISH_HINTS */
	abstract hint(t: number): string;
	abstract step(t: number, dt: number, face: Face | null): void;
	abstract draw(c: CanvasRenderingContext2D, t: number, face: Face | null): void;

	protected emoji(c: CanvasRenderingContext2D, e: string, x: number, y: number, size: number, rotation = 0) {
		const img = emojiSprite(e, size);
		const dpr = Math.min(2, devicePixelRatio || 1);
		const w = img.width / dpr;
		const h = img.height / dpr;
		const k = size / Math.max(8, Math.round(size / 4) * 4);
		if (!rotation) return void c.drawImage(img, x - (w * k) / 2, y - (h * k) / 2, w * k, h * k);
		c.save();
		c.translate(x, y);
		c.rotate(rotation);
		c.drawImage(img, (-w * k) / 2, (-h * k) / 2, w * k, h * k);
		c.restore();
	}
	/** the "+1" labels and sparks of recent points */
	protected drawEffects(c: CanvasRenderingContext2D, t: number) {
		for (const e of this.effects) {
			const p = (t - e.t) / 700;
			if (p < 0 || p > 1) continue;
			c.save();
			c.globalAlpha = 1 - p;
			c.font = `900 ${Math.round(this.unit * 0.075)}px system-ui, sans-serif`;
			c.textAlign = 'center';
			c.textBaseline = 'middle';
			c.lineWidth = this.unit * 0.012;
			c.strokeStyle = 'rgba(0,0,0,0.55)';
			if (e.label) c.strokeText(e.label, e.x, e.y - p * this.unit * 0.12);
			c.fillStyle = e.color;
			if (e.label) c.fillText(e.label, e.x, e.y - p * this.unit * 0.12);
			// sparks
			for (let k = 0; k < 8; k++) {
				const a = (k / 8) * Math.PI * 2;
				const d = this.unit * (0.03 + p * 0.09);
				c.beginPath();
				c.arc(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, this.unit * 0.008 * (1 - p), 0, Math.PI * 2);
				c.fillStyle = e.color;
				c.fill();
			}
			c.restore();
		}
	}
	/** a shiny 3D ball (balls and targets) */
	protected ball(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
		const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
		g.addColorStop(0, '#ffffff');
		g.addColorStop(0.25, color);
		g.addColorStop(1, 'rgba(0,0,0,0.85)');
		c.save();
		c.beginPath();
		c.ellipse(x, y + r * 0.95, r * 0.8, r * 0.22, 0, 0, Math.PI * 2);
		c.fillStyle = 'rgba(0,0,0,0.25)';
		c.fill();
		c.beginPath();
		c.arc(x, y, r, 0, Math.PI * 2);
		c.fillStyle = g;
		c.fill();
		c.restore();
	}
	/** a block lit from above (gates and obstacles) */
	protected block(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, dark: string) {
		const rad = Math.min(w, h, this.unit * 0.04) * 0.45;
		c.save();
		c.fillStyle = 'rgba(0,0,0,0.28)';
		c.beginPath();
		c.roundRect(x + this.unit * 0.008, y + this.unit * 0.012, w, h, rad);
		c.fill();
		const g = c.createLinearGradient(x, y, x + w, y);
		g.addColorStop(0, dark);
		g.addColorStop(0.35, color);
		g.addColorStop(0.55, color);
		g.addColorStop(1, dark);
		c.fillStyle = g;
		c.beginPath();
		c.roundRect(x, y, w, h, rad);
		c.fill();
		c.fillStyle = 'rgba(255,255,255,0.22)';
		c.beginPath();
		c.roundRect(x + w * 0.12, y + Math.min(h * 0.08, 6), w * 0.16, h - Math.min(h * 0.16, 12), rad);
		c.fill();
		c.restore();
	}
}
