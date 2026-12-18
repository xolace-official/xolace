import { Platform } from "react-native";
import type { AppLockMessage } from "@/features/app-lock/app-lock-types";

const methods =
	Platform.OS === "ios"
		? "Face ID, Touch ID or your phone’s passcode"
		: "your fingerprint, face or your phone’s PIN";

export const APP_LOCK_COPY = {
	disableFailed: "Couldn’t turn off the app lock. Try again.",
	enableFailed: "Couldn’t turn on the app lock. Try again.",
	messages: {
		failed: "That didn’t work. Try again.",
		no_passcode: "Set a passcode on your phone to unlock Xolace.",
	} satisfies Record<AppLockMessage, string>,
	needHelp: "Need help now?",
	needHelpHint: "Shows crisis lines for your country. Xolace stays locked.",
	prompt: {
		disable: "Turn off the app lock",
		unlock: "Unlock Xolace",
	},
	subtitle: `Use ${methods} to open it.`,
	timeoutFailed: "Couldn’t change when Xolace locks. Try again.",
	title: "Xolace is locked",
	unlock: "Unlock",
	unlocking: "Unlocking…",
} as const;
