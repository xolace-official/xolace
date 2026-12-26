/** How long a connection must stay down, without a break, before a flag turns on. */
export const CONNECTION_GRACE_MS = 3000;
/** How long the launch may wait to hear who is signed in, with Xolace in reach. A slow one is over by then. */
const SIGN_IN_GRACE_MS = 10_000;

export type Internet = "online" | "offline" | "unknown";

export interface ConnectionStart {
	foreground: boolean;
	internet: Internet;
	socketConnected: boolean;
}

export type ConnectionEvent =
	| { type: "internet"; internet: Internet }
	| { type: "socket"; connected: boolean }
	/** The app waits to hear who is signed in, or no longer does. */
	| { type: "sign-in"; waiting: boolean }
	| { type: "foreground" }
	| { type: "background" };

/** The two NetInfo readings that matter; `null` (or absent) means it hasn't read them yet. */
export interface NetReading {
	isConnected: boolean | null;
	isInternetReachable?: boolean | null;
}

/** No network, or a network confirmed to have no internet (Wi-Fi that isn't online yet). */
export function internetOf(net: NetReading): Internet {
	if (net.isConnected === false || net.isInternetReachable === false) {
		return "offline";
	}
	if (net.isConnected === true && net.isInternetReachable === true) {
		return "online";
	}
	return "unknown";
}

export interface ConnectionFlags {
	cantReachXolace: boolean;
	/** As far as the phone knows this moment, without the grace the other two have. */
	connected: boolean;
	offline: boolean;
	/**
	 * Nobody has said for a while who is signed in, though Xolace can be reached: Clerk is down.
	 * Convex tells nothing of it, since it holds its socket still while it waits for a token.
	 */
	signInStalled: boolean;
}

/** The flags as one answer, for copy that names the cause: "offline" only when the device is. */
export type Reach = "reachable" | "offline" | "cant_reach";

export function reachOf(
	flags: Pick<ConnectionFlags, "cantReachXolace" | "offline">
): Reach {
	if (flags.offline) {
		return "offline";
	}
	return flags.cantReachXolace ? "cant_reach" : "reachable";
}

/**
 * A condition that counts only once it has held for the grace without a break. Its timer runs
 * only while the app is in the foreground, and starts over when the app comes back. One that
 * counts already goes on counting until it ends: leaving the app for a moment brings no
 * connection, and what is open only for want of one (the root gate's `(cant-reach)`) would close.
 */
function graceWatch(
	isForeground: () => boolean,
	onHeld: () => void,
	graceMs = CONNECTION_GRACE_MS
) {
	let down = false;
	let held = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const pause = () => {
		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
	};
	const restart = () => {
		pause();
		if (down && !held && isForeground()) {
			timer = setTimeout(() => {
				timer = undefined;
				held = true;
				onHeld();
			}, graceMs);
		}
	};
	return {
		heldDown: () => held,
		isDown: () => down,
		pause,
		restart,
		setDown(isDown: boolean) {
			if (isDown !== down) {
				down = isDown;
				held = false;
				restart();
			}
		},
	};
}

export interface ConnectionModel {
	flags: () => ConnectionFlags;
	send: (event: ConnectionEvent) => void;
	stop: () => void;
	/** Called when a flag changes, never for an event that leaves them all as they were. */
	subscribe: (listener: () => void) => () => void;
}

/**
 * The flags from the connection events. offline: the internet has been gone for the grace.
 * Can't reach Xolace: Convex's socket has been down for the grace, or the device is offline.
 * connected: neither is down, whatever the grace. signInStalled: only while Xolace can be reached,
 * so the wait starts over once a lost connection is back.
 */
export function createConnectionModel(start: ConnectionStart): ConnectionModel {
	let { foreground } = start;
	const listeners = new Set<() => void>();
	let waitsForSignIn = false;
	const read = (): ConnectionFlags => {
		const cantReachXolace = socket.heldDown() || internet.heldDown();
		signIn.setDown(waitsForSignIn && !cantReachXolace);
		return {
			cantReachXolace,
			connected: !(socket.isDown() || internet.isDown()),
			offline: internet.heldDown(),
			signInStalled: signIn.heldDown(),
		};
	};
	let last: ConnectionFlags = {
		cantReachXolace: false,
		connected: start.socketConnected && start.internet !== "offline",
		offline: false,
		signInStalled: false,
	};
	const settle = () => {
		const next = read();
		if (
			next.connected === last.connected &&
			next.offline === last.offline &&
			next.cantReachXolace === last.cantReachXolace &&
			next.signInStalled === last.signInStalled
		) {
			return;
		}
		last = next;
		for (const listener of listeners) {
			listener();
		}
	};
	const internet = graceWatch(() => foreground, settle);
	const socket = graceWatch(() => foreground, settle);
	const signIn = graceWatch(() => foreground, settle, SIGN_IN_GRACE_MS);
	const watches = [internet, socket, signIn];
	const pauseAll = () => {
		for (const w of watches) {
			w.pause();
		}
	};
	let stopped = false;
	internet.setDown(start.internet === "offline");
	socket.setDown(!start.socketConnected);

	const apply = (event: ConnectionEvent) => {
		switch (event.type) {
			case "internet":
				internet.setDown(event.internet === "offline");
				break;
			case "socket":
				socket.setDown(!event.connected);
				break;
			case "sign-in":
				waitsForSignIn = event.waiting;
				break;
			case "foreground":
				foreground = true;
				for (const w of watches) {
					w.restart();
				}
				break;
			case "background":
				foreground = false;
				pauseAll();
				break;
			default:
				break;
		}
	};

	return {
		flags: () => last,
		send(event) {
			// A source can still answer after stop (NetInfo's first reading is async).
			if (stopped) {
				return;
			}
			apply(event);
			settle();
		},
		stop() {
			stopped = true;
			listeners.clear();
			pauseAll();
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}
