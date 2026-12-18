<script lang="ts">
	// The playground: pick a game, play it with your camera (or with the mouse), and look at what the game sees.
	// It is also a small example of how a host app runs a game: see the frame loop in play().
	import { onDestroy } from 'svelte';
	import {
		GAME_IDS,
		GAME_INFO,
		ENGLISH_HINTS,
		ENGLISH_TEXTS,
		ENGLISH_UI,
		FaceReader,
		advanceGame,
		SpaceGame,
		createGame,
		gameDuration,
		isLiveGame,
		usesMicrophone,
		openMicrophone,
		closeMicrophone,
		cameraPreview,
		startFaceCamera,
		stopFaceCamera,
		trackerStatus,
		type Face,
		type FaceGame,
		type GameId
	} from '../../src/index.js';
	import { MouseFace, MOUSE_KEYS } from './mouse-face.js';

	const REPO = 'https://github.com/Timmy5314/cogvivo-community';
	const startId = (() => {
		const h = location.hash.slice(1);
		return (GAME_IDS as readonly string[]).includes(h) ? (h as GameId) : 'catch';
	})();

	let gameId = $state<GameId>(startId);
	let input = $state<'camera' | 'mouse'>('mouse');
	let seed = $state(Math.floor(Math.random() * 1e6));
	let useMic = $state(false);
	let debug = $state(false);

	let area = $state<HTMLDivElement>();
	let canvas = $state<HTMLCanvasElement>();
	let phase = $state<'idle' | 'countdown' | 'playing' | 'done'>('idle');
	let countdown = $state(0);
	let score = $state(0);
	let remaining = $state(0);
	let hint = $state('');
	let message = $state('');
	let ended = $state('');
	let points = $state<number[]>([]);
	let fps = $state(0);
	let stats = $state('');
	let shapes = $state<[string, number][]>([]);

	const info = $derived(GAME_INFO[gameId]);

	let raf = 0;
	let video: HTMLVideoElement | null = null;
	const mouse = new MouseFace();
	const TOUCH_KEYS: [string, string][] = [
		['😮', ' '],
		['🤨', 'e'],
		['😗', 'p'],
		['🐡', 'c'],
		['😉', 'w'],
		['😑', 'b']
	];

	function stop() {
		cancelAnimationFrame(raf);
		mouse.detach();
		video?.remove();
		video = null;
		stopFaceCamera();
		closeMicrophone();
	}
	onDestroy(stop);

	function pick(id: GameId) {
		if (phase === 'playing' || phase === 'countdown') stop();
		gameId = id;
		history.replaceState(null, '', '#' + id);
		phase = 'idle';
		points = [];
		score = 0;
	}

	async function play() {
		stop();
		if (!area || !canvas) return;
		const id = gameId;
		phase = 'countdown';
		message = '';
		ended = '';
		points = [];
		score = 0;
		hint = '';

		// 1. the face: from the camera (MediaPipe in the browser) or from the mouse
		let reader: FaceReader | null = null;
		if (input === 'camera') {
			message = ENGLISH_UI.startingCamera;
			void cameraPreview().then((v) => v && show(v));
			const cam = await startFaceCamera();
			if (!cam) {
				message = ENGLISH_UI.noCamera + ' Switch to "Mouse" to play without a camera.';
				phase = 'idle';
				return;
			}
			show(cam.video);
			reader = new FaceReader(cam);
			message = '';
		} else mouse.attach(area);

		// 2. the game; a live game without a NetLink plays against the computer
		const W0 = area.clientWidth, H0 = area.clientHeight;
		const game: FaceGame = createGame(id, seed, W0, H0);
		game.texts = { ...ENGLISH_TEXTS };
		if (game instanceof SpaceGame) {
			game.micReady = !(usesMicrophone(id) && useMic);
			if (usesMicrophone(id) && useMic)
				void openMicrophone().then((m) => {
					game.mic = m;
					game.micReady = true;
				});
		}
		const duration = gameDuration(id);
		const start = performance.now() + 3000; // 3 s countdown
		let last = performance.now();
		let previousT = -Infinity; // game time of the previous frame
		let face: Face | null = null;
		let missing = 0;
		let doneAt = -1;
		let frames = 0, fpsFrom = performance.now();
		area.onpointerdown = () => game.tap();

		// 3. the frame loop: resize, read the face, step, draw
		const frame = (now: number) => {
			raf = requestAnimationFrame(frame);
			if (!area || !canvas) return;
			const W = area.clientWidth, H = area.clientHeight;
			const dpr = Math.min(2, devicePixelRatio || 1);
			if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
				canvas.width = Math.round(W * dpr);
				canvas.height = Math.round(H * dpr);
			}
			const t = now - start;
			const dt = Math.min(120, now - last);
			last = now;
			game.resize(W, H);
			game.video = video;
			face = reader ? reader.read(W, H) : mouse.read(W, H, dt);
			missing = face ? 0 : missing + dt;
			if (input === 'camera' && phase !== 'done') message = missing > 700 ? ENGLISH_UI.noFace : '';
			game.opponent = Math.floor(Math.max(0, t) / 1500); // a pretend opponent for the race bars
			countdown = t < 0 ? Math.ceil(-t / 1000) : 0;
			if (t >= 0 && phase === 'countdown') phase = 'playing';
			if (t >= 0 && phase === 'playing') {
				// small steps, so a slow frame does not let a ball fly through a wall; a long gap (the tab was hidden) is
				// played without a face
				advanceGame(game, previousT, t, face);
			}
			previousT = t;
			hint = ENGLISH_HINTS[game.hint(Math.max(0, t))] ?? '';
			const c = canvas.getContext('2d')!;
			c.setTransform(dpr, 0, 0, dpr, 0, 0);
			c.clearRect(0, 0, W, H);
			if (t >= 0) game.draw(c, doneAt >= 0 && game.ending !== 'out' ? t : Math.min(t, duration), face);
			score = game.points.length;
			remaining = Math.max(0, duration - Math.max(0, t));
			if (game.done && doneAt < 0) {
				doneAt = now;
				if (game.ending === 'out') ended = ENGLISH_UI.out;
			}
			if (phase === 'playing' && ((doneAt >= 0 && (game.ending === 'out' || now - doneAt > 1500)) || t >= duration)) {
				phase = 'done';
				points = [...game.points];
			}
			// debug numbers, a few times per second
			frames++;
			if (now - fpsFrom > 500) {
				fps = Math.round((frames * 1000) / (now - fpsFrom));
				frames = 0;
				fpsFrom = now;
				if (debug) {
					const s = reader?.detector.stats;
					stats = s
						? `model ${trackerStatus.delegate ?? '…'} · detect ${Math.round(s.detectMs)} ms · ${s.faces}/${s.calls} frames with a face${s.errors ? ` · ${s.errors} errors` : ''}`
						: 'mouse face';
					shapes = face
						? Object.entries(face.blendshapes)
								.filter(([, v]) => v > 0.05)
								.sort((a, b) => b[1] - a[1])
								.slice(0, 8)
						: [];
				}
			}
		};
		raf = requestAnimationFrame(frame);
	}

	function show(v: HTMLVideoElement) {
		if (!area || video === v) return;
		video = v;
		v.className = 'video';
		area.insertBefore(v, area.firstChild);
	}

	const secs = (ms: number) => (ms / 1000).toFixed(1);
