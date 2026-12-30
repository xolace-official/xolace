import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { chatNotificationsAllowed } from "@xolace/backend/convex/lib/chatNotifications";
import { useMutation, useQuery } from "convex/react";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useState } from "react";
import { AppState, Linking } from "react-native";
import { toast } from "@/components/shared/toast";
import { NOTIFY_COPY as C } from "@/features/settings/notifications/copy";
import type {
	Notifications,
	ReachMeOn,
} from "@/features/settings/notifications/notifications-data";
import {
	chatChoice,
	chatPreviewsOf,
	dailyQuoteChoice,
	dailyQuoteOf,
	gentleChoice,
	gentleRemindersOn,
	nextNotificationPrefs,
	QUIET_DEFAULT,
	quietWith,
	toQuiet,
} from "@/features/settings/notifications/notifications-model";
import { trackChatPreviews } from "@/features/settings/notifications/previews/previews-analytics";
import {
	isSavingPreviews,
	savePreviews,
	useSavingPreviews,
} from "@/features/settings/notifications/previews/saves";
import { saveFailed } from "@/features/settings/use-save-failed";
import { useConnected } from "@/lib/connection/use-connection";
import {
	NEEDS_CONNECTION,
	useNeedsConnection,
} from "@/lib/connection/use-needs-connection";
import type { ComposedSwitch } from "@/lib/convex/use-push-switch";
import { deviceTimezone, preparePushDelivery } from "@/lib/push-delivery";
import { registerPhone, unregisterPhone } from "@/lib/push-registration";
import { getGrantedPushToken, getPushPermissionState } from "@/lib/push-token";
import { usePreferenceMutation } from "@/lib/use-preference-mutation";

