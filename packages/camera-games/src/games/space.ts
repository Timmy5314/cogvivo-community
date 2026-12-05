import { FaceGame, type NetLink } from '../game.js';
import type { Face } from '../face.js';
import { Particles, Shake, smoothstep, glow, bigText, clamp, noiseBurst, tone, beam } from '../fx.js';
import { createRandom } from '../random.js';
import type { Microphone } from '../microphone.js';

/** How long a Space battle lasts (ms). */
export const SPACE_DURATION = 60000;
const FIELD_HEIGHT = 4 / 3; // height of the shared field (its width is 1)
const MAX_HP = 100;
const DAMAGE = 10;
const SHOT_SPEED = 1.25; // field widths per second
const SHOT_RADIUS = 0.016;
const SHIP_RADIUS = 0.058; // hit radius of a ship
const RELOAD_MS = 180; // minimum time between two of my shots
const POSITION_INTERVAL = 110; // how often my position is sent to the other phone (ms)
const NO_DAMAGE_MS = 600; // in the last ms a shot does no damage: the hit message would reach the other phone too late
const STOP_SHOOTING_MS = 1200; // and this long before the end you can no longer shoot
const RESEND_MS = 150; // a hit message is sent again after this many ms, in case the first one gets lost
const HEAD_GAIN = 2.4; // the ship moves this many times as far sideways as your head
// The computer opponent. Tuned so that a weak player usually loses, an average player wins about half the time and a
// good player wins.
const BOT_SPEED = 0.75; // sideways speed (field widths per second)
const BOT_DODGE = 0.85; // chance that it notices a shot coming at it and moves aside
const BOT_SPREAD = 0.4; // how far from your x it hangs around (width of that range)
const BOT_SHOT_DELAY = [450, 550]; // next shot decision after 450 ms plus up to another 550 ms
const BOT_AIM = 0.16; // it fires when it is at most this far beside you (otherwise with a 30 % chance)
const BOT_SALVO = 0.3; // chance of a second shot right after the first (so you have to move further aside)

type Shot = { id: number; x: number; y: number; vy: number; t0: number; from: 'me' | 'them'; gone: boolean; pending: boolean };

/**
 * Space battle: a live duel between two spaceships, 60 seconds.
 *
 * Both players fly in the same field at the same time: your ship at the bottom, the opponent's at the top (player b
 * sees the field rotated half a turn, so they are at the bottom too).
 * - Steer with your head: sideways moves the ship sideways, up and down moves it forward and back within your half.
 * - Shoot by shouting "pew": every shout is one laser shot straight ahead (see Microphone). Without a microphone you
 *   tap the screen instead.
 * - Both ships start with 100 HP and a hit costs 10. A ship at 0 explodes and loses. After 60 s the player with the
 *   most HP left wins (which is whoever hit more often).
 *
 * Fair despite network lag: each phone only decides about its OWN ship. When I shoot I send the shot (position and
 * time) to the other phone, which moves it forward to the present and checks whether it hits; if it does, it sends
 * "hit" back with its HP, and only then does the hit count for me. In the last 0.6 s shots do no damage, because a
 * last-moment hit would reach the other phone too late.
 *
 * Without a real opponent (a practice game) the computer flies the other ship; its hits are included in the result
 * through extra().
 *
 * Scoring: each of your hits is one point time (the server accepts at most 10, and at most 4 per second).
 */
