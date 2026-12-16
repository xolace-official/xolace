/**
 * The navigation gate, without React or the router (#1140). Navigation the app starts
 * by itself (a link, a notification tap, a root host) goes through it as a route.
 * Open, a route opens at once. Held, only the latest route waits, and it opens once,
 * when the gate is let go. `drop` forgets it, so a sign-out never opens it.
 */
export type NavigationGate<Route> = {
	drop: () => void;
	held: () => boolean;
	hold: (next: boolean) => void;
	send: (route: Route) => void;
	subscribe: (listener: () => void) => () => void;
};

export function createNavigationGate<Route>(
	open: (route: Route) => void,
	initial: { held: boolean } = { held: false }
): NavigationGate<Route> {
	let held = initial.held;
	let waiting: { route: Route } | null = null;
	const listeners = new Set<() => void>();

	return {
		drop: () => {
			waiting = null;
		},
		held: () => held,
		hold: (next) => {
			if (next === held) {
				return;
			}
			held = next;
			const replay = held ? null : waiting;
			waiting = held ? waiting : null;
			// Listeners hear the new hold even if the replay throws, or they'd stay held.
			try {
				if (replay) {
					open(replay.route);
				}
			} finally {
				for (const listener of listeners) {
					listener();
				}
			}
		},
		send: (route) => {
			if (held) {
				waiting = { route };
			} else {
				open(route);
			}
		},
		subscribe: (listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}
