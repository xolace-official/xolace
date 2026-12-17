import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { toast } from "@/components/shared/toast";
import type { AppLock } from "@/features/app-lock/app-lock-data";
import { appLockView } from "@/features/app-lock/app-lock-model";
import { DEFAULT_TIMEOUT_MS } from "@/features/app-lock/app-lock-setting";
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";
import {
	authenticate,
	canAuthenticate,
	readSetting,
	saveSetting,
} from "@/features/app-lock/device-lock";
import { useAppLockMachine } from "@/features/app-lock/use-app-lock-machine";
import {
	holdBeneath,
	useHoldBeneath,
} from "@/features/app-lock/use-hold-beneath";

/**
 * Binds the app lock model to the phone: the setting in SecureStore (per Clerk user),
 * `AppState` for the away clock, and `expo-local-authentication` for every prompt.
 * Mounted once, for the signed-in app (`AppLockData` in the protected layout). With no
 * account (between Clerk and Convex during a sign-out) it stays covered and reads nothing.
 */
export function useAppLockData(userId: string | null): AppLock {
	const { owner, read, send, state } = useAppLockMachine(userId);
	const view = appLockView(state);
	const [available, setAvailable] = useState<boolean | null>(null);

	const refreshAvailable = useCallback(async () => {
		setAvailable(await canAuthenticate().catch(() => false));
	}, []);

	/** Reads this account's setting; a read for an account that's gone is dropped. */
	const loadSetting = useCallback(async () => {
		if (!userId) {
			return;
		}
		const setting = await readSetting(userId).catch(() => null);
		if (owner() === userId) {
			send(
				setting
					? { ...setting, type: "setting-loaded" }
					: { type: "setting-failed" }
			);
		}
	}, [owner, send, userId]);

	/** After a failed read: locked, and read again at the next return or unlock. */
	const retryUnknownSetting = useCallback(() => {
		if (read().settingUnknown) {
			loadSetting();
		}
	}, [loadSetting, read]);

	useEffect(() => {
		loadSetting();
	}, [loadSetting]);

	useEffect(() => {
		refreshAvailable();
		const onChange = (next: string | null | undefined) => {
			if (next === "active" || next === "inactive" || next === "background") {
				const after = send({ at: Date.now(), state: next, type: "app-state" });
				// Held the moment it locks, not a render later, when a toast could slip out.
				// A route that waited can throw as it opens; the return still checks below.
				try {
					holdBeneath(appLockView(after));
				} catch (error) {
					console.error(
						"[app-lock] the route that waited couldn't open:",
						error
					);
				}
			}
			if (next === "active") {
				refreshAvailable();
				retryUnknownSetting();
			}
		};
		const subscription = AppState.addEventListener("change", onChange);
		// The model read the app state at render; a change before this listener existed
		// would otherwise leave it waiting for the next one, with no prompt and no button.
		if ((AppState.currentState === "active") !== read().active) {
			onChange(AppState.currentState);
		}
		return () => subscription.remove();
	}, [read, refreshAvailable, retryUnknownSetting, send]);

	useHoldBeneath(view, userId);

	/** Saves in the order they were asked for, so a quick off-then-on ends on. */
	const queue = useRef<Promise<unknown>>(Promise.resolve());
	const persist = useCallback(
		(enabled: boolean) => {
			// The timeout the model runs on, or the default if it was never read.
			const timeoutMs = read().timeoutMs ?? DEFAULT_TIMEOUT_MS;
			const run = queue.current.then(() =>
				userId ? saveSetting(userId, { enabled, timeoutMs }) : undefined
			);
			queue.current = run.catch(() => undefined);
			return run;
		},
		[read, userId]
	);

	/**
	 * The model has gone off, so its result counted; now the phone follows. If that
	 * fails, the lock comes back on, so the phone and the app never disagree.
	 */
	const saveOff = useCallback(async () => {
		try {
			await persist(false);
		} catch {
			send({ type: "enable" });
			toast(C.disableFailed, { variant: "danger" });
		}
	}, [persist, send]);

	useEffect(() => {
		const purpose = view.prompt;
		if (!purpose) {
			return;
		}
		const before = read();
		const started = send({ purpose, type: "unlock-started" });
		if (started === before || !started.unlocking) {
			return;
		}
		const generation = started.unlocking.generation;
		const account = owner();
		const finish = async () => {
			const result = await authenticate(purpose);
			// Generations start over for each account: this one's result can't count for the next.
			if (owner() !== account) {
				return;
			}
			const after = send({ generation, result, type: "unlock-result" });
			if (purpose !== "disable") {
				if (after.status === "unlocked") {
					retryUnknownSetting();
				}
				return;
			}
			if (after.status === "off") {
				await saveOff();
			} else if (result === "failed" || result === "no_passcode") {
				toast(C.disableFailed, { variant: "danger" });
			}
		};
		finish();
	}, [owner, read, retryUnknownSetting, saveOff, send, view.prompt]);

	return {
		actions: {
			disable: async () => {
				const { status, unlocking } = read();
				if (!userId || status !== "unlocked" || unlocking) {
					return;
				}
				// If the check itself fails, assume the phone can confirm, so it still prompts.
				const phoneCanConfirm = await canAuthenticate().catch(() => true);
				setAvailable(phoneCanConfirm);
				if (phoneCanConfirm) {
					send({ phoneCanConfirm, type: "disable" });
					return;
				}
				if (send({ phoneCanConfirm, type: "disable" }).status === "off") {
					await saveOff();
				}
			},
			enable: async () => {
				if (!(userId && available) || read().status !== "off") {
					return;
				}
				try {
					await persist(true);
					send({ type: "enable" });
				} catch {
					toast(C.enableFailed, { variant: "danger" });
				}
			},
			unlock: () => send({ type: "unlock" }),
		},
		state: {
			available,
			covered: view.covered,
			message: view.message,
			on: view.on,
			status: view.status,
			unlocking: view.unlocking,
		},
	};
}
