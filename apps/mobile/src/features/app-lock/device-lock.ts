/** The phone's side of the app lock: where the setting lives, and the system prompt. */

import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import {
	type AppLockSetting,
	parseSetting,
	settingKey,
	writeSetting,
} from "@/features/app-lock/app-lock-setting";
import type {
	UnlockPurpose,
	UnlockResult,
} from "@/features/app-lock/app-lock-types";
import { APP_LOCK_COPY as C } from "@/features/app-lock/copy";
import { unlockResultOf } from "@/features/app-lock/unlock-outcome";

export const readSetting = async (userId: string) =>
	parseSetting(await SecureStore.getItemAsync(settingKey(userId)));

export const saveSetting = (userId: string, setting: AppLockSetting) =>
	SecureStore.setItemAsync(settingKey(userId), writeSetting(setting));

/** The phone can confirm it's the owner: a biometric or at least a passcode. */
export async function canAuthenticate(): Promise<boolean> {
	const level = await LocalAuthentication.getEnrolledLevelAsync();
	return level !== LocalAuthentication.SecurityLevel.NONE;
}

/** Android 7–10 (API 24–29, minSdk 24): the passcode fallback is its own screen, behind the app. */
const OLD_ANDROID = Platform.OS === "android" && Number(Platform.Version) < 30;

/** The prompt's passcode screen sends the app to the background (`AppLockOptions`). */
export const PROMPT_LEAVES_APP = OLD_ANDROID;

/** Android 7–10 (API 24–29) refuse a class 3 biometric with the PIN fallback, so they take class 2. */
const SECURITY_LEVEL = OLD_ANDROID ? "weak" : "strong";

export async function authenticate(
	purpose: UnlockPurpose
): Promise<UnlockResult> {
	try {
		return unlockResultOf(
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
