const OFF = new Set(["false", "0", "off", "no"]);

/**
 * The one server-side switch for support kits: the Convex env var
 * `KITS_ENABLED`, where missing means on. Off, every way into kits hides: the
 * Explore section reads as nothing and a kit's page as closed, so an app shows
 * no kit at all. Every new kit entry point checks it here.
 */
export function kitsEnabled(): boolean {
	const raw = process.env.KITS_ENABLED;
	return raw === undefined || !OFF.has(raw.trim().toLowerCase());
}
