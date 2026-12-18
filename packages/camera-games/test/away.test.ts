import { describe, expect, it } from 'vitest';
import { AWAY_AFTER, FACE_MAX_AGE, FaceReader, GAME_IDS, advanceGame, createGame, gameDuration, type FaceCamera, type GameId } from '../src/index.js';
import { scriptedFace } from './helpers.js';

const W = 360, H = 480;

/** Plays like a host at 60 Hz, but the player is away (no frames at all) from `leave` to `back` (ms). */
function playWithPause(id: GameId, seed: number, leave: number, back: number, style: 'busy' | 'still' = 'busy') {
	const game = createGame(id, seed, W, H);
	const duration = gameDuration(id);
	let previous = -Infinity;
	for (let t = 0; t < duration + 50; t += 16) {
		if (t > leave && t < back) continue;
		advanceGame(game, previous, t, scriptedFace(t, W, H, style));
		previous = t;
	}
	return game;
}

describe('advanceGame', () => {
	it('steps in pieces of at most 17 ms and never past the end of the game', () => {
		const game = createGame('catch', 1, W, H);
		const seen: [number, number][] = [];
		game.step = (t, dt) => void seen.push([t, dt]);
		advanceGame(game, 100, 150, null);
		expect(seen.map(([t]) => t)).toEqual([117, 134, 150]);
		expect(seen.every(([, dt]) => dt > 0 && dt <= 17)).toBe(true);
		seen.length = 0;
		advanceGame(game, game.duration - 10, game.duration + 500, null);
		expect(seen.at(-1)![0]).toBe(game.duration);
		seen.length = 0;
		advanceGame(game, game.duration + 500, game.duration + 516, null);
		expect(seen).toEqual([]);
	});
	it('does nothing before the start, and plays from 0 on the first frame', () => {
		const game = createGame('catch', 1, W, H);
		const seen: number[] = [];
		game.step = (t) => void seen.push(t);
		advanceGame(game, -Infinity, -2000, null);
		expect(seen).toEqual([]);
		advanceGame(game, -16, 10, null);
		expect(seen).toEqual([10]);
	});
	it('passes the face on a normal frame and no face over a long gap', () => {
		const game = createGame('catch', 1, W, H);
		const faces: unknown[] = [];
		game.step = (_t, _dt, face) => void faces.push(face);
		const face = scriptedFace(0, W, H)!;
		advanceGame(game, 1000, 1016, face);
		advanceGame(game, 1016, 1016 + AWAY_AFTER, face);
		expect(faces.every((f) => f === face)).toBe(true);
		faces.length = 0;
		advanceGame(game, 2000, 2000 + AWAY_AFTER + 1, face);
		expect(faces.length).toBeGreaterThan(0);
		expect(faces.every((f) => f === null)).toBe(true);
	});

	// The bug this guards against: after a pause the old host jumped over the gap in one step, and Laser, Kite and
	// Steer handed out every point of the gap at the same moment. The server then called the result suspicious.
	for (const id of ['laser', 'kite', 'steer'] as const) {
		it(`${id}: a pause scores nothing for the time away`, () => {
			for (const seed of [3, 42, 977]) {
				const game = playWithPause(id, seed, 8000, 14000);
				// up to 600 ms after leaving a gate may still be passed fairly (the last face still counts that long)
				expect(game.points.filter((p) => p > 8700 && p <= 14000)).toEqual([]);
				// and never a burst: at most 2 points within one second
				for (let i = 2; i < game.points.length; i++) expect(game.points[i] - game.points[i - 2]).toBeGreaterThanOrEqual(1000);
			}
		});
	}
	it('blink: leaving ends the game (nobody saw whether the eyes stayed open)', () => {
		const whole = playWithPause('blink', 5, 1e9, 1e9, 'still');
		expect(whole.done).toBe(false);
		expect(whole.points.length).toBe(28);
		const paused = playWithPause('blink', 5, 8000, 12000, 'still');
		expect(paused.done).toBe(true);
		expect(paused.points.length).toBeLessThanOrEqual(8);
	});
	it('blink: without any face there are no points and nobody is out; a face that arrives late plays on from there', () => {
		const none = createGame('blink', 5, W, H);
		for (let t = 0, previous = -Infinity; t <= 30016; previous = t, t += 16) advanceGame(none, previous, t, null);
		expect(none.points).toEqual([]);
		expect(none.done).toBe(false);
		// the face model arrives 6 s into the game: the seconds before it do not count, the rest do, one per second
		const late = createGame('blink', 5, W, H);
		for (let t = 0, previous = -Infinity; t <= 30016; previous = t, t += 16) advanceGame(late, previous, t, t < 6000 ? null : scriptedFace(1000, W, H, 'still'));
		expect(late.done).toBe(false);
		expect(late.points[0]).toBe(6500);
		expect(late.points.length).toBe(24);
		for (let i = 1; i < late.points.length; i++) expect(late.points[i] - late.points[i - 1]).toBe(1000);
	});
	it('every game survives a long pause, with valid point times', () => {
		for (const id of GAME_IDS) {
			const game = playWithPause(id, 11, 4000, 21000);
			for (let i = 0; i < game.points.length; i++) {
				expect(game.points[i]).toBeGreaterThanOrEqual(0);
				expect(game.points[i]).toBeLessThanOrEqual(gameDuration(id));
				if (i) expect(game.points[i]).toBeGreaterThanOrEqual(game.points[i - 1]);
			}
		}
	});
});

describe('FaceReader', () => {
	const landmarks = Array.from({ length: 478 }, (_, i) => ({ x: 0.4 + (i % 10) * 0.01, y: 0.5, z: 0 }));
	const camera = () => {
		const video = { readyState: 4, videoWidth: 640, videoHeight: 480, currentTime: 0 };
		let found = true;
		const cam = {
			video,
			landmarker: { detectForVideo: () => (found ? { faceLandmarks: [landmarks], faceBlendshapes: [{ categories: [] }] } : {}), close() {} }
		} as unknown as FaceCamera;
		return { cam, video, hide: () => (found = false) };
	};
	it('keeps the last face between camera frames, but only for half a second', () => {
		const { cam, video } = camera();
		const reader = new FaceReader(cam);
		video.currentTime = 1;
		const face = reader.read(W, H, 1000);
		expect(face).not.toBeNull();
		// no new camera frame: the same face for a while...
		expect(reader.read(W, H, 1100)).toBe(face);
		expect(reader.read(W, H, 1000 + FACE_MAX_AGE)).toBe(face);
		// ...then nobody knows where the face is (the camera froze, the page went to the background)
		expect(reader.read(W, H, 1000 + FACE_MAX_AGE + 1)).toBeNull();
		expect(reader.read(W, H, 9000)).toBeNull();
		// a new frame brings it back
		video.currentTime = 2;
		expect(reader.read(W, H, 9016)).not.toBeNull();
	});
	it('says "no face" right away when a new frame has none', () => {
		const { cam, video, hide } = camera();
		const reader = new FaceReader(cam);
		video.currentTime = 1;
		expect(reader.read(W, H, 1000)).not.toBeNull();
		hide();
		video.currentTime = 2;
		expect(reader.read(W, H, 1016)).toBeNull();
	});
});
