/**
 * The microphone for games you play with your voice (Space battle: shout "pew!" to shoot).
 *
 * One microphone per duel, shared: the duel recording records the sound (so you hear yourself shout in your clip) and
 * the game listens for shouts. A shout = the sound jumps above your own background noise; the next one only counts
 * after it got quieter again. One long scream therefore shoots once: you really have to shout "pew-pew-pew".
 * Sound is analysed on the device; nothing is sent anywhere.
 */
export class Microphone {
	/** 0-1, for the level meter on screen */
	level = 0;
	private ctx: AudioContext;
	private analyser: AnalyserNode;
	private buf: Float32Array<ArrayBuffer>;
	private floor = 0.006; // the background noise (rms), follows slowly
	private above = false;
	private belowSince = 0;
	private last = -1e9;
	private mutedUntil = 0;

	constructor(readonly stream: MediaStream) {
		this.ctx = new AudioContext();
		void this.ctx.resume().catch(() => {});
		const source = this.ctx.createMediaStreamSource(stream);
		this.analyser = this.ctx.createAnalyser();
		this.analyser.fftSize = 1024;
		this.buf = new Float32Array(this.analyser.fftSize);
		source.connect(this.analyser);
	}

	/** the audio track, for a recording */
	get track(): MediaStreamTrack | null {
		return this.stream.getAudioTracks()[0] ?? null;
	}

	/** stop listening for `ms` (the game itself makes a loud bang) */
	mute(now: number, ms: number) {
		this.mutedUntil = Math.max(this.mutedUntil, now + ms);
	}

	/** Call every frame; true = a shout just started (a shot). */
	listen(now: number): boolean {
		if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
		this.analyser.getFloatTimeDomainData(this.buf);
		let sum = 0;
		for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
		const rms = Math.sqrt(sum / this.buf.length);
		const threshold = Math.max(0.035, this.floor * 4.5);
		this.level = Math.min(1, rms / (threshold * 2.2));
		if (!this.above) this.floor += (Math.min(rms, 0.05) - this.floor) * 0.01;
		if (this.above) {
			if (rms < threshold * 0.55) {
				this.above = false;
				this.belowSince = now;
			}
			return false;
		}
		if (rms > threshold && now - this.last > 170 && now - this.belowSince > 45 && now >= this.mutedUntil) {
			this.above = true;
			this.last = now;
			return true;
		}
		return false;
	}

	close() {
		this.stream.getTracks().forEach((t) => t.stop());
		void this.ctx.close().catch(() => {});
	}
}

let opening: Promise<Microphone | null> | null = null;
/** The microphone of this duel (asked once, shared by the recording and the game). null = no permission. */
export function openMicrophone(): Promise<Microphone | null> {
	opening ??= (async () => {
		try {
			const s = await navigator.mediaDevices.getUserMedia({
				audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
				video: false
			});
			return new Microphone(s);
		} catch {
			return null;
		}
	})();
	return opening;
}

/** Turn the microphone off again (end of the duel). */
export function closeMicrophone() {
	const p = opening;
	opening = null;
	void p?.then((m) => m?.close());
}

/** Ask for microphone permission and turn it off again. false = denied or no microphone (the game then works with taps). */
export async function microphoneAllowed(): Promise<boolean> {
	try {
		const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
		s.getTracks().forEach((t) => t.stop());
		return true;
	} catch {
		return false;
	}
}