function useOsBlocked() {
	const [osBlocked, setOsBlocked] = useState(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: reads the OS push permission on mount and on each return to the foreground.
	useEffect(() => {
		let cancelled = false;
		const check = async () => {
			const state = await getPushPermissionState();
			if (!cancelled) {
				setOsBlocked(state === "blocked");
			}
		};
		check().catch(() => undefined);
		const subscription = AppState.addEventListener("change", (status) => {
			if (status === "active") {
				check().catch(() => undefined);
			}
		});
		return () => {
			cancelled = true;
			subscription.remove();
		};
	}, []);
	return [osBlocked, setOsBlocked] as const;
}

export function useNotifications(
	reachMeOn: ReachMeOn | null,
	switches: Record<"gifts" | "letters" | "pieces", ComposedSwitch>,
	appLockOn: boolean
): Notifications {
	const preferences = useQuery(api.preferences.get);
	const updatePreferences = usePreferenceMutation();
	const registerToken = useMutation(api.notifications.registerToken);
	const removeToken = useMutation(api.notifications.removeToken);
	const posthog = usePostHog();
	const connected = useConnected();
	const needs = useNeedsConnection();
	const savingPreviews = useSavingPreviews();
	const [alertOpen, setAlertOpen] = useState(false);
	const [osBlocked, setOsBlocked] = useOsBlocked();

	const notifications = preferences?.notifications;

	const gentleReminders = !osBlocked && gentleRemindersOn(notifications);
	const chatNotifications =
		!osBlocked && chatNotificationsAllowed(notifications);
	const dailyQuote = dailyQuoteOf(notifications);
	const dailyQuoteOn = !osBlocked && dailyQuote.on;
	const delivering = gentleReminders || chatNotifications || dailyQuoteOn;

	const syncTimezone = async () => {
		const timezone = deviceTimezone();
		if (!timezone) {
			return;
		}
		try {
			await updatePreferences({ notificationTimezone: timezone });
		} catch {
			// Best effort: the next sync (each time notifications are turned on or the
			// app registers) sends the device's zone again.
		}
	};

	const readyToDeliver = async (autoEnable = true) => {
		const readiness = await preparePushDelivery(delivering, (pushToken) =>
			registerPhone(registerToken, {
				...(autoEnable ? {} : { autoEnable }),
				pushToken,
			})
		);
		if (readiness === "blocked") {
			setOsBlocked(true);
			setAlertOpen(true);
			return false;
		}
		setOsBlocked(false);
		if (readiness === "registered") {
			await syncTimezone();
		}
		return readiness !== "unavailable";
	};

	const dropToken = async () => {
		try {
			const token = await getGrantedPushToken();
			if (token) {
				await unregisterPhone(removeToken, token);
			}
		} catch (error) {
			// A token left on the server keeps sending pushes; worth knowing about.
			captureException(error);
		}
	};

	const applyToggles = async (next: { gentle: boolean; chat: boolean }) => {
		const turningOn =
			(next.gentle && !gentleReminders) || (next.chat && !chatNotifications);
		if (turningOn && !(await readyToDeliver())) {
			return;
		}
		updatePreferences({
			notifications: nextNotificationPrefs(next),
		}).catch(saveFailed);
		if (!(next.gentle || next.chat || dailyQuoteChoice(notifications))) {
			await dropToken();
		}
	};

	const applyDailyQuote = async (on: boolean) => {
		if (on && !dailyQuoteOn && !(await readyToDeliver(false))) {
			return;
		}
		updatePreferences({
			notificationDailyQuote: { enabled: on, slot: dailyQuote.slot },
		}).catch(saveFailed);
		if (!(on || gentleReminders || chatNotifications)) {
			await dropToken();
		}
	};

	const window = notifications?.quietWindow ?? null;
	const loading = preferences === undefined;

	// A feature's own push switch (Letters, Pieces, Gifts): off while the OS
	// blocks notifications, and turning it on then explains why it can't.
	const setSwitch = (sw: ComposedSwitch) => (on: boolean) => {
		if (loading || sw === null) {
			return;
		}
		if (on && osBlocked) {
			setAlertOpen(true);
			return;
		}
		sw.set(on);
	};
	const switchState = (sw: ComposedSwitch) =>
		loading || sw === null ? null : !osBlocked && sw.on;

	return {
		actions: {
			closeAlert: () => setAlertOpen(false),
			openReachMeOn: () => router.push("/settings/reach"),
			openSettings: () => {
				setAlertOpen(false);
				Linking.openSettings().catch(() => undefined);
			},
			setChat: (on) => {
				if (loading) {
					return;
				}
				applyToggles({ chat: on, gentle: gentleChoice(notifications) }).catch(
					() => undefined
				);
			},
			setChatPreviews: (previews) => {
				// One that takes back another still being saved always goes after it, or that one stands.
				if (!isSavingPreviews()) {
					if (previews === chatPreviewsOf(notifications)) {
						return;
					}
					if (!connected) {
						// Convex would hold it, and lose it as the app closes.
						toast(NEEDS_CONNECTION);
						return;
					}
				}
				trackChatPreviews(posthog, { value: previews });
				savePreviews(() =>
					updatePreferences({ notificationChatPreviews: previews })
				).catch(saveFailed);
			},
			setDailyQuote: (on) => {
				if (loading) {
					return;
				}
				applyDailyQuote(on).catch(() => undefined);
			},
			setDailyQuoteSlot: (slot) => {
				updatePreferences({
					notificationDailyQuote: {
						enabled: dailyQuoteChoice(notifications),
						slot,
					},
				}).catch(saveFailed);
			},
			setGifts: setSwitch(switches.gifts),
			setLetters: setSwitch(switches.letters),
			setPieces: setSwitch(switches.pieces),
			setQuiet: (on) => {
				if (loading) {
					return;
				}
				updatePreferences({
					notificationQuietWindow: on ? QUIET_DEFAULT : null,
				}).catch(saveFailed);
			},
			setQuietHour: (end, hour) => {
				updatePreferences({
					notificationQuietWindow: quietWith(window, end, hour),
				}).catch(saveFailed);
			},
			setReach: (reach) => {
				updatePreferences({ notificationReach: reach }).catch(saveFailed);
			},
			setReminders: (on) => {
				if (loading) {
					return;
				}
				applyToggles({ chat: chatChoice(notifications), gentle: on }).catch(
					() => undefined
				);
			},
		},
		state: {
			alertOpen,
			blocked: osBlocked,
			chat: chatNotifications,
			chatPreviews: chatNotifications ? chatPreviewsOf(notifications) : null,
			chatPreviewsLocked: needs !== undefined && !savingPreviews,
			chatPreviewsNeed: needs,
			chatPreviewsNote: appLockOn ? C.chatPreviewsNote : null,
			dailyQuote: { ...dailyQuote, on: dailyQuoteOn },
			gifts: switchState(switches.gifts),
			letters: switchState(switches.letters),
			loading,
			pieces: switchState(switches.pieces),
			quiet: toQuiet(window),
			reach: notifications?.reach ?? "warm",
			reachMeOn,
			reminders: gentleReminders,
		},
	};
}
