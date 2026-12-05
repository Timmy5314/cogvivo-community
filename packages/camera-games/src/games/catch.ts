import { FaceGame, DEFAULT_DURATION } from '../game.js';
import type { Face, XY } from '../face.js';

const CANDY = ['🍬', '🍩', '🍓', '🍪', '🍫', '🍭', '🍒', '🧁', '🍉', '🍌'];

/**
 * One falling treat: it appears at time `t` at horizontal position `x` (0-1 of the width) and takes `fallTime` ms to
 * fall from above the screen to below it. `wobble` (-1 to 1) sets how much it sways and spins on the way.
 */
type Candy = { t: number; x: number; emoji: string; fallTime: number; caught: boolean; wobble: number };

/**
 * Catch with your mouth: treats fall from the top of the screen. Open your mouth and move your head so a treat falls
 * into it; every treat caught is a point.
 *
 * Tuning: the treats stay away from the edges (further out, the player's face would leave the camera image), the
 * catch zone is a bit more than half the mouth width, and the mouth has to be clearly open. Treats fall faster as the
 * game goes on.
 */
export class CatchGame extends FaceGame {
	private candies: Candy[] = [];
	private mouthOpen = false;
	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		let t = 900;
		while (t < DEFAULT_DURATION - 1400) {
			const progress = t / DEFAULT_DURATION;
			this.candies.push({ t, x: 0.15 + this.rand() * 0.7, emoji: CANDY[Math.floor(this.rand() * CANDY.length)], fallTime: 2350 - progress * 800, caught: false, wobble: this.rand() * 2 - 1 });
			t += 560 + Math.floor(this.rand() * 280);
		}
	}
	/** the catch zone around the mouth (also the ring the player sees) */
	private catchRadius(face: Face) {
		return Math.max(face.mouthWidth * 0.55, this.unit * 0.055);
	}
	hint() {
		return 'catch';
	}
	private position(candy: Candy, t: number): XY {
		const p = (t - candy.t) / candy.fallTime;
		const size = this.unit * 0.12;
		return { x: candy.x * this.W + Math.sin(p * 6 + candy.wobble * 3) * this.unit * 0.02 * candy.wobble, y: -size + p * (this.H + size * 2) };
	}
	step(t: number, _dt: number, face: Face | null) {
		this.mouthOpen = !!face && (face.blendshapes.jawOpen ?? 0) > 0.26;
		if (!face || !this.mouthOpen) return;
		const radius = this.catchRadius(face);
		for (const candy of this.candies) {
			if (candy.caught || t < candy.t || t > candy.t + candy.fallTime) continue;
			const p = this.position(candy, t);
			if (Math.hypot(p.x - face.mouth.x, p.y - face.mouth.y) < radius) {
				candy.caught = true;
				this.score(t, face.mouth.x, face.mouth.y - this.unit * 0.06);
			}
		}
	}
	draw(c: CanvasRenderingContext2D, t: number, face: Face | null) {
		for (const candy of this.candies) {
			if (candy.caught || t < candy.t || t > candy.t + candy.fallTime) continue;
			const p = this.position(candy, t);
			this.emoji(c, candy.emoji, p.x, p.y, this.unit * 0.12, Math.sin((t - candy.t) / 300 + candy.wobble) * 0.3);
		}
		if (face) {
			// the catch zone: a dashed ring around the mouth, bright while the mouth is open
			c.save();
			c.beginPath();
			c.arc(face.mouth.x, face.mouth.y, this.catchRadius(face), 0, Math.PI * 2);
			c.lineWidth = this.unit * 0.008;
			c.setLineDash([this.unit * 0.02, this.unit * 0.014]);
			c.strokeStyle = this.mouthOpen ? 'rgba(255,200,61,0.95)' : 'rgba(255,255,255,0.45)';
			c.stroke();
			c.restore();
		}
		this.drawEffects(c, t);
	}
}
