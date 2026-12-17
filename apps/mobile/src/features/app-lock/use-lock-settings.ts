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
	type LockTimeout,
	timeoutMsOf,
} from "@/features/app-lock/app-lock-setting";
import type {
	AppLockEvent,
	AppLockState,
} from "@/features/app-lock/app-lock-types";
import { appLockView } from "@/features/app-lock/app-lock-view";
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";
import { canAuthenticate, saveSetting } from "@/features/app-lock/device-lock";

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
		if (send({ phoneCanConfirm, type: "disable" }).status === "off") {
			await saveOff();
		}
	}, [read, saveOff, send, setAvailable, userId]);

	const enable = useCallback(
		async (available: boolean | null) => {
			if (!(userId && available) || read().status !== "off") {
				return;
			}
			try {
				await persist(true).run;
				const on = send({ type: "enable" });
				trackAppLockEnabled(posthog, on.timeoutMs ?? DEFAULT_TIMEOUT_MS);
			} catch {
				toast(C.enableFailed, { variant: "danger" });
			}
		},
		[persist, posthog, read, send, userId]
	);

	/** Never prompts: Settings is only reachable unlocked (#1138). */
	const pickTimeout = useCallback(
		async (timeout: LockTimeout) => {
			const before = read();
			const timeoutMs = timeoutMsOf(timeout);
			const was = before.timeoutMs ?? DEFAULT_TIMEOUT_MS;
			if (!(userId && appLockView(before).on) || was === timeoutMs) {
				return;
			}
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
			}
		},
		[persist, posthog, read, send, userId]
	);

	return { disable, enable, pickTimeout, saveOff };
}
