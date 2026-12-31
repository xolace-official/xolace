import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import {
	addNotificationResponseReceivedListener,
	clearLastNotificationResponse,
	getLastNotificationResponse,
	getPermissionsAsync,
	setNotificationHandler,
} from "expo-notifications";
import { useNavigationContainerRef, usePathname } from "expo-router";
import { useEffect, useEffectEvent, useState } from "react";
import { Platform } from "react-native";
import { showWaits } from "@/lib/connect-notice";
import { opensKeptLinks } from "@/lib/kept-link";
import { markNotificationTap } from "@/lib/last-notification-tap";
import { makeWay } from "@/lib/make-way";
import { sendRoute } from "@/lib/navigation-gate";
import { suppressedInForeground } from "@/lib/notification-suppression";
import {
	type NotificationTapPlan,
	notificationTapPlan,
	subscribeToNotificationTaps,
} from "@/lib/notification-tap";
import { isMicrophoneOpen } from "@/lib/open-microphone";
import { registerPhone } from "@/lib/push-registration";
import { requestPushToken } from "@/lib/push-token";
import { useAppStore } from "@/store/store";

setNotificationHandler({
	// Called inside expo's try/await, so a throw here lands as a rejection would.
	handleNotification: (notification) => {
		const show = !suppressedInForeground(notification.request.content.data);
		return Promise.resolve({
			shouldPlaySound: show,
			shouldSetBadge: show,
			shouldShowBanner: show,
			shouldShowList: show,
		});
	},
});

export function useNotifications() {
	const { isSignedIn } = useAuth();
	const registerToken = useMutation(api.notifications.registerToken);
	const markResultedInSession = useMutation(
		api.notifications.markResultedInSession
	);
	const updatePreferences = useMutation(api.preferences.update);
	const setLastNotification = useAppStore((s) => s.setLastNotification);
	const [expoPushToken, setExpoPushToken] = useState<string | null>(null);
	const preferences = useQuery(api.preferences.get);
	const notificationsEnabled = preferences?.notifications.enabled;

	// biome-ignore lint/plugin/no-unreasoned-effect: registers this device's push token while signed in with notifications on.
	useEffect(() => {
		if (!isSignedIn) {
			return;
		}

		let cancelled = false;

		async function register() {
			if (notificationsEnabled !== true) {
				return;
			}

			const { status } = await getPermissionsAsync();
			if (status !== "granted") {
				return;
			}

			const token = await requestPushToken();
			if (token && !cancelled) {
				setExpoPushToken(token);
				await registerPhone(registerToken, { pushToken: token });

				try {
					const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
					if (timezone) {
						await updatePreferences({ notificationTimezone: timezone });
					}
				} catch {
					// Best effort: the next launch registers again and resends the zone.
				}
			}
		}

		register();

		return () => {
			cancelled = true;
		};
	}, [isSignedIn, notificationsEnabled, registerToken, updatePreferences]);

	const navigationRef = useNavigationContainerRef();
	const pathname = usePathname();
	const pathnameNow = useEffectEvent(() => pathname);

	// biome-ignore lint/plugin/no-unreasoned-effect: subscribes to notification taps, and a kept question's link, while signed in.
	useEffect(() => {
		if (!isSignedIn) {
			return;
		}

		// Web's emitter stub throws UnavailabilityError synchronously for these two, which
		// would take the whole protected layout down; it tolerates only the listener.
		const native = Platform.OS !== "web";

		// Through the gate: a tap that lands while the app lock covers opens after unlock.
		const open = ({ closes, navigation }: NotificationTapPlan) => {
			if (navigation) {
				sendRoute({
					...navigation,
					// In the router's queue ahead of the screen, so both are one change: a screen opened while
					// iOS is still closing a sheet is dropped.
					before: () =>
						makeWay(closes ?? [], (pop) => navigationRef.dispatch(pop)),
				});
			}
		};

		const stopLinks = opensKeptLinks((keptId) =>
			open(
				notificationTapPlan(
					{ keptId, type: "gentle_return" },
					null,
					Date.now(),
					pathnameNow(),
					navigationRef.getRootState()
				)
			)
		);
		const stopTaps = subscribeToNotificationTaps(
			{
				clear: native ? clearLastNotificationResponse : () => undefined,
				getLast: native ? getLastNotificationResponse : () => null,
				subscribe: addNotificationResponseReceivedListener,
			},
			(response) => {
				markNotificationTap();
				const { content } = response.notification.request;
				const screens = navigationRef.getRootState();
				const plan = notificationTapPlan(
					content.data,
					content.body,
					Date.now(),
					pathnameNow(),
					screens
				);

				if (plan.logId) {
					markResultedInSession({
						logId: plan.logId as Id<"notification_log">,
					});
				}
				if (plan.banner) {
					setLastNotification({
						content: plan.banner.content,
						notificationId: plan.banner
							.notificationId as Id<"notification_log">,
					});
				}
				if (plan.waits) {
					showWaits(plan.waits, { silent: isMicrophoneOpen(screens) });
				}
				open(plan);
			}
		);
		return () => {
			stopLinks();
			stopTaps();
		};
	}, [isSignedIn, markResultedInSession, navigationRef, setLastNotification]);

	return { expoPushToken };
}
