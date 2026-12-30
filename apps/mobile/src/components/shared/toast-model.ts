export type ToastVariant = "default" | "success" | "warning" | "danger";

export interface ToastOptions {
	action?: { label: string; onPress: () => void };
	description?: string;
	/** Crisis help's own, read out at once: any other waits until help is closed. */
	fromHelp?: boolean;
	haptic?: (() => void) | false;
	/** How long it stays, for words that take longer to read. */
	ms?: number;
	/** Shown, but not read out: a microphone beside it would hear it. */
	silent?: boolean;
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

/** `held`: a new toast waits. `covered`: one already up goes too. */
export interface ToastHold {
	covered: boolean;
	held: boolean;
}

/**
 * Hands each `toast()` to the bridge that draws it. Until the bridge mounts, or while the
 * channel is held (the app lock's cover is up, or may be on return), only the latest toast
 * waits, and it shows once both are past: a toast never draws over the lock or is read out
 * beneath it. `onCover` clears whatever is already on screen when the cover comes up.
 */
export function createToastChannel<P>({
	onCover,
}: {
	onCover?: (p: P) => void;
} = {}) {
	let presenter: P | null = null;
	let held = false;
	let covered = false;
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
		hold(next: ToastHold) {
			if (next.covered && !covered && presenter) {
				onCover?.(presenter);
			}
			({ covered, held } = next);
			flush();
		},
		send(run: (p: P) => void) {
			waiting = run;
			flush();
		},
	};
}