export class SpaceGame extends FaceGame {
	private net: NetLink = { role: 'a', live: false, send: () => {} };
	mic: Microphone | null = null;
	micReady = false; // the microphone permission question has been answered (yes or no)
	private myX = 0.5;
	private myY = FIELD_HEIGHT - 0.26;
	private theirX = 0.5;
	private theirY = 0.26;
	private theirTarget = { x: 0.5, y: 0.26 };
	private myHp = MAX_HP;
	private theirHp = MAX_HP;
	private shots: Shot[] = [];
	private nextId = 1;
	private lastShot = -1e9;
	private lastPositionSent = -1e9;
	private countedHits = new Set<number>(); // my shots that hit the opponent
	private hitBy = new Set<number>(); // the opponent's shots that hit me
	private resends: { at: number; payload: Record<string, unknown> }[] = [];
	private botHits: number[] = [];
	private botNextShot = 2200;
	private botTargetX = 0.5;
	private botSalvoAt = -1;
	private botRand: () => number;
	private destroyed: { who: 'me' | 'them'; t: number } | null = null;
	private sparks = new Particles(360);
	private shake = new Shake();
	private stars: { x: number; y: number; z: number }[] = [];
	private nebula: HTMLCanvasElement | null = null;
	private nebulaSize = '';
	private lastDraw = 0;
	private pews: { t: number; x: number; y: number; rotation: number }[] = [];
	private myFlash = -1e9;
	private theirFlash = -1e9;
	private seenThreats = new Set<string>();
	private taps = 0; // taps on the screen (without a microphone)

	constructor(seed: number, W: number, H: number) {
		super(seed, W, H);
		this.duration = SPACE_DURATION;
		this.ending = 'self';
		// the computer opponent draws from its own seeded generator
		this.botRand = createRandom((seed ^ 0x5bd1e995) >>> 0);
		for (let i = 0; i < 70; i++) this.stars.push({ x: Math.random(), y: Math.random() * FIELD_HEIGHT, z: 0.3 + Math.random() * 0.7 });
	}
	connect(net: NetLink) {
		this.net = net;
	}
	hint(t: number) {
		// only at the start: after that the hint bar would cover the opponent's HP bar
		if (t > 5000) return '';
		return this.mic || !this.micReady ? 'space' : 'space.tap';
	}
	private get isPlayerA() {
		return this.net.role === 'a';
	}
	/** is y beyond the opponent's edge of the shared field (a plays at the bottom, b at the top)? */
	private isTowardsThem(y: number) {
		return this.isPlayerA ? y < 0 : y > FIELD_HEIGHT;
	}
	opponentScore() {
		return this.hitBy.size;
	}
	extra() {
		// The keys of this object are a stable protocol read by the server: do not rename them.
		return this.net.live ? null : { b: [...this.botHits] };
	}
	/** a tap on the screen: shoot without a microphone */
	tap() {
		if (this.micReady && !this.mic) this.taps++;
	}

	/** send now and once more a little later (the other phone ignores duplicates by id) */
	private sendWithRetry(t: number, payload: Record<string, unknown>) {
		if (!this.net.live) return;
		this.net.send(payload);
		this.resends.push({ at: t + RESEND_MS, payload });
	}

	// Messages between the phones. Their keys and values are a stable protocol between app versions; do not rename them:
	//   { pg: 1, k: 'p', x, y }        my ship's position (x, y rounded to 3 decimals)
	//   { pg: 1, k: 's', id, x, y, t } I fired a shot (start position and time)
	//   { pg: 1, k: 'r', id, hp }      your shot `id` hit me; my HP is now `hp`
	receive(payload: Record<string, unknown>, t: number) {
		if (payload.pg !== 1) return;
		if (payload.k === 'p' && typeof payload.x === 'number' && typeof payload.y === 'number') {
			this.theirTarget = { x: clamp(payload.x, 0, 1), y: clamp(payload.y, 0, FIELD_HEIGHT) };
		} else if (payload.k === 's') {
			// the opponent fired: that shot flies towards me
			const id = Number(payload.id), x = Number(payload.x), y = Number(payload.y), t0 = Number(payload.t);
			if (![id, x, y, t0].every(Number.isFinite) || this.shots.some((s) => s.from === 'them' && s.id === id)) return;
			const vy = this.isPlayerA ? SHOT_SPEED : -SHOT_SPEED;
			const shot: Shot = { id, x, y, vy, t0: t, from: 'them', gone: false, pending: false };
			// catch up with the time the message spent on the way
			shot.y += vy * (clamp(t - t0, 0, 500) / 1000);
			this.shots.push(shot);
			this.theirFlash = t;
		} else if (payload.k === 'r') {
			// my shot hit them
			const id = Number(payload.id);
			if (!Number.isFinite(id) || this.countedHits.has(id)) return;
			this.countedHits.add(id);
			const hp = Number(payload.hp);
			this.theirHp = Number.isFinite(hp) ? Math.min(this.theirHp, clamp(hp, 0, MAX_HP)) : this.theirHp - DAMAGE;
			const shot = this.shots.find((x) => x.from === 'me' && x.id === id);
			if (shot) shot.gone = true;
			this.hit(t, 'them');
			if (this.theirHp <= 0 && !this.destroyed) this.explode(t, 'them');
		}
	}