</script>

<header>
	<div class="brand">
		<span class="logo" aria-hidden="true">🎮</span>
		<div>
			<h1>Camera games playground</h1>
			<p>Party games you play with your face. Everything runs in your browser; your camera image never leaves your device.</p>
		</div>
	</div>
	<nav>
		<a href={REPO}>Source on GitHub</a>
		<a href="https://cogvivo.com">Duel friends on cogvivo.com</a>
	</nav>
</header>

<main>
	<section class="games" aria-label="Games">
		{#each GAME_IDS as id (id)}
			<button class:active={id === gameId} onclick={() => pick(id)} style:--c={GAME_INFO[id].color}>
				<span class="icon" aria-hidden="true">{GAME_INFO[id].icon}</span>
				<span class="name">{GAME_INFO[id].name}</span>
				{#if isLiveGame(id)}<span class="tag">vs computer</span>{/if}
			</button>
		{/each}
	</section>

	<section class="stage">
		<div class="area" bind:this={area} role="application" aria-label={hint || info.name}>
			<canvas bind:this={canvas} aria-hidden="true"></canvas>
			{#if hint && !countdown && phase === 'playing'}<p class="hint">{hint}</p>{/if}
			{#if phase === 'playing' || phase === 'done'}<span class="score">{score}</span><span class="time">{secs(remaining)} s</span>{/if}
			{#if countdown}<span class="countdown">{countdown}</span>{/if}
			{#if ended}<p class="ended">{ended}</p>{/if}
			{#if message}<p class="message">{message}</p>{/if}
			{#if phase === 'idle' || phase === 'done'}
				<div class="cover">
					<span class="big" aria-hidden="true">{info.icon}</span>
					<h2>{info.name}</h2>
					{#if phase === 'done'}
						<p class="result"><b>{points.length}</b> {info.unit.toLowerCase()}</p>
					{:else}
						<p>{info.rules}</p>
					{/if}
					<button class="play" onclick={play}>{phase === 'done' ? 'Play again' : 'Play'}</button>
				</div>
			{/if}
		</div>
		{#if input === 'mouse'}
			<div class="touch-controls" aria-label="Mouse face expressions">
				{#each TOUCH_KEYS as [label, key] (key)}
					<button
						type="button"
						aria-label={`Hold ${label}`}
						onpointerdown={(event) => { event.preventDefault(); mouse.setKey(key, true); }}
						onpointerup={() => mouse.setKey(key, false)}
						onpointercancel={() => mouse.setKey(key, false)}
						onpointerleave={() => mouse.setKey(key, false)}>{label}</button>
				{/each}
			</div>
		{/if}

		<div class="controls">
			<fieldset>
				<legend>Play with</legend>
				<label><input type="radio" bind:group={input} value="mouse" /> Mouse</label>
				<label><input type="radio" bind:group={input} value="camera" /> Camera</label>
			</fieldset>
			<label class="seed">Seed <input type="number" bind:value={seed} min="0" /></label>
			{#if usesMicrophone(gameId)}<label><input type="checkbox" bind:checked={useMic} /> Shoot with your voice</label>{/if}
			<label><input type="checkbox" bind:checked={debug} /> Debug</label>
		</div>

		{#if input === 'mouse'}
			<dl class="keys">
				{#each MOUSE_KEYS as [k, what] (k)}<div><dt>{k}</dt><dd>{what}</dd></div>{/each}
			</dl>
		{/if}

		{#if debug}
			<div class="debug">
				<p>{fps} fps · {stats} · seed {seed}</p>
				{#each shapes as [n, v] (n)}
					<div class="bar"><span>{n}</span><i style:inline-size="{Math.round(v * 100)}%"></i><b>{v.toFixed(2)}</b></div>
				{/each}
				{#if points.length}<p>Point times (ms): {points.join(', ')}</p>{/if}
			</div>
		{/if}
	</section>
</main>

<footer>
	<p>
		Want to make a game better, or add a new one? Read <a href="{REPO}/blob/main/packages/camera-games/README.md">how the games work</a> and
		<a href="{REPO}/blob/main/CONTRIBUTING.md">how to contribute</a>. © 2026 Tim Wijnands · Cogvivo™
	</p>
</footer>

<style>
	:global(:root) {
		--bg: #0f1016;
		--panel: #191b24;
		--line: #2a2d3a;
		--text: #f2f3f7;
		--muted: #a2a6b8;
		--accent: #ff3b5c;
		color-scheme: dark;
	}
	:global(body) {
		margin: 0;
		background: var(--bg);
		color: var(--text);
		font: 15px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif;
	}
	:global(a) {
		color: #8fb4ff;
	}
	header,
	main,
	footer {
		max-inline-size: 1100px;
		margin-inline: auto;
		padding-inline: 16px;
	}
	header {
		display: flex;
		flex-wrap: wrap;
		gap: 12px 24px;
		align-items: center;
		justify-content: space-between;
		padding-block: 20px 8px;
	}
	.brand {
		display: flex;
		gap: 12px;
		align-items: center;
	}
	.logo {
		font-size: 40px;
	}
	h1 {
		margin: 0;
		font-size: 22px;
	}
	header p {
		margin: 2px 0 0;
		color: var(--muted);
	}
	nav {
		display: flex;
		gap: 16px;
		flex-wrap: wrap;
	}
	main {
		display: grid;
		grid-template-columns: 260px 1fr;
		gap: 20px;
		padding-block: 12px 24px;
	}
	.games {
		display: grid;
		gap: 6px;
		align-content: start;
	}
	.games button {
		display: flex;
		gap: 10px;
		align-items: center;
		padding: 8px 12px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--panel);
		color: var(--text);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.games button.active {
		border-color: var(--c);
		box-shadow: inset 4px 0 0 var(--c);
	}
	.icon {
		font-size: 22px;
	}
	.name {
		flex: 1;
	}
	.tag {
		font-size: 11px;
		color: var(--muted);
	}
	.stage {
		display: grid;
		gap: 12px;
		justify-items: center;
		align-content: start;
	}
	.area {
		position: relative;
		inline-size: min(100%, 480px, calc((100dvh - 220px) * 0.75));
		aspect-ratio: 3 / 4;
		overflow: hidden;
		border-radius: 22px;
		background: radial-gradient(circle at 50% 35%, #2a2d3a, #0d0d12);
		touch-action: none;
		user-select: none;
	}
	.area :global(.video) {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		transform: scaleX(-1);
	}
	canvas {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
	}
	.hint {
		position: absolute;
		inset-inline: 12px;
		inset-block-start: 12px;
		margin: 0 auto;
		inline-size: max-content;
		max-inline-size: calc(100% - 24px);
		padding: 6px 14px;
		border-radius: 999px;
		background: rgb(0 0 0 / 0.55);
		font-weight: 800;
		text-align: center;
	}
	.score,
	.time {
		position: absolute;
		inset-block-end: 10px;
		font-weight: 900;
		text-shadow: 0 2px 8px rgb(0 0 0 / 0.6);
		font-variant-numeric: tabular-nums;
	}
	.score {
		inset-inline-end: 14px;
		font-size: 44px;
		line-height: 1;
	}
	.time {
		inset-inline-start: 14px;
		font-size: 16px;
	}
	.countdown {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		font: 900 120px/1 system-ui, sans-serif;
		text-shadow: 0 4px 24px rgb(0 0 0 / 0.6);
		background: rgb(0 0 0 / 0.25);
	}
	.ended,
	.message {
		position: absolute;
		inset-inline: 16px;
		margin: 0;
		padding: 10px 14px;
		border-radius: 14px;
		background: rgb(0 0 0 / 0.65);
		font-weight: 800;
		text-align: center;
	}
	.ended {
		inset-block-start: 40%;
		background: var(--accent);
		font-size: 20px;
	}
	.message {
		inset-block-end: 16px;
	}
	.cover {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 8px;
		padding: 24px;
		text-align: center;
		background: rgb(10 10 16 / 0.72);
	}
	.cover h2 {
		margin: 0;
	}
	.cover p {
		margin: 0;
		color: var(--muted);
		max-inline-size: 34ch;
	}
	.big {
		font-size: 64px;
	}
	.result b {
		font-size: 40px;
		color: var(--text);
	}
	.play {
		margin-block-start: 8px;
		padding: 12px 32px;
		border: 0;
		border-radius: 999px;
		background: var(--accent);
		color: #fff;
		font: 800 17px/1 system-ui, sans-serif;
		cursor: pointer;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 20px;
		align-items: center;
		justify-content: center;
	}
	fieldset {
		display: flex;
		gap: 12px;
		margin: 0;
		padding: 4px 12px;
		border: 1px solid var(--line);
		border-radius: 10px;
	}
	legend {
		color: var(--muted);
		font-size: 12px;
	}
	.seed input {
		inline-size: 8em;
		margin-inline-start: 6px;
		padding: 4px 6px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--panel);
		color: var(--text);
		font: inherit;
	}
	.keys {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
		justify-content: center;
		max-inline-size: 560px;
		margin: 0;
		color: var(--muted);
		font-size: 13px;
	}
	.touch-controls {
		display: flex;
		justify-content: center;
		gap: 8px;
		width: min(100%, 360px);
	}
	.touch-controls button {
		min-width: 42px;
		min-height: 42px;
		padding: 6px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--panel);
		font-size: 21px;
		touch-action: none;
		user-select: none;
	}
	.touch-controls button:active {
		background: var(--accent);
	}
	.keys div {
		display: flex;
		gap: 5px;
	}
	.keys dt {
		color: var(--text);
		font-weight: 700;
	}
	.keys dd {
		margin: 0;
	}
	.debug {
		inline-size: min(100%, 480px);
		padding: 10px 12px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--panel);
		font-size: 13px;
	}
	.debug p {
		margin: 0 0 6px;
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	.bar {
		display: grid;
		grid-template-columns: 150px 1fr 40px;
		gap: 8px;
		align-items: center;
	}
	.bar i {
		display: block;
		block-size: 6px;
		border-radius: 3px;
		background: var(--accent);
	}
	.bar b {
		font-weight: 600;
		text-align: end;
		font-variant-numeric: tabular-nums;
	}
	footer {
		padding-block: 8px 32px;
		color: var(--muted);
		font-size: 13px;
	}
	@media (max-width: 760px) {
		main {
			grid-template-columns: 1fr;
		}
		.games {
			grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		}
	}
</style>
