import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { toast } from "@/components/shared/toast";
import type { AppLock } from "@/features/app-lock/app-lock-data";
import { appLockView } from "@/features/app-lock/app-lock-model";
import { DEFAULT_TIMEOUT_MS } from "@/features/app-lock/app-lock-setting";
import type { UnlockResult } from "@/features/app-lock/app-lock-types";
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";
import {
	authenticate,
	canAuthenticate,
	readSetting,
	saveSetting,
} from "@/features/app-lock/device-lock";
import { useAppLockMachine } from "@/features/app-lock/use-app-lock-machine";

/**
 * Binds the app lock model to the phone: the setting in SecureStore (per Clerk user),
 * `AppState` for the away clock, and `expo-local-authentication` for every prompt.
 * Mounted once, for the signed-in app (`AppLockData` in the protected layout). With no
 * account (between Clerk and Convex during a sign-out) it stays covered and reads nothing.
 */
export function useAppLockData(userId: string | null): AppLock {
	const { read, send, state } = useAppLockMachine(userId);
	const view = appLockView(state);
	const [available, setAvailable] = useState<boolean | null>(null);

	const refreshAvailable = useCallback(async () => {
		setAvailable(await canAuthenticate().catch(() => false));
	}, []);

	useEffect(() => {
		if (!userId) {
			return;
		}
		let live = true;
		const load = async () => {
			const setting = await readSetting(userId).catch(() => null);
			if (live) {
				send(
					setting
						? { ...setting, type: "setting-loaded" }
						: { type: "setting-failed" }
				);
			}
		};
		load();
		return () => {
			live = false;
		};
	}, [send, userId]);

	useEffect(() => {
		refreshAvailable();
		const onChange = (next: string | null | undefined) => {
			if (next === "active" || next === "inactive" || next === "background") {
				send({ at: Date.now(), state: next, type: "app-state" });
			}
			if (next === "active") {
				refreshAvailable();
			}
		};
		const subscription = AppState.addEventListener("change", onChange);
		// The model read the app state at render; a change before this listener existed
		// would otherwise leave it waiting for the next one, with no prompt and no button.
		if ((AppState.currentState === "active") !== read().active) {
			onChange(AppState.currentState);
		}
		return () => subscription.remove();
	}, [read, refreshAvailable, send]);

	/** Off only once it's saved, and only while the prompt's result still counts. */
	const saveDisabled = useCallback(
		async (generation: number): Promise<UnlockResult> => {
			const current = () => read().generation === generation;
			if (!(userId && current())) {
				return "cancelled";
			}
			const { timeoutMs } = read();
			const saved = await saveSetting(userId, { enabled: false, timeoutMs })
				.then(() => true)
				.catch(() => false);
			if (saved && !current()) {
				// The model drops this result, so the lock stays on: keep the phone agreeing.
				await saveSetting(userId, { enabled: true, timeoutMs }).catch(
					() => null
				);
			}
			return saved ? "success" : "failed";
		},
		[read, userId]
	);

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
		const finish = async () => {
			const result = await authenticate(purpose);
			const done =
				purpose === "disable" && result === "success"
					? await saveDisabled(generation)
					: result;
			send({ generation, result: done, type: "unlock-result" });
			if (purpose === "disable" && done !== "success" && done !== "cancelled") {
				toast(C.disableFailed, { variant: "danger" });
			}
		};
		finish();
	}, [saveDisabled, send, read, view.prompt]);

	return {
		actions: {
			disable: async () => {
				const { status, timeoutMs, unlocking } = read();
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
				try {
					await saveSetting(userId, { enabled: false, timeoutMs });
					send({ phoneCanConfirm, type: "disable" });
				} catch {
					toast(C.disableFailed, { variant: "danger" });
				}
			},
			enable: async () => {
				if (!(userId && available) || read().status !== "off") {
					return;
				}
				try {
					await saveSetting(userId, {
						enabled: true,
						timeoutMs: DEFAULT_TIMEOUT_MS,
					});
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
