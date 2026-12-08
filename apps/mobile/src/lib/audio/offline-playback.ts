/**
 * What streamed playback does when the device goes offline (#1009), for
 * every player built on `usePlayback` (pieces, library and Kindling tracks).
 * Nothing is kept on the device: a track plays on from what the player
 * already loaded, pauses when that runs out, and waits for a tap once the
 * device is back, so it never starts again on its own.
 */

/**
 * The player stalled for more data while the device is offline and
 * playing was what the listener last asked for: time to pause and say so.
 * `buffering` alone isn't enough: a paused player can read as buffering
 * once its buffer is empty.
 */
export const ranDry = ({
	offline,
	wantsToPlay,
	buffering,
}: {
	offline: boolean;
	wantsToPlay: boolean;
	buffering: boolean;
}): boolean => offline && wantsToPlay && buffering;

/**
 * What a play tap does once the player ran dry: nothing while still
 * offline, a fresh link and a resume from the same spot once back, and
 * the ordinary toggle otherwise.
 */
export function afterDryTap({
	dry,
	offline,
}: {
	dry: boolean;
	offline: boolean;
}): "wait" | "fresh" | "toggle" {
	if (!dry) {
		return "toggle";
	}
	return offline ? "wait" : "fresh";
}

/**
 * Where a seek lands. Offline, only within what has already played, the
 * part the player is known to hold; a seek past it is a no-op (null).
 */
export const seekWithin = ({
	offline,
	to,
	reached,
}: {
	offline: boolean;
	to: number;
	reached: number;
}): number | null => (!offline || to <= reached ? to : null);
