/**
 * Seeded random numbers (mulberry32).
 *
 * In a duel both players get the same seed from the server, so candy, gates and blocks appear at exactly the same
 * place and time for both of them. Never replace calls to the seeded generator with `Math.random()` in game logic,
 * and never change the order in which a game draws numbers: that would make two players see different games.
 * `Math.random()` is fine for purely visual things such as particles.
 */
export function createRandom(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
