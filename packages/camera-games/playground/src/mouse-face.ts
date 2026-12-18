/**
 * A pretend face you control with the mouse and keyboard, so you can play and test every game without a camera.
 *
 *   move the mouse / finger  → move your head
 *   hold the mouse or Space  → open your mouth
 *   E eyebrows up · F frown · C puff cheeks · P pucker · S smile · B blink · W wink
 *   ← / → or the mouse wheel → tilt your head
 *
 * It builds the same Face object the camera would give, so the games cannot tell the difference.
 */
import type { Face } from '../../src/index.js';

export const MOUSE_KEYS: [string, string][] = [
	['Move the mouse', 'move your head'],
	['Hold mouse / Space', 'open your mouth'],
	['E', 'eyebrows up'],
	['F', 'frown'],
	['C', 'puff cheeks'],
	['P', 'pucker'],
	['S', 'smile'],
	['B', 'blink'],
	['W', 'wink'],
	['← / →', 'tilt your head']
];

export class MouseFace {
	private x = 0.5;
	private y = 0.45;
	private tilt = 0;
	private mouth = false;
	private keys = new Set<string>();
	private cleanup: (() => void) | null = null;

	/** Press or release one of the expression controls (used by keyboard and touch UI). */
	setKey(key: string, pressed: boolean) {
		if (pressed) this.keys.add(key);
		else this.keys.delete(key);
	}

	attach(area: HTMLElement) {
		const move = (e: PointerEvent) => {
			const r = area.getBoundingClientRect();
			this.x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
			this.y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
		};
		const down = (e: PointerEvent) => {
			move(e);
			this.mouth = true;
		};
		const up = () => (this.mouth = false);
		const key = (e: KeyboardEvent, on: boolean) => {
			if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea')) return;
			const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
			if (k === ' ' || k === 'ArrowLeft' || k === 'ArrowRight') e.preventDefault();
			if (on) this.keys.add(k);
			else this.keys.delete(k);
		};
		const keydown = (e: KeyboardEvent) => key(e, true);
		const keyup = (e: KeyboardEvent) => key(e, false);
		const wheel = (e: WheelEvent) => {
			e.preventDefault();
			this.tilt = Math.max(-0.6, Math.min(0.6, this.tilt + e.deltaY * 0.001));
		};
		const blur = () => this.keys.clear();
		area.addEventListener('pointermove', move);
		area.addEventListener('pointerdown', down);
		addEventListener('pointerup', up);
		addEventListener('keydown', keydown);
		addEventListener('keyup', keyup);
		addEventListener('blur', blur);
		area.addEventListener('wheel', wheel, { passive: false });
		this.cleanup = () => {
			area.removeEventListener('pointermove', move);
			area.removeEventListener('pointerdown', down);
			removeEventListener('pointerup', up);
			removeEventListener('keydown', keydown);
			removeEventListener('keyup', keyup);
			removeEventListener('blur', blur);
			area.removeEventListener('wheel', wheel);
		};
	}

	detach() {
		this.cleanup?.();
		this.cleanup = null;
	}

	/** The face for a play area of W x H pixels. */
	read(W: number, H: number, dt: number): Face {
		const k = this.keys;
		// arrow keys tilt the head smoothly and it comes back by itself
		const target = k.has('ArrowLeft') ? -0.45 : k.has('ArrowRight') ? 0.45 : this.tilt;
		this.tilt += (target - this.tilt) * Math.min(1, dt / 120);
		if (!k.has('ArrowLeft') && !k.has('ArrowRight')) this.tilt *= 1 - Math.min(1, dt / 2000);
		const unit = Math.min(W, H);
		const cx = this.x * W;
		const cy = this.y * H;
		const width = unit * 0.42;
		const height = width * 1.3;
		const rot = (dx: number, dy: number) => ({
			x: cx + dx * Math.cos(this.tilt) - dy * Math.sin(this.tilt),
			y: cy + dx * Math.sin(this.tilt) + dy * Math.cos(this.tilt)
		});
		const nose = rot(0, 0);
		const eyeL = rot(-width * 0.3, -height * 0.12);
		const eyeR = rot(width * 0.3, -height * 0.12);
		const top = rot(0, -height * 0.5);
		const chin = rot(0, height * 0.5);
		const mouth = rot(0, height * 0.27);
		const open = this.mouth || k.has(' ');
		const smile = k.has('s') ? 0.9 : 0;
		const blink = k.has('b') ? 1 : 0;
		const blendshapes: Record<string, number> = {
			jawOpen: open ? 0.8 : 0.02,
			browInnerUp: k.has('e') ? 0.9 : 0.05,
			browOuterUpLeft: k.has('e') ? 0.85 : 0.04,
			browOuterUpRight: k.has('e') ? 0.85 : 0.04,
			browDownLeft: k.has('f') ? 0.8 : 0.02,
			browDownRight: k.has('f') ? 0.8 : 0.02,
			cheekPuff: k.has('c') ? 0.85 : 0.02,
			mouthPucker: k.has('p') ? 0.85 : 0.03,
			mouthSmileLeft: smile,
			mouthSmileRight: smile,
			eyeBlinkLeft: Math.max(blink, k.has('w') ? 0.9 : 0.04),
			eyeBlinkRight: blink || 0.04
		};
		return {
			// the landmarks the games use (1 = nose tip, 33/263 = outer eye corners); anything else: the nose
			point: (i: number) => (i === 33 ? eyeL : i === 263 ? eyeR : i === 10 ? top : i === 152 ? chin : nose),
			mouth,
			mouthWidth: width * 0.4 * (smile ? 1.2 : 1),
			width,
			height,
			tilt: this.tilt,
			top,
			chin,
			blendshapes
		};
	}
}
