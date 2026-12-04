/**
 * A piece's default cover (#997): a wash tinted by a hue from its id. Shared
 * by the pieces' cards and the player (#1006), so it sits below both.
 */

const HUE_TURN = 360;

/** A piece's cover hue, 0–359, from its id: stable, and spread between pieces (FNV-1a). */
export function coverHue(id: string): number {
	let h = 0x81_1c_9d_c5;
	for (const c of id) {
		h ^= c.charCodeAt(0);
		h = Math.imul(h, 0x01_00_01_93);
	}
	return (h >>> 0) % HUE_TURN;
}

/** The two stops of a piece's default cover. */
export function coverColors(id: string): [string, string] {
	const hue = coverHue(id);
	const next = (hue + 40) % HUE_TURN;
	return [`hsl(${hue}, 55%, 62%)`, `hsl(${next}, 50%, 40%)`];
}