	/** a hit: scores (when I was the one who hit), sparks and sound */
	private hit(t: number, who: 'me' | 'them') {
		const [x, y] = who === 'me' ? [this.myX, this.myY] : [this.theirX, this.theirY];
		const px = this.screenX(x), py = this.screenY(y);
		if (who === 'them') {
			this.score(t, px, py - this.unit * 0.06, '-10', '#7df9ff');
			this.theirFlash = t;
			this.sparks.burst(t, px, py, 18, this.unit * 1.3, 'rgba(160,240,255,1)', { size: this.unit * 0.007, life: 450 });
			this.sparks.burst(t, px, py, 6, this.unit * 0.4, 'rgba(120,120,160,1)', { kind: 'smoke', size: this.unit * 0.02, life: 700 });
			noiseBurst(0.25, { freq: 1400, dropTo: 300, volume: 0.16 });
		} else {
			this.myFlash = t;
			this.shake.hit(t, this.unit * 0.03, 380);
			this.sparks.burst(t, px, py, 22, this.unit * 1.5, 'rgba(255,140,80,1)', { size: this.unit * 0.008, life: 500 });
			this.sparks.burst(t, px, py, 8, this.unit * 0.4, 'rgba(90,90,110,1)', { kind: 'smoke', size: this.unit * 0.022, life: 800 });
			noiseBurst(0.35, { freq: 900, dropTo: 120, volume: 0.28 });
		}
		// don't let the game's own bang count as a shout
		this.mic?.mute(t, 260);
	}
	private explode(t: number, who: 'me' | 'them') {
		this.destroyed = { who, t };
		this.done = true;
		const [x, y] = who === 'me' ? [this.myX, this.myY] : [this.theirX, this.theirY];
		const px = this.screenX(x), py = this.screenY(y);
		for (const color of ['rgba(255,220,120,1)', 'rgba(255,120,60,1)', 'rgba(255,255,255,1)']) this.sparks.burst(t, px, py, 30, this.unit * 2.2, color, { size: this.unit * 0.01, life: 900 });
		this.sparks.burst(t, px, py, 14, this.unit * 0.9, who === 'me' ? 'rgba(255,200,90,1)' : 'rgba(120,160,255,1)', { kind: 'shard', size: this.unit * 0.02, life: 1200 });
		this.sparks.burst(t, px, py, 12, this.unit * 0.5, 'rgba(80,80,100,1)', { kind: 'smoke', size: this.unit * 0.04, life: 1400 });
		this.shake.hit(t, this.unit * 0.05, 700);
		noiseBurst(0.9, { freq: 700, dropTo: 60, volume: 0.4 });
		this.mic?.mute(t, 900);
	}

	/** from the shared field to my screen: player b sees it rotated half a turn */
	private screenX(x: number) {
		return (this.isPlayerA ? x : 1 - x) * this.W;
	}
	private screenY(y: number) {
		return ((this.isPlayerA ? y : FIELD_HEIGHT - y) / FIELD_HEIGHT) * this.H;
	}
	/** a y inside my half of the shared field */
	private myZoneY(f: number) {
		// f: 0 = as far forward as possible, 1 = as far back as possible
		const fromBottom = FIELD_HEIGHT - 0.42 + 0.32 * f; // for player a: from 0.91 to 1.23
		return this.isPlayerA ? fromBottom : FIELD_HEIGHT - fromBottom;
	}

