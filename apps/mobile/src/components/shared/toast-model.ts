export type ToastVariant = "default" | "success" | "warning" | "danger";

export interface ToastOptions {
	action?: { label: string; onPress: () => void };
	description?: string;
	haptic?: (() => void) | false;
	/** How long it stays, for words that take longer to read. */
	ms?: number;
	variant?: ToastVariant;
}

const TOAST_MS = { action: 5000, long: 4000, short: 2600 } as const;

export const toastDuration = (opts: ToastOptions): number => {
	if (opts.ms !== undefined) {
		return opts.ms;
	}
	if (opts.action) {
		return TOAST_MS.action;
	}
	return opts.description ? TOAST_MS.long : TOAST_MS.short;
};

export const toastAnnouncement = (message: string, opts: ToastOptions) =>
	opts.description ? `${message}. ${opts.description}` : message;

export function toastHaptic(
	opts: ToastOptions,
	problem: () => void
): (() => void) | null {
	if (opts.haptic !== undefined) {
		return opts.haptic || null;
	}
	const variant = opts.variant ?? "default";
	return variant === "warning" || variant === "danger" ? problem : null;
}

/**
 * Hands each `toast()` to the bridge that draws it. Until the bridge mounts, or while the
 * channel is held (the app lock's cover is up), only the latest toast waits, and it shows
 * once both are past: a toast never draws over the lock or is read out beneath it.
 * `onHold` clears whatever is already on screen when the hold starts.
 */
export function createToastChannel<P>({
	onHold,
}: {
	onHold?: (p: P) => void;
} = {}) {
	let presenter: P | null = null;
	let held = false;
	let waiting: ((p: P) => void) | null = null;
	const flush = () => {
		if (presenter && !held && waiting) {
			const run = waiting;
			waiting = null;
			run(presenter);
		}
	};
	return {
		attach(next: P) {
			presenter = next;
			flush();
		},
		detach() {
			presenter = null;
		},
		/** Forgets the waiting toast: the hold ended with no one left to show it to. */
		drop() {
			waiting = null;
		},
		hold(nextHeld: boolean) {
			if (nextHeld && !held && presenter) {
				onHold?.(presenter);
			}
			held = nextHeld;
			flush();
		},
		send(run: (p: P) => void) {
			waiting = run;
			flush();
		},
	};
}
