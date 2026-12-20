import type { PendingOpen } from "./pending-link-model";

/** How long an opened screen has to show before the opener stops waiting for it. */
export const SHOW_TIMEOUT_MS = 3000;

/**
 * The opener's one-at-a-time gate. Open: nothing it opened is up. Otherwise it
 * opened a screen from `from`: waiting for that screen to show (`shown` false),
 * then for the app to be back at `from`, the screen gone, sheet or pushed page.
 */
export type OpenGate = null | {
	readonly from: string;
	readonly shown: boolean;
	/** When it opened, ms: a screen that never shows releases the gate. */
	readonly since: number;
};

/** What the opener sees on each render. */
export interface OpenerView {
	/** Milliseconds, as `Date.now()`. */
	now: number;
	pathname: string;
	/** Is a sheet or modal up? */
	presented: boolean;
	/** Nothing covers the app: the launch cover has gone and the app lock is open. */
	uncovered: boolean;
}

export interface NextLink {
	kindName: string;
	open: PendingOpen;
}

/** The gate once the opener has seen where the app is now. */
function gateNow(gate: OpenGate, { now, pathname }: OpenerView): OpenGate {
	if (gate === null) {
		return null;
	}
	if (!gate.shown) {
		if (pathname !== gate.from) {
			return { ...gate, shown: true };
		}
		// Swallowed, or it never mounted: nothing is up, so stop waiting.
		return now - gate.since >= SHOW_TIMEOUT_MS ? null : gate;
	}
	return pathname === gate.from ? null : gate;
}

/**
 * One look by the opener: updates the gate for where the app is, and, if it's
 * open, nothing covers the app, it's past the landing hand-off ("/", so a link
 * opens over Today, not under it) and no sheet is up, takes the next kept link
 * to open (`takeNext`) and shuts the gate behind it.
 */
export function openerStep(
	gate: OpenGate,
	view: OpenerView,
	takeNext: () => NextLink | null
): { gate: OpenGate; opened: NextLink | null } {
	const current = gateNow(gate, view);
	const { now, pathname, presented, uncovered } = view;
	if (current !== null || !uncovered || pathname === "/" || presented) {
		return { gate: current, opened: null };
	}
	const opened = takeNext();
	return {
		gate: opened ? { from: pathname, shown: false, since: now } : null,
		opened,
	};
}

/** How long until a gate waiting for its screen gives up; null when it isn't. */
export const msUntilShowTimeout = (gate: OpenGate, now: number) =>
	gate === null || gate.shown
		? null
		: Math.max(0, gate.since + SHOW_TIMEOUT_MS - now);