	private fire(t: number, from: 'me' | 'them') {
		const [x, y] = from === 'me' ? [this.myX, this.myY] : [this.theirX, this.theirY];
		// as player a my shots go up (smaller y) and the opponent's (or the computer's) come down towards me
		const up = from === 'me' ? this.isPlayerA : !this.isPlayerA;
		const vy = up ? -SHOT_SPEED : SHOT_SPEED;
		const nose = up ? -SHIP_RADIUS : SHIP_RADIUS;
		const id = from === 'me' ? this.nextId++ : 100000 + this.nextId++;
		const shot: Shot = { id, x, y: y + nose, vy, t0: t, from, gone: false, pending: false };
		this.shots.push(shot);
		if (from === 'me') {
			this.lastShot = t;
			tone(1500, 300, 0.16, { wave: 'square', volume: 0.035 });
			this.pews.push({ t, x: this.screenX(x), y: this.screenY(y), rotation: (Math.random() - 0.5) * 0.5 });
			if (this.net.live) this.net.send({ pg: 1, k: 's', id, x: Math.round(x * 1000) / 1000, y: Math.round(shot.y * 1000) / 1000, t: Math.round(t) });
		} else {
			tone(900, 200, 0.14, { wave: 'sawtooth', volume: 0.025 });
			this.theirFlash = t;
		}
	}

	step(t: number, dt: number, face: Face | null) {
		if (this.done) return;
		const s = dt / 1000;
		// my ship follows my head
		if (face) {
			const fx = (face.top.x + face.chin.x) / 2 / this.W;
			const fy = (face.top.y + face.chin.y) / 2 / this.H;
			const onScreen = clamp(0.5 + (fx - 0.5) * HEAD_GAIN, 0.08, 0.92);
			const targetX = this.isPlayerA ? onScreen : 1 - onScreen;
			const targetY = this.myZoneY(clamp((fy - 0.3) / 0.4, 0, 1));
			this.myX += (targetX - this.myX) * Math.min(1, s * 14);
			this.myY += (targetY - this.myY) * Math.min(1, s * 10);
		}
		while (this.resends.length && this.resends[0].at <= t) this.net.send(this.resends.shift()!.payload);
		if (this.net.live && t - this.lastPositionSent >= POSITION_INTERVAL) {
			this.lastPositionSent = t;
			this.net.send({ pg: 1, k: 'p', x: Math.round(this.myX * 1000) / 1000, y: Math.round(this.myY * 1000) / 1000 });
		}
		// shooting: a shout (or a tap without a microphone)
		const canShoot = t < this.duration - STOP_SHOOTING_MS;
		const shout = this.mic?.listen(t) ?? false;
		if (canShoot && (shout || this.taps > 0) && t - this.lastShot >= RELOAD_MS) this.fire(t, 'me');
		this.taps = 0;

		// the opponent's ship: towards its last reported position, or flown by the computer
		if (this.net.live) {
			this.theirX += (this.theirTarget.x - this.theirX) * Math.min(1, s * 12);
			this.theirY += (this.theirTarget.y - this.theirY) * Math.min(1, s * 12);
		} else this.botStep(t, s);

		// move the shots and check for hits
		const noDamage = t > this.duration - NO_DAMAGE_MS;
		for (const shot of this.shots) {
			if (shot.gone) continue;
			shot.y += shot.vy * s;
			if (shot.y < -0.1 || shot.y > FIELD_HEIGHT + 0.1) {
				shot.gone = true;
				continue;
			}
			if (shot.from === 'them') {
				// does it hit me? I decide that.
				if (!noDamage && Math.hypot(shot.x - this.myX, shot.y - this.myY) < SHIP_RADIUS + SHOT_RADIUS) {
					shot.gone = true;
					if (this.hitBy.has(shot.id)) continue;
					this.hitBy.add(shot.id);
					this.myHp = Math.max(0, this.myHp - DAMAGE);
					if (!this.net.live) this.botHits.push(Math.max(0, Math.min(this.duration, Math.round(t))));
					this.sendWithRetry(t, { pg: 1, k: 'r', id: shot.id, hp: this.myHp });
					this.hit(t, 'me');
					if (this.myHp <= 0) {
						this.explode(t, 'me');
						return;
					}
				}
			} else if (!shot.pending && Math.hypot(shot.x - this.theirX, shot.y - this.theirY) < SHIP_RADIUS + SHOT_RADIUS) {
				if (this.net.live) {
					// live: the opponent decides; show a small spark and wait for their "hit" message
					shot.pending = true;
					this.sparks.burst(t, this.screenX(shot.x), this.screenY(shot.y), 5, this.unit * 0.6, 'rgba(160,240,255,1)', { size: this.unit * 0.005, life: 220 });
				} else if (!noDamage) {
					// against the computer I decide myself
					shot.gone = true;
					this.countedHits.add(shot.id);
					this.theirHp = Math.max(0, this.theirHp - DAMAGE);
					this.hit(t, 'them');
					if (this.theirHp <= 0) {
						this.explode(t, 'them');
						return;
					}
				}
			}
		}
		this.shots = this.shots.filter((x) => !x.gone || t - x.t0 < 50);
	}

