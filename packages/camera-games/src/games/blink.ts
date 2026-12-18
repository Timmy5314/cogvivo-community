import { FaceGame, DEFAULT_DURATION } from '../game.js';
import { blend, type Face } from '../face.js';
import { CALIBRATION_TIME } from './shared.js';

const DISTRACTIONS = ['🦟', '🐝', '🤡', '👻', '🦋', '💨', '🎉', '🐸'];

/** A distraction that flies across the screen, starting at time `t` at height `y` (0-1 of the height). */
type Flyer = { t: number; emoji: string; y: number; fromLeft: boolean };

/**
 * Who blinks loses: keep your eyes open while distractions fly across the screen. Every second with open eyes is a
 * point. A blink (two camera frames in a row with closed eyes) or looking away for more than 1.2 s ends the game.
 *
 * The first 1.5 s measure how open your eyes normally are, which sets the blink threshold.
 *
 * A second only counts when your face is in view as it ends, and until the first face is seen nobody is out: on a
 * slow connection the face model can arrive after the game has started, and that is not looking away.
 */
export class BlinkGame extends FaceGame {
	private baseline: number[] = [];
	/** above this eye-closed score the eyes count as closed */
	private threshold = 0.45;
	/** how many camera frames in a row the eyes were closed */
	private closedFrames = 0;
	/** how long the face has been out of view (ms) */
	private lostFor = 0;
	/** when the game ended (blinked or looked away) */
	private outAt: number | null = null;
	private flyers: Flyer[] = [];
	private previousFace: Face | null = null;
	/** a face has been in view at least once */
	private seen = false;
	/** the last whole second that was handled (counted, or skipped because no face was in view) */
	private handled = 0;
	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		for (let t = 2500; t < DEFAULT_DURATION; t += 1800 + Math.floor(this.rand() * 1400))
			this.flyers.push({ t, emoji: DISTRACTIONS[Math.floor(this.rand() * DISTRACTIONS.length)], y: 0.2 + this.rand() * 0.6, fromLeft: this.rand() < 0.5 });
	}
	hint(t: number) {
		return t < CALIBRATION_TIME ? 'calibrate' : 'blink';
	}
	step(t: number, dt: number, face: Face | null) {
		if (this.done) return;
		const closed = face ? blend(face.blendshapes, 'eyeBlinkLeft', 'eyeBlinkRight') : 1;
		if (t < CALIBRATION_TIME) {
			if (face) this.baseline.push(closed);
			return;
		}
		if (this.baseline.length) {
			const b = this.baseline.reduce((a, x) => a + x, 0) / this.baseline.length;
			// at least 0.6: a big smile squeezes the eyes to about 0.5 closed, and that is not a blink
			this.threshold = Math.min(0.8, Math.max(0.6, b + 0.35));
			this.baseline = [];
		}
		if (face) this.seen = true;
		// looking away counts as blinking after a short search (otherwise you could dodge the game)
		this.lostFor = face || !this.seen ? 0 : this.lostFor + dt;
		// only count on a new camera frame (step runs more often than frames arrive): two real frames closed = blinked
		// a blink is quicker than two frames on a slow camera: one frame that is clearly closed counts on its own
		let clearlyClosed = false;
		if (face !== this.previousFace) {
			this.previousFace = face;
			this.closedFrames = face && closed > this.threshold ? this.closedFrames + 1 : 0;
			clearlyClosed = !!face && closed > Math.min(0.92, this.threshold + 0.15);
		}
		// looking away for 0.8 s is out (was 1.2 s: long enough to look away, blink and come back for free)
		if (this.closedFrames >= 2 || clearlyClosed || this.lostFor > 800) {
			this.outAt = t;
			this.done = true;
			return;
		}
		const sec = Math.floor((t - CALIBRATION_TIME) / 1000);
		// a point for every second that ends with the face in view; the clock already shows the score, so only sparks
		// around it (no "+1" label)
		while (this.handled < sec) {
			this.handled++;
			if (face) this.score(CALIBRATION_TIME + this.handled * 1000, this.W / 2, this.H * 0.2, '', '#8b7cff');
		}
	}
	draw(c: CanvasRenderingContext2D, t: number) {
		for (const f of this.flyers) {
			const p = (t - f.t) / 1600;
			if (p < 0 || p > 1) continue;
			const x = f.fromLeft ? -this.unit * 0.1 + p * (this.W + this.unit * 0.2) : this.W + this.unit * 0.1 - p * (this.W + this.unit * 0.2);
			this.emoji(c, f.emoji, x, f.y * this.H + Math.sin(p * 18) * this.unit * 0.04, this.unit * 0.14);
		}
		// the clock: seconds survived, or a closed-eyes face once the game is over
		const s = t < CALIBRATION_TIME ? 0 : ((this.outAt ?? t) - CALIBRATION_TIME) / 1000;
		c.save();
		c.font = `900 ${Math.round(this.unit * 0.16)}px system-ui, sans-serif`;
		c.textAlign = 'center';
		c.textBaseline = 'middle';
		c.lineWidth = this.unit * 0.014;
		c.strokeStyle = 'rgba(0,0,0,0.5)';
		const label = this.outAt !== null ? '😑' : s.toFixed(1);
		c.strokeText(label, this.W / 2, this.H * 0.2);
		c.fillStyle = '#fff';
		c.fillText(label, this.W / 2, this.H * 0.2);
		c.restore();
		this.drawEffects(c, t);
	}
}
