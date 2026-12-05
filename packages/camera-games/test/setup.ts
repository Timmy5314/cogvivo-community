// A tiny fake canvas, so the games can draw in Node without a browser. Every drawing call is accepted and ignored;
// gradients get a dummy addColorStop. That is enough to run the game logic (scoring, timing, randomness).
const ctx = (): CanvasRenderingContext2D =>
	new Proxy({} as Record<string | symbol, unknown>, {
		has: () => true,
		get(target, key) {
			if (key in target) return target[key];
			if (typeof key === 'string' && /Gradient$/.test(key)) return () => ({ addColorStop() {} });
			if (key === 'measureText') return (s: string) => ({ width: s.length * 10 });
			return () => {};
		},
		set(target, key, value) {
			target[key] = value;
			return true;
		}
	}) as unknown as CanvasRenderingContext2D;

const canvas = () => ({ width: 300, height: 150, style: {}, getContext: () => ctx() });

Object.assign(globalThis, {
	document: { createElement: (tag: string) => (tag === 'canvas' ? canvas() : {}) },
	devicePixelRatio: 1
});

export const fakeContext = ctx;
