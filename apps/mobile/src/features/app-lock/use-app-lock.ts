import { useCallback, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { toast } from "@/components/shared/toast";
import type { AppLock } from "@/features/app-lock/app-lock-data";
import {
	DEFAULT_TIMEOUT_MS,
	lockTimeoutOf,
} from "@/features/app-lock/app-lock-setting";
import { appLockView } from "@/features/app-lock/app-lock-view";
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";
import {
	authenticate,
	canAuthenticate,
	readSetting,
} from "@/features/app-lock/device-lock";
import { useAppLockMachine } from "@/features/app-lock/use-app-lock-machine";
import {
	holdBeneath,
	useHoldBeneath,
} from "@/features/app-lock/use-hold-beneath";
import { useLockSettings } from "@/features/app-lock/use-lock-settings";

/** Now, on the wall clock and the steady one (`Moment`). */
const now = () => ({ at: Date.now(), steady: performance.now() });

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

	// biome-ignore lint/plugin/no-manual-memo: in the app-state effect's deps.
	const refreshAvailable = useCallback(async () => {
		setAvailable(await canAuthenticate().catch(() => false));
	}, []);

	const settings = useLockSettings(userId, { owner, read, send }, setAvailable);
	const { afterSaves, saveOff } = settings;

	/**
	 * Reads this account's setting once the saves under way have landed (an account that
	 * comes back mid-save reads what it chose); a read for an account that's gone is dropped.
	 */
	// biome-ignore lint/plugin/no-manual-memo: in the load effect's deps.
	const loadSetting = useCallback(async () => {
		if (!userId) {
			return;
		}
		await afterSaves(userId);
		const setting = await readSetting(userId).catch(() => null);
		if (owner() === userId) {
			send(
				setting
					? { ...setting, type: "setting-loaded" }
					: { type: "setting-failed" }
			);
		}
	}, [afterSaves, owner, send, userId]);

	/** After a failed read: locked, and read again at the next return or unlock. */
	// biome-ignore lint/plugin/no-manual-memo: in the app-state and unlock effects' deps.
	const retryUnknownSetting = useCallback(() => {
		if (read().settingUnknown) {
			loadSetting();
		}
	}, [loadSetting, read]);

	// biome-ignore lint/plugin/no-unreasoned-effect: loads this account's lock setting from the secure store.
	useEffect(() => {
		loadSetting();
	}, [loadSetting]);

	// biome-ignore lint/plugin/no-unreasoned-effect: feeds AppState changes into the lock machine and native holds, and rechecks device-lock support.
	useEffect(() => {
		refreshAvailable();
		const onChange = (next: string | null | undefined) => {
			if (next === "active" || next === "inactive" || next === "background") {
				const before = appLockView(read());
				const after = appLockView(
					send({ ...now(), state: next, type: "app-state" })
				);
				// Held the moment it locks, not a render later, when a toast could slip out.
				// Android lets capture through now too: its cover is a Modal, whose window
				// copies FLAG_SECURE when it opens. iOS's cover is a view on the same window,
				// so its blocks stay until the cover has rendered (`useHoldBeneath`).
				holdBeneath(
					Platform.OS === "ios"
						? {
								...after,
								blocksCapture: after.blocksCapture || before.blocksCapture,
							}
						: after
				);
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

	// biome-ignore lint/plugin/no-unreasoned-effect: runs the device's biometric prompt when the lock asks for one, and applies its result.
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
		const { generation } = started.unlocking;
		const account = owner();
		const finish = async () => {
			const result = await authenticate(purpose);
			// Generations start over for each account: this one's result can't count for the next.
			if (owner() !== account) {
				return;
			}
			const after = send({
				...now(),
				generation,
				result,
				type: "unlock-result",
			});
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
			disable: settings.disable,
			enable: () => settings.enable(available),
			help: (open: boolean) => send({ open, type: "help" }),
			pickTimeout: settings.pickTimeout,
			unlock: () => send({ type: "unlock" }),
		},
		state: {
			available,
			covered: view.covered,
			message: view.message,
			on: view.on,
			status: view.status,
			timeout: lockTimeoutOf(state.timeoutMs ?? DEFAULT_TIMEOUT_MS),
			unlocking: view.unlocking,
		},
	};
}
