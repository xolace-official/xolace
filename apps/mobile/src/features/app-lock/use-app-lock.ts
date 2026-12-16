import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { toast } from "@/components/shared/toast";
import type { AppLock } from "@/features/app-lock/app-lock-data";
import {
	appLockStep,
	appLockView,
	initialAppLock,
} from "@/features/app-lock/app-lock-model";
import { DEFAULT_TIMEOUT_MS } from "@/features/app-lock/app-lock-setting";
import type {
	AppLockEvent,
	AppLockState,
	UnlockResult,
} from "@/features/app-lock/app-lock-types";
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";
import {
	authenticate,
	canAuthenticate,
	PROMPT_LEAVES_APP,
	readSetting,
	saveSetting,
} from "@/features/app-lock/device-lock";
import { clearFreshSignIn, isFreshSignIn } from "@/lib/fresh-sign-in";

/** The model in a ref, so an event's next state is known at once (the prompt's generation). */
function useAppLockMachine() {
	const ref = useRef<AppLockState>(
		initialAppLock(AppState.currentState === "active", {
			promptLeavesApp: PROMPT_LEAVES_APP,
			signedInNow: isFreshSignIn(),
		})
	);
	const [state, setState] = useState(ref.current);
	// The sign-in has been counted; a later mount (no new sign-in) locks as usual.
	useEffect(() => clearFreshSignIn(), []);
	const send = useCallback((event: AppLockEvent) => {
		ref.current = appLockStep(ref.current, event);
		setState(ref.current);
		return ref.current;
	}, []);
	return { send, state, stateRef: ref };
}

/**
 * Binds the app lock model to the phone: the setting in SecureStore (per Clerk user),
 * `AppState` for the away clock, and `expo-local-authentication` for every prompt.
 * Mounted once, for the signed-in app (`AppLockData` in the protected layout).
 */
export function useAppLockData(userId: string): AppLock {
	const { send, state, stateRef } = useAppLockMachine();
	const view = appLockView(state);
	const [available, setAvailable] = useState<boolean | null>(null);

	const refreshAvailable = useCallback(async () => {
		setAvailable(await canAuthenticate().catch(() => false));
	}, []);

	useEffect(() => {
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
		const subscription = AppState.addEventListener("change", (next) => {
			if (next === "active" || next === "inactive" || next === "background") {
				send({ at: Date.now(), state: next, type: "app-state" });
			}
			if (next === "active") {
				refreshAvailable();
			}
		});
		return () => subscription.remove();
	}, [refreshAvailable, send]);

	/** Off only once it's saved, and only while the prompt's result still counts. */
	const saveDisabled = useCallback(
		async (generation: number): Promise<UnlockResult> => {
			const current = () => stateRef.current.generation === generation;
			if (!current()) {
				return "cancelled";
			}
			const { timeoutMs } = stateRef.current;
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
		[stateRef, userId]
	);

	useEffect(() => {
		const purpose = view.prompt;
		if (!purpose) {
			return;
		}
		const before = stateRef.current;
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
	}, [saveDisabled, send, stateRef, view.prompt]);

	return {
		actions: {
			disable: async () => {
				const { status, timeoutMs, unlocking } = stateRef.current;
				if (status !== "unlocked" || unlocking) {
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
				if (!available || stateRef.current.status !== "off") {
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
