/**
 * Where the games get their sound from.
 *
 * The games never create an AudioContext themselves. They ask `gameAudio()`, which returns null when the player
 * turned sound off or has not tapped the page yet (browsers block audio before the first tap). The host app decides
 * this with `setAudioProvider()`. Without a provider, sound plays after the first user interaction.
 */
export type AudioProvider = () => AudioContext | null;

let shared: AudioContext | null = null;

const defaultProvider: AudioProvider = () => {
	if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
	if (!(navigator.userActivation?.hasBeenActive ?? true)) return null;
	try {
		shared ??= new AudioContext();
		if (shared.state === 'suspended') void shared.resume();
		return shared;
	} catch {
		return null;
	}
};

let provider: AudioProvider = defaultProvider;

/** Let the host app decide when the games may make sound (for example only when the player turned sound on). */
export function setAudioProvider(p: AudioProvider | null) {
	provider = p ?? defaultProvider;
}

/** The audio context for game sounds, or null for silence. */
export function gameAudio(): AudioContext | null {
	return provider();
}
