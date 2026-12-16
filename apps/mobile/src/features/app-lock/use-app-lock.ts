import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { toast } from "@/components/shared/toast";
import type { AppLock } from "@/features/app-lock/app-lock-data";
import {
	type AppLockEvent,
	type AppLockState,
	appLockStep,
	appLockView,
	initialAppLock,
	type UnlockPurpose,
	type UnlockResult,
} from "@/features/app-lock/app-lock-model";
import {
	type AppLockSetting,
	DEFAULT_TIMEOUT_MS,
	parseSetting,
	settingKey,
	writeSetting,
} from "@/features/app-lock/app-lock-setting";
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";

const readSetting = async (userId: string) =>
	parseSetting(await SecureStore.getItemAsync(settingKey(userId)));

const saveSetting = (userId: string, setting: AppLockSetting) =>
	SecureStore.setItemAsync(settingKey(userId), writeSetting(setting));

/** The phone can confirm it's the owner: a biometric or at least a passcode. */
async function canAuthenticate(): Promise<boolean> {
	const level = await LocalAuthentication.getEnrolledLevelAsync();
	return level !== LocalAuthentication.SecurityLevel.NONE;
}

function resultOf(
	outcome: LocalAuthentication.LocalAuthenticationResult
): UnlockResult {
	if (outcome.success) {
		return "success";
	}
	switch (outcome.error) {
		case "user_cancel":
		case "app_cancel":
		case "system_cancel":
		case "user_fallback":
			return "cancelled";
		case "passcode_not_set":
		case "not_enrolled":
			return "no_passcode";
		default:
			return "failed";
	}
}

/** Android 9 and 10 refuse a class 3 biometric with the PIN fallback, so they take class 2. */
const SECURITY_LEVEL =
	Platform.OS === "android" && Number(Platform.Version) < 30
		? "weak"
		: "strong";

async function authenticate(purpose: UnlockPurpose): Promise<UnlockResult> {
	try {
		return resultOf(
			await LocalAuthentication.authenticateAsync({
				// Android: a biometric, or the phone's PIN, pattern or password.
				biometricsSecurityLevel: SECURITY_LEVEL,
				disableDeviceFallback: false,
				promptMessage: C.prompt[purpose],
			})
		);
	} catch {
		return "failed";
	}
}

/** The model in a ref, so an event's next state is known at once (the prompt's generation). */
function useAppLockMachine() {
	const ref = useRef<AppLockState>(
		initialAppLock(AppState.currentState === "active")
	);
	const [state, setState] = useState(ref.current);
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
			disable: () => send({ type: "disable" }),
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
