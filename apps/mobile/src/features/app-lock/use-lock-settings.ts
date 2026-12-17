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

type Machine = {
	read: () => AppLockState;
	send: (event: AppLockEvent) => AppLockState;
};

/**
 * The App lock settings (switch and timeout) for `useAppLockData`: each change is saved
 * to SecureStore in the order it was made, then sent to PostHog. A change that makes the
 * lock stricter applies at once; one that loosens it only once it's saved. A failed save
 * that is still the latest puts the app back to what the phone holds, with a toast; one a
 * later save replaced is moot.
 */
export function useLockSettings(
	userId: string | null,
	{ read, send }: Machine,
	setAvailable: (available: boolean) => void
) {
	const posthog = usePostHog();
	const queue = useRef<Promise<unknown>>(Promise.resolve());
	const saves = useRef(0);
	/** The timeout the phone holds, once a save this session has landed. */
	const stored = useRef<number | null>(null);
	/** The last timeout tapped while its save runs: a looser one isn't shown until saved. */
	const tapped = useRef<{ timeoutMs: number } | null>(null);
	const persist = useCallback(
		(enabled: boolean, timeoutMs = read().timeoutMs ?? DEFAULT_TIMEOUT_MS) => {
			saves.current += 1;
			const id = saves.current;
			const run = queue.current.then(async () => {
				if (userId) {
					await saveSetting(userId, { enabled, timeoutMs });
					stored.current = timeoutMs;
				}
			});
			queue.current = run.catch(() => undefined);
			return { isLatest: () => id === saves.current, run };
		},
		[read, userId]
	);

	/** The model has gone off, so its prompt counted; now the phone follows. */
	const saveOff = useCallback(async () => {
		const save = persist(false);
		try {
			await save.run;
			trackAppLockDisabled(posthog);
		} catch {
			if (save.isLatest()) {
				send({ type: "enable" });
				toast(C.disableFailed, { variant: "danger" });
			}
		}
	}, [persist, posthog, send]);

	const disable = useCallback(async () => {
		const { status, unlocking } = read();
		if (!userId || status !== "unlocked" || unlocking) {
			return;
		}
		// If the check itself fails, assume the phone can confirm, so it still prompts.
		const phoneCanConfirm = await canAuthenticate().catch(() => true);
		setAvailable(phoneCanConfirm);
		const before = read();
		const after = send({ phoneCanConfirm, type: "disable" });
		if (after !== before && after.status === "off") {
			await saveOff();
		}
	}, [read, saveOff, send, setAvailable, userId]);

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
				trackAppLockEnabled(posthog, on.timeoutMs ?? DEFAULT_TIMEOUT_MS);
			} catch {
				if (save.isLatest()) {
					// Never saved on, so it goes off again without a prompt.
					send({ phoneCanConfirm: false, type: "disable" });
					toast(C.enableFailed, { variant: "danger" });
				}
			}
		},
		[persist, posthog, read, send, userId]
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
			const last = tapped.current?.timeoutMs ?? was;
			if (!(userId && appLockView(before).on) || last === timeoutMs) {
				return;
			}
			const tap = { timeoutMs };
			tapped.current = tap;
			stored.current ??= was;
			const pick = { timeoutMs, type: "pick-timeout" } as const;
			const tightens = timeoutMs < was;
			if (tightens) {
				send(pick);
			}
			const save = persist(true, timeoutMs);
			try {
				await save.run;
				if (!tightens && save.isLatest()) {
					send(pick);
				}
				trackAppLockTimeoutChanged(posthog, timeoutMs);
			} catch {
				if (save.isLatest()) {
					send({ timeoutMs: stored.current, type: "pick-timeout" });
					toast(C.timeoutFailed, { variant: "danger" });
				}
			} finally {
				if (tapped.current === tap) {
					tapped.current = null;
				}
			}
		},
		[persist, posthog, read, send, userId]
	);

	return { disable, enable, pickTimeout, saveOff };
}
