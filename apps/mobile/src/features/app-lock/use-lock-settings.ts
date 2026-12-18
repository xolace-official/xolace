import { usePostHog } from "posthog-react-native";
import { useCallback, useRef } from "react";
import { toast } from "@/components/shared/toast";
import {
	trackAppLockDisabled,
	trackAppLockEnabled,
	trackAppLockTimeoutChanged,
} from "@/features/app-lock/analytics";
import {
	DEFAULT_TIMEOUT_MS,
	timeoutMsOf,
} from "@/features/app-lock/app-lock-setting";
import type {
	AppLockEvent,
	AppLockState,
} from "@/features/app-lock/app-lock-types";
import { appLockView } from "@/features/app-lock/app-lock-view";
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";
import { canAuthenticate, saveSetting } from "@/features/app-lock/device-lock";
import type { LockTimeout } from "@/lib/lock-timeouts";

interface Timeout {
	readonly account: string;
	readonly timeoutMs: number;
}

interface Machine {
	/** The account the model is for now: a change that finishes for one that's gone is dropped. */
	owner: () => string | null;
	read: () => AppLockState;
	send: (event: AppLockEvent) => AppLockState;
}

/**
 * The App lock settings (switch and timeout) for `useAppLockData`: each change is saved
 * to SecureStore in the order it was made, then sent to PostHog. A change that makes the
 * lock stricter applies at once; one that loosens it only once it's saved. A failed save
 * that is still the latest puts the app back to what the phone holds, with a toast; one a
 * later save replaced is moot. One that finishes after the account changed touches
 * nothing: the next account's lock is its own.
 */
export function useLockSettings(
	userId: string | null,
	{ owner, read, send }: Machine,
	setAvailable: (available: boolean) => void
) {
	const posthog = usePostHog();
	const queue = useRef<Promise<unknown>>(Promise.resolve());
	const saves = useRef(0);
	/** Each account's last save under way, settled either way. */
	const lastSave = useRef(new Map<string, Promise<unknown>>());
	/** The timeout the phone holds for an account, once a save this session has landed. */
	const stored = useRef<Timeout | null>(null);
	/** The last timeout tapped while its save runs: a looser one isn't shown until saved. */
	const tapped = useRef<Timeout | null>(null);
	/** Still this account's model, after an await. */
	const current = useCallback(() => owner() === userId, [owner, userId]);
	const persist = useCallback(
		(enabled: boolean, timeoutMs = read().timeoutMs ?? DEFAULT_TIMEOUT_MS) => {
			saves.current += 1;
			const id = saves.current;
			const run = queue.current.then(async () => {
				if (userId) {
					await saveSetting(userId, { enabled, timeoutMs });
					stored.current = { account: userId, timeoutMs };
				}
			});
			queue.current = run.catch(() => undefined);
			if (userId) {
				lastSave.current.set(userId, queue.current);
			}
			return { isLatest: () => id === saves.current, run };
		},
		[read, userId]
	);

	/** Settles once the account's saves queued so far have, so its read can't miss one. */
	const afterSaves = useCallback(
		(account: string) => lastSave.current.get(account) ?? Promise.resolve(),
		[]
	);

	/** The model has gone off, so its prompt counted; now the phone follows. */
	const saveOff = useCallback(async () => {
		const save = persist(false);
		try {
			await save.run;
			if (current()) {
				trackAppLockDisabled(posthog);
			}
		} catch {
			if (save.isLatest() && current()) {
				send({ type: "turn-off-failed" });
				toast(C.disableFailed, { variant: "danger" });
			}
		}
	}, [current, persist, posthog, send]);

	const disable = useCallback(async () => {
		const { status, unlocking } = read();
		if (!userId || status !== "unlocked" || unlocking) {
			return;
		}
		// If the check itself fails, assume the phone can confirm, so it still prompts.
		const phoneCanConfirm = await canAuthenticate().catch(() => true);
		if (!current()) {
			return;
		}
		setAvailable(phoneCanConfirm);
		const before = read();
		const after = send({ phoneCanConfirm, type: "disable" });
		if (after !== before && after.status === "off") {
			await saveOff();
		}
	}, [current, read, saveOff, send, setAvailable, userId]);

	const enable = useCallback(
		async (available: boolean | null) => {
			const before = read();
			if (!(userId && available)) {
				return;
			}
			const on = send({ type: "enable" });
			if (on === before) {
				return;
			}
			const save = persist(true);
			try {
				await save.run;
				if (current()) {
					trackAppLockEnabled(posthog, on.timeoutMs ?? DEFAULT_TIMEOUT_MS);
				}
			} catch {
				if (save.isLatest() && current()) {
					// Never saved on, so it goes off again without a prompt.
					send({ phoneCanConfirm: false, type: "disable" });
					toast(C.enableFailed, { variant: "danger" });
				}
			}
		},
		[current, persist, posthog, read, send, userId]
	);

	/**
	 * Never prompts: Settings is only reachable unlocked (#1138). So whoever holds the
	 * unlocked app can loosen the timeout too, which the spec allows.
	 */
	const pickTimeout = useCallback(
		async (timeout: LockTimeout) => {
			const before = read();
			const timeoutMs = timeoutMsOf(timeout);
			const was = before.timeoutMs ?? DEFAULT_TIMEOUT_MS;
			const last =
				tapped.current?.account === userId ? tapped.current.timeoutMs : was;
			if (!(userId && appLockView(before).on) || last === timeoutMs) {
				return;
			}
			const tap = { account: userId, timeoutMs };
			tapped.current = tap;
			if (stored.current?.account !== userId) {
				stored.current = { account: userId, timeoutMs: was };
			}
			const pick = { timeoutMs, type: "pick-timeout" } as const;
			const tightens = timeoutMs < was;
			if (tightens) {
				send(pick);
			}
			const save = persist(true, timeoutMs);
			try {
				await save.run;
				if (!current()) {
					return;
				}
				if (!tightens && save.isLatest()) {
					send(pick);
				}
				trackAppLockTimeoutChanged(posthog, timeoutMs);
			} catch {
				if (save.isLatest() && current()) {
					// What the phone holds now: a save queued before this one may have landed.
					const held = stored.current;
					if (held?.account === userId) {
						send({ timeoutMs: held.timeoutMs, type: "pick-timeout" });
					}
					toast(C.timeoutFailed, { variant: "danger" });
				}
			} finally {
				if (tapped.current === tap) {
					tapped.current = null;
				}
			}
		},
		[current, persist, posthog, read, send, userId]
	);

	return { afterSaves, disable, enable, pickTimeout, saveOff };
}
