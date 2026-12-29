import {
	DEFAULT_CHANNEL_ID,
	SOUND_CHANNELS,
} from "@xolace/backend/convex/lib/notificationSounds";
import { nativeApplicationVersion } from "expo-application";
import Constants from "expo-constants";
import { isDevice } from "expo-device";
import {
	AndroidImportance,
	getExpoPushTokenAsync,
	getPermissionsAsync,
	requestPermissionsAsync,
	setNotificationChannelAsync,
} from "expo-notifications";
import { Platform } from "react-native";
import { CHAT_V1 } from "@/lib/chat-v1";
import { showsMessages } from "@/modules/chat-push";

/**
 * What this build tells the server with every token it registers: it draws a
 * kit item on a check-in's next step, so its pushes may hint at one (#1252).
 * `appVersion` is what gets it Chat v1's pushes, and none of the older chat ones (#1322), so only
 * a build that has Chat v1 to open says it. `canShowMessages`: its pushes for chat messages hold only
 * ids, and Android shows nothing of them by itself (#1325).
 */
export const PUSH_BUILD = {
	canShowKitItem: true as const,
	...(CHAT_V1 && {
		appVersion:
			nativeApplicationVersion ?? Constants.expoConfig?.version ?? "unknown",
		platform: Platform.OS === "ios" ? ("ios" as const) : ("android" as const),
		...(showsMessages() && { canShowMessages: true as const }),
	}),
};

export type PushPermissionState = "granted" | "undetermined" | "blocked";

/** Permission state. `blocked`: iOS allows one ask and Android hard-denies after two, so only
 * device settings restore it. */
export async function getPushPermissionState(): Promise<PushPermissionState> {
	const { status, canAskAgain } = await getPermissionsAsync();
	if (status === "granted") {
		return "granted";
	}
	return canAskAgain ? "undetermined" : "blocked";
}

export async function getGrantedPushToken(): Promise<string | null> {
	const { status } = await getPermissionsAsync();
	if (status !== "granted") {
		return null;
	}
	return requestPushToken();
}

export async function requestPushToken(): Promise<string | null> {
	if (!isDevice) {
		console.log("Push notifications require a physical device");
		return null;
	}

	if (Platform.OS === "android") {
		await setNotificationChannelAsync(DEFAULT_CHANNEL_ID, {
			importance: AndroidImportance.MAX,
			lightColor: "#6C63FF",
			name: "default",
			vibrationPattern: [0, 250, 250, 250],
		});

		// One channel per sound: on Android the sound belongs to the channel, not the payload.
		// A channel's sound is fixed once created on a device; replacing a sound needs a new id.
		for (const channel of SOUND_CHANNELS) {
			// biome-ignore lint/performance/noAwaitInLoops: channels are created one at a time, so a failed create stops the rest and reaches the caller as before
			await setNotificationChannelAsync(channel.id, {
				importance: AndroidImportance.MAX,
				lightColor: "#6C63FF",
				name: channel.name,
				sound: channel.sound,
				vibrationPattern: [0, 250, 250, 250],
			});
		}
	}

	const { status: existingStatus } = await getPermissionsAsync();

	let finalStatus = existingStatus;

	if (existingStatus !== "granted") {
		const { status } = await requestPermissionsAsync();
		finalStatus = status;
	}

	if (finalStatus !== "granted") {
		console.log("Push notification permission not granted");
		return null;
	}

	const projectId =
		Constants.expoConfig?.extra?.eas?.projectId ??
		Constants.easConfig?.projectId;

	if (!projectId) {
		console.error("No EAS projectId found for push token registration");
		return null;
	}

	try {
		const { data: token } = await getExpoPushTokenAsync({
			projectId,
		});
		return token;
	} catch (err) {
		console.log(
			"Failed to fetch Expo push token (will retry on next launch):",
			err
		);
		return null;
	}
}