	/** the computer opponent: follows you loosely, sometimes dodges your shots and regularly fires roughly your way */
	private botStep(t: number, s: number) {
		const rand = this.botRand;
		// is one of my shots about to hit it? Then it sometimes moves aside (it doesn't always notice)
		const threat = this.shots.find((x) => x.from === 'me' && !x.gone && Math.abs(x.x - this.theirX) < SHIP_RADIUS * 1.6 && Math.abs(x.y - this.theirY) < 0.38);
		if (threat && !this.seenThreats.has(`d${threat.id}`)) {
			this.seenThreats.add(`d${threat.id}`);
			if (rand() < BOT_DODGE) this.botTargetX = clamp(this.theirX + (threat.x < this.theirX ? 1 : -1) * (0.14 + rand() * 0.1), 0.08, 0.92);
		}
		if (rand() < s * 1.2) this.botTargetX = clamp(this.myX + (rand() - 0.5) * BOT_SPREAD, 0.08, 0.92);
		this.theirX += clamp(this.botTargetX - this.theirX, -BOT_SPEED * s, BOT_SPEED * s);
		this.theirY = this.isPlayerA ? 0.26 + Math.sin(t / 1300) * 0.08 : FIELD_HEIGHT - 0.26 - Math.sin(t / 1300) * 0.08;
		if (t >= this.botNextShot && t < this.duration - STOP_SHOOTING_MS) {
			this.botNextShot = t + BOT_SHOT_DELAY[0] + rand() * BOT_SHOT_DELAY[1];
			if (Math.abs(this.myX - this.theirX) < BOT_AIM || rand() < 0.3) {
				this.fire(t, 'them');
				if (rand() < BOT_SALVO) this.botSalvoAt = t + 170;
			}
		}
		if (this.botSalvoAt >= 0 && t >= this.botSalvoAt) {
			this.botSalvoAt = -1;
			if (t < this.duration - STOP_SHOOTING_MS) this.fire(t, 'them');
		}
	}

	// ---------- drawing ----------
	/** the dark space background with a few colored nebulas, rendered once per play-area size */
	private nebulaImage() {
		const W = this.W, H = this.H;
		const key = `${Math.round(W)}x${Math.round(H)}`;
		if (this.nebula && this.nebulaSize === key) return this.nebula;
		this.nebulaSize = key;
		const dpr = Math.min(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(W * dpr));
		canvas.height = Math.max(1, Math.round(H * dpr));
		const ctx = canvas.getContext('2d')!;
		ctx.scale(dpr, dpr);
		ctx.fillStyle = 'rgba(4,5,18,0.62)';
		ctx.fillRect(0, 0, W, H);
		for (const [x, y, radius, rgb] of [[0.2, 0.3, 0.5, '120,60,200'], [0.85, 0.65, 0.45, '30,120,200'], [0.5, 0.95, 0.4, '200,60,140']] as const) {
			const gradient = ctx.createRadialGradient(W * x, H * y, 0, W * x, H * y, W * radius);
			gradient.addColorStop(0, `rgba(${rgb},0.28)`);
			gradient.addColorStop(1, `rgba(${rgb},0)`);
			ctx.fillStyle = gradient;
			ctx.fillRect(0, 0, W, H);
		}
		this.nebula = canvas;
		return canvas;
	}

