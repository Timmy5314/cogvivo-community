import { describe, expect, it } from 'vitest';
import { blend, createRandom, faceFromLandmarks, smoothstep, clamp } from '../src/index.js';

describe('createRandom', () => {
	it('gives the same numbers for the same seed', () => {
		const a = createRandom(123), b = createRandom(123);
		for (let i = 0; i < 100; i++) expect(a()).toBe(b());
	});
	it('gives different numbers for another seed, always in [0, 1)', () => {
		const a = createRandom(1), b = createRandom(2);
		const xs = Array.from({ length: 1000 }, () => a());
		expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
		expect(xs.slice(0, 5)).not.toEqual(Array.from({ length: 5 }, () => b()));
	});
	it('keeps its exact sequence (changing it would break duels between app versions)', () => {
		const r = createRandom(42);
		expect([r(), r(), r()].map((x) => x.toFixed(10))).toEqual(['0.6011037519', '0.4482905590', '0.8524657935']);
	});
});

describe('faceFromLandmarks', () => {
	const landmarks = Array.from({ length: 478 }, (_, i) => ({ x: 0.25 + (i % 10) * 0.01, y: 0.5, z: 0 }));
	it('returns null without a face', () => {
		expect(faceFromLandmarks({}, 640, 480, 300, 400)).toBeNull();
	});
	it('mirrors like a selfie and scales like object-fit: cover', () => {
		const f = faceFromLandmarks({ faceLandmarks: [landmarks], faceBlendshapes: [{ categories: [{ categoryName: 'jawOpen', score: 0.7 }] }] }, 640, 480, 300, 400)!;
		// a 640x480 video covering 300x400: scale 400/480, 533 px wide, centered (offset -116.7)
		const s = 400 / 480, dx = (300 - 640 * s) / 2;
		expect(f.point(0).x).toBeCloseTo(300 - (dx + 0.25 * 640 * s), 6);
		expect(f.point(0).y).toBeCloseTo(200, 6);
		expect(f.blendshapes.jawOpen).toBe(0.7);
	});
});

describe('helpers', () => {
	it('blend averages blendshapes, missing ones count as 0', () => {
		expect(blend({ a: 1, b: 0.5 }, 'a', 'b')).toBe(0.75);
		expect(blend({ a: 1 }, 'a', 'missing')).toBe(0.5);
	});
	it('smoothstep and clamp', () => {
		expect(smoothstep(-1)).toBe(0);
		expect(smoothstep(0.5)).toBe(0.5);
		expect(smoothstep(2)).toBe(1);
		expect(clamp(5, 0, 3)).toBe(3);
	});
});
