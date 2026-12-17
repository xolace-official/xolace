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
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";
import { canAuthenticate, saveSetting } from "@/features/app-lock/device-lock";

type Machine = {
	read: () => AppLockState;
	send: (event: AppLockEvent) => AppLockState;
};

/**
 * The App lock settings (switch and timeout) for `useAppLockData`: each change is saved
 * to SecureStore in the order it was made, then sent to PostHog. The model decides first;
 * if the save fails it's undone, so the phone and the app never disagree.
 */
export function useLockSettings(
	userId: string | null,
	{ read, send }: Machine,
	setAvailable: (available: boolean) => void
) {
	const posthog = usePostHog();
	const queue = useRef<Promise<unknown>>(Promise.resolve());
	const persist = useCallback(
		(enabled: boolean, timeoutMs = read().timeoutMs ?? DEFAULT_TIMEOUT_MS) => {
			const run = queue.current.then(() =>
				userId ? saveSetting(userId, { enabled, timeoutMs }) : undefined
			);
			queue.current = run.catch(() => undefined);
			return run;
		},
		[read, userId]
	);

	/** The model has gone off, so its prompt counted; now the phone follows. */
	const saveOff = useCallback(async () => {
		try {
			await persist(false);
			trackAppLockDisabled(posthog);
		} catch {
			send({ type: "enable" });
			toast(C.disableFailed, { variant: "danger" });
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
				await persist(true);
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
			if (!userId || before.timeoutMs === timeoutMs) {
				return;
			}
			if (send({ timeoutMs, type: "pick-timeout" }) === before) {
				return;
			}
			try {
				await persist(true, timeoutMs);
				trackAppLockTimeoutChanged(posthog, timeoutMs);
			} catch {
				// Undone only if no later pick has replaced it.
				if (read().timeoutMs === timeoutMs) {
					send({
						timeoutMs: before.timeoutMs ?? DEFAULT_TIMEOUT_MS,
						type: "pick-timeout",
					});
				}
				toast(C.timeoutFailed, { variant: "danger" });
			}
		},
		[persist, posthog, read, send, userId]
	);

	return { disable, enable, pickTimeout, saveOff };
}