	/** a spaceship with its nose up (rotation = PI: nose down) */
	private drawShip(c: CanvasRenderingContext2D, x: number, y: number, rotation: number, mine: boolean, flash: number, t: number, face: Face | null) {
		const s = this.unit * 0.075;
		const hullColors = mine ? ['#fff4d6', '#ffb347', '#b8641a'] : ['#e6e3ff', '#8b7cff', '#3e2f99'];
		c.save();
		c.translate(x, y);
		c.rotate(rotation);
		// engine flames
		const flicker = 0.8 + 0.2 * Math.sin(t / 35 + (mine ? 0 : 2));
		for (const side of [-0.42, 0.42]) {
			glow(c, side * s, s * 0.95, s * 0.55 * flicker, mine ? 'rgba(255,150,60,1)' : 'rgba(120,140,255,1)', 0.9);
			c.fillStyle = mine ? 'rgba(255,220,140,0.9)' : 'rgba(180,200,255,0.9)';
			c.beginPath();
			c.moveTo(side * s - s * 0.12, s * 0.7);
			c.lineTo(side * s + s * 0.12, s * 0.7);
			c.lineTo(side * s, s * (1.1 + 0.35 * flicker));
			c.closePath();
			c.fill();
		}
		// wings
		const wingGradient = c.createLinearGradient(-s, 0, s, 0);
		wingGradient.addColorStop(0, hullColors[2]);
		wingGradient.addColorStop(0.5, hullColors[1]);
		wingGradient.addColorStop(1, hullColors[2]);
		c.fillStyle = wingGradient;
		c.beginPath();
		c.moveTo(0, -s * 0.4);
		c.lineTo(s * 1.05, s * 0.55);
		c.lineTo(s * 0.9, s * 0.78);
		c.lineTo(s * 0.25, s * 0.55);
		c.lineTo(-s * 0.25, s * 0.55);
		c.lineTo(-s * 0.9, s * 0.78);
		c.lineTo(-s * 1.05, s * 0.55);
		c.closePath();
		c.fill();
		// hull
		const hullGradient = c.createLinearGradient(-s * 0.35, 0, s * 0.35, 0);
		hullGradient.addColorStop(0, hullColors[1]);
		hullGradient.addColorStop(0.45, hullColors[0]);
		hullGradient.addColorStop(1, hullColors[1]);
		c.fillStyle = hullGradient;
		c.beginPath();
		c.moveTo(0, -s * 1.15);
		c.quadraticCurveTo(s * 0.38, -s * 0.3, s * 0.32, s * 0.75);
		c.lineTo(-s * 0.32, s * 0.75);
		c.quadraticCurveTo(-s * 0.38, -s * 0.3, 0, -s * 1.15);
		c.fill();
		// cockpit: my own ship shows my face from the camera
		const cockpitR = s * 0.26, cockpitY = -s * 0.25;
		c.save();
		c.beginPath();
		c.arc(0, cockpitY, cockpitR, 0, Math.PI * 2);
		c.fillStyle = '#16203a';
		c.fill();
		const vid = this.video;
		if (mine && face && vid && vid.readyState >= 2 && vid.videoWidth) {
			c.clip();
			// crop a square around the face out of the (cover-scaled, mirrored) camera image
			const W = this.W, H = this.H;
			const scale = Math.max(W / vid.videoWidth, H / vid.videoHeight);
			const dx = (W - vid.videoWidth * scale) / 2, dy = (H - vid.videoHeight * scale) / 2;
			const faceX = (face.top.x + face.chin.x) / 2, faceY = (face.top.y + face.chin.y) / 2;
			const cropSize = (face.height * 1.2) / scale;
			const cropX = (W - faceX - dx) / scale, cropY = (faceY - dy) / scale;
			try {
				c.translate(0, cockpitY);
				c.rotate(-rotation);
				c.scale(-1, 1);
				c.drawImage(vid, cropX - cropSize / 2, cropY - cropSize / 2, cropSize, cropSize, -cockpitR, -cockpitR, cockpitR * 2, cockpitR * 2);
			} catch {
				/* no camera image */
			}
		} else if (!mine) {
			c.translate(0, cockpitY);
			c.rotate(-rotation);
			c.font = `${Math.round(cockpitR * 1.5)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
			c.textAlign = 'center';
			c.textBaseline = 'middle';
			c.fillText(this.net.live ? '👾' : '🤖', 0, cockpitR * 0.08);
		}
		c.restore();
		c.strokeStyle = 'rgba(200,240,255,0.85)';
		c.lineWidth = Math.max(1.5, s * 0.06);
		c.beginPath();
		c.arc(0, cockpitY, cockpitR, 0, Math.PI * 2);
		c.stroke();
		// hit: a short flash over the ship
		if (flash > 0) {
			c.globalCompositeOperation = 'lighter';
			c.globalAlpha = flash;
			c.fillStyle = mine ? 'rgba(255,80,60,0.9)' : 'rgba(255,255,255,0.9)';
			c.beginPath();
			c.arc(0, 0, s * 1.05, 0, Math.PI * 2);
			c.fill();
		}
		c.restore();
	}

	/** an HP bar */
	private drawHpBar(c: CanvasRenderingContext2D, x: number, y: number, w: number, hp: number, color: string, label: string, flash: number) {
		const h = this.unit * 0.028;
		c.save();
		c.fillStyle = 'rgba(0,0,0,0.55)';
		c.beginPath();
		c.roundRect(x - 3, y - 3, w + 6, h + 6, h);
		c.fill();
		c.fillStyle = 'rgba(255,255,255,0.12)';
		c.beginPath();
		c.roundRect(x, y, w, h, h / 2);
		c.fill();
		const fraction = clamp(hp / MAX_HP, 0, 1);
		const barColor = fraction > 0.5 ? color : fraction > 0.25 ? '#ffb02e' : '#ff3b5c';
		c.fillStyle = flash > 0 ? '#ffffff' : barColor;
		c.beginPath();
		c.roundRect(x, y, Math.max(h, w * fraction), h, h / 2);
		c.fill();
		c.font = `900 ${Math.round(h * 0.8)}px system-ui, sans-serif`;
		c.textBaseline = 'middle';
		c.textAlign = 'left';
		c.fillStyle = '#fff';
		c.fillText(`${label} ${Math.max(0, Math.round(hp))}`, x + h * 0.5, y + h / 2 + 1);
		c.restore();
	}

	draw(c: CanvasRenderingContext2D, t: number, face: Face | null) {
		const dt = Math.min(80, Math.max(0, t - this.lastDraw));
		this.lastDraw = t;
		const W = this.W, H = this.H, unit = this.unit;
		this.sparks.step(t, dt);
		const [shakeX, shakeY] = this.shake.offset(t);
		c.save();
		c.translate(shakeX, shakeY);
		c.drawImage(this.nebulaImage(), -shakeX, -shakeY, W, H);
		// stars stream past (you are flying forward)
		c.save();
		for (const star of this.stars) {
			star.y += (dt / 1000) * 0.25 * star.z * (this.isPlayerA ? 1 : -1);
			if (star.y > FIELD_HEIGHT) star.y -= FIELD_HEIGHT;
			if (star.y < 0) star.y += FIELD_HEIGHT;
			const px = star.x * W, py = (star.y / FIELD_HEIGHT) * H;
			c.globalAlpha = 0.35 + 0.65 * star.z;
			c.fillStyle = '#fff';
			c.fillRect(px, py, 1.2 + star.z * 1.6, 1.2 + star.z * 3.5);
		}
		c.restore();
		// center line
		c.save();
		c.strokeStyle = 'rgba(140,180,255,0.18)';
		c.setLineDash([unit * 0.02, unit * 0.02]);
		c.lineWidth = 1.5;
		c.beginPath();
		c.moveTo(0, H / 2);
		c.lineTo(W, H / 2);
		c.stroke();
		c.restore();
		// shots: mine cyan, the opponent's pink
		for (const shot of this.shots) {
			if (shot.gone) continue;
			const px = this.screenX(shot.x), py = this.screenY(shot.y);
			const tail = this.screenY(shot.y + shot.vy * 0.06) - py;
			const color = shot.from === 'me' ? 'rgba(90,240,255,1)' : 'rgba(255,70,170,1)';
			beam(c, px, py, px, py - tail, unit * 0.008, color, shot.pending ? 0.3 : 1);
		}
		// ships (an exploded one is gone)
		const myFlashAmount = Math.max(0, 1 - (t - this.myFlash) / 220);
		const theirFlashAmount = Math.max(0, 1 - (t - this.theirFlash) / 160);
		const myRotation = this.isPlayerA ? 0 : 0; // on my own screen my nose always points up
		if (this.destroyed?.who !== 'them') this.drawShip(c, this.screenX(this.theirX), this.screenY(this.theirY), Math.PI, false, theirFlashAmount * 0.6, t, null);
		if (this.destroyed?.who !== 'me') this.drawShip(c, this.screenX(this.myX), this.screenY(this.myY), myRotation, true, myFlashAmount * 0.7, t, face);
		this.sparks.draw(c, t);
		c.restore();

		// a comic-style PEW! for every shot, flying away
		this.pews = this.pews.filter((p) => t - p.t < 520);
		for (const pew of this.pews) {
			const progress = (t - pew.t) / 520;
			bigText(c, this.text('pew', 'PEW!'), pew.x + unit * 0.12, pew.y - unit * 0.08 - progress * unit * 0.08, unit * 0.06, '#7df9ff', { alpha: 1 - progress, scale: 0.8 + 0.4 * smoothstep(progress * 3), rotate: pew.rotation });
		}
		// HP: the opponent's at the top left
		const barWidth = W * 0.42;
		this.drawHpBar(c, W * 0.04, H * 0.075, barWidth, this.theirHp, '#8b7cff', this.net.live ? '👾' : '🤖', theirFlashAmount);
		// mine at the bottom right (the recording indicator sits at the bottom left)
		this.drawHpBar(c, W * 0.96 - barWidth, H * 0.93, barWidth, this.myHp, '#ffb347', '🚀', myFlashAmount);
		// your voice: a small level meter above your HP bar, so you can see the game hears you
		if (this.mic) {
			const level = this.mic.level;
			const meterH = unit * 0.028;
			const x0 = W * 0.96 - barWidth, y0 = H * 0.93 - meterH * 1.9;
			c.save();
			c.font = `${Math.round(meterH * 1.1)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
			c.textBaseline = 'middle';
			c.fillText('🎤', x0, y0 + meterH / 2);
			for (let i = 0; i < 6; i++) {
				c.fillStyle = level * 6 > i ? (i > 3 ? '#7df9ff' : '#ffffff') : 'rgba(255,255,255,0.2)';
				c.fillRect(x0 + meterH * 1.4 + i * meterH * 0.45, y0 + meterH * (0.85 - (i + 1) * 0.12), meterH * 0.3, meterH * (i + 1) * 0.12 + meterH * 0.15);
			}
			c.restore();
		}
		// instructions at the start
		if (t < 2600 && !this.destroyed) {
			const alpha = t < 2000 ? 1 : 1 - (t - 2000) / 600;
			bigText(c, this.mic || !this.micReady ? this.text('shout', 'Shout PEW to shoot!') : this.text('tap', 'Tap to shoot!'), W / 2, H * 0.62, unit * 0.065, '#ffffff', { alpha });
		}
		// the end: a ship exploded
		if (this.destroyed) {
			const progress = (t - this.destroyed.t) / 500;
			const won = this.destroyed.who === 'them';
			bigText(c, won ? this.text('won', 'YOU WIN!') : this.text('destroyed', 'DESTROYED!'), W / 2, H * 0.48, unit * 0.12, won ? '#ffd23f' : '#ff4d6a', { scale: 0.6 + 0.4 * smoothstep(progress) + (progress < 1 ? Math.sin(progress * Math.PI) * 0.25 : 0) });
		}
		this.drawEffects(c, t);
	}
}
