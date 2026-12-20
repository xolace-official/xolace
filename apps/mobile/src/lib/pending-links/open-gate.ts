/** How long an opened screen has to show before the opener stops waiting for it. */
export const SHOW_TIMEOUT_MS = 3000;

/**
 * The opener's one-at-a-time gate, keyed on the screen it opened (`target`, a
 * pathname). Open (null): nothing it opened is up. Shut: waiting for that
 * screen to show, then for the app to be anywhere else, however it left. A
 * screen that never shows releases it after `SHOW_TIMEOUT_MS`.
 */
export type OpenGate = null | {
	readonly shown: boolean;
	/**
	 * When it opened, ms; null while the app is covered, where its route waits
	 * for unlock, and the clock starts again at unlock.
	 */
	readonly since: number | null;
	readonly target: string;
};

/** What the opener sees each time it looks. */
export interface OpenerView {
	/** Milliseconds, as `Date.now()`. */
	now: number;
	pathname: string;
	/** Is a sheet or modal up? */
	presented: boolean;
	/** Nothing covers the app, read when it looks: the launch cover has gone and the app lock is open. */
	uncovered: boolean;
}

function gateNow(gate: OpenGate, view: OpenerView): OpenGate {
	if (gate === null) {
		return null;
	}
	if (view.pathname === gate.target) {
		return gate.shown ? gate : { ...gate, shown: true };
	}
	if (gate.shown) {
		return null;
	}
	if (!view.uncovered) {
		return { ...gate, since: null };
	}
	if (gate.since === null) {
		return { ...gate, since: view.now };
	}
	return view.now - gate.since >= SHOW_TIMEOUT_MS ? null : gate;
}

/**
 * One look by the opener: updates the gate for where the app is and, if it's
 * open, nothing covers the app, it's past the landing hand-off ("/", so a link
 * opens over Today, not under it) and no sheet is up, opens the next kept link
 * (`openNext`, which returns the path of the screen it opened) and shuts the
 * gate on that screen.
 */
export function openerStep(
	gate: OpenGate,
	view: OpenerView,
	openNext: () => string | null
): OpenGate {
	const current = gateNow(gate, view);
	const { now, pathname, presented, uncovered } = view;
	if (current !== null || !uncovered || pathname === "/" || presented) {
		return current;
	}
	const target = openNext();
	return target === null ? null : { shown: false, since: now, target };
}

/** How long until a gate waiting for its screen gives up; null when it isn't counting. */
export const msUntilShowTimeout = (gate: OpenGate, view: OpenerView) =>
	gate === null || gate.shown || gate.since === null || !view.uncovered
		? null
		: Math.max(0, gate.since + SHOW_TIMEOUT_MS - view.now);
