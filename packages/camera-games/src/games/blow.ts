import { FaceGame, tintedEmojiSprite } from '../game.js';
import type { Face } from '../face.js';

/**
 * Blow up a balloon: puff out your cheeks (or pucker your lips) to inflate the balloon. When it is full it pops and
 * you score a point; the next balloon gets a random color.
 *
 * The first 1.2 s measure your resting face. Keeping your cheeks puffed fills a balloon in 2.2 s; while you take a
 * breath in between it only slowly loses air.
 */
export class BlowGame extends FaceGame {
	private baseline: number[] = [];
	/** the resting puff level measured during calibration */
	private rest = 0.1;
	/** how full the balloon is, 0-1 */
	private inflation = 0;
	/** hue rotation of the balloon in degrees */
	private hue = 0;
	private blowing = false;
	/** when the last balloon popped */
	private poppedAt: number | null = null;
	hint(t: number) {
		return t < 1200 ? 'calibrate' : 'blow';
	}
	step(t: number, dt: number, face: Face | null) {
		const puff = face ? Math.max(face.blendshapes.cheekPuff ?? 0, (face.blendshapes.mouthPucker ?? 0) * 0.85) : 0;
		if (t < 1200) {
			if (face) this.baseline.push(puff);
			return;
		}
		if (this.baseline.length) {
			// capped at 0.25: a player who already blows during calibration would otherwise never inflate a balloon
			this.rest = Math.min(0.25, this.baseline.reduce((a, b) => a + b, 0) / this.baseline.length);
			this.baseline = [];
		}
		this.blowing = puff > this.rest + 0.2;
		// 2.2 s of blowing per balloon; taking a breath in between is allowed (it deflates slowly)
		this.inflation = Math.max(0, this.inflation + (this.blowing ? dt / 2200 : -dt / 6000));
		if (this.inflation >= 1) {
			this.inflation = 0;
			this.poppedAt = t;
			this.hue = [0, 60, 140, 200, 280][Math.floor(this.rand() * 5)];
			this.score(t, this.W / 2, this.H * 0.42, '💥 +1', '#ff7ac8');
		}
	}
	draw(c: CanvasRenderingContext2D, t: number) {
		const size = this.unit * (0.16 + this.inflation * 0.32);
		const wobble = this.blowing ? Math.sin(t / 40) * 0.04 : Math.sin(t / 400) * 0.06;
		// one large image of the balloon (in its color), scaled: nothing is re-rendered while it grows
		const img = tintedEmojiSprite('🎈', 176, this.hue);
		const k = size / 176;
		const dpr = Math.min(2, devicePixelRatio || 1);
		c.save();
		c.translate(this.W / 2, this.H * 0.42);
		c.rotate(wobble);
		c.drawImage(img, (-img.width / dpr) * k / 2, (-img.height / dpr) * k / 2, (img.width / dpr) * k, (img.height / dpr) * k);
		c.restore();
		if (this.poppedAt !== null && t - this.poppedAt < 400) this.emoji(c, '💥', this.W / 2, this.H * 0.38, this.unit * 0.4 * (0.6 + (t - this.poppedAt) / 1000));
		// how full the balloon is: a bar below it
		const barWidth = this.unit * 0.5;
		c.fillStyle = 'rgba(0,0,0,0.35)';
		c.beginPath();
		c.roundRect(this.W / 2 - barWidth / 2, this.H * 0.72, barWidth, this.unit * 0.025, this.unit * 0.0125);
		c.fill();
		c.fillStyle = '#ff7ac8';
		c.beginPath();
		c.roundRect(this.W / 2 - barWidth / 2, this.H * 0.72, barWidth * Math.min(1, this.inflation), this.unit * 0.025, this.unit * 0.0125);
		c.fill();
		this.drawEffects(c, t);
	}
}
