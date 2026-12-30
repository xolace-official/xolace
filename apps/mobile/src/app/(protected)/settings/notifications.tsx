import { useAppLock } from "@/features/app-lock/app-lock-data";
import { useReachMeOnRow } from "@/features/reach-me-on/use-reach-me-on-row";
import { NotificationsData } from "@/features/settings/notifications/notifications-data";
import { NotificationsScreen } from "@/features/settings/notifications/notifications-screen";
import { usePushSwitch } from "@/lib/convex/use-push-switch";

export default function NotificationsRoute() {
	const reachMeOn = useReachMeOnRow();
	const appLock = useAppLock();
	const gifts = usePushSwitch("gifts");
	const letters = usePushSwitch("letters");
	const pieces = usePushSwitch("pieces");
	return (
		<NotificationsData
			appLockOn={appLock.state.on}
			gifts={gifts}
			letters={letters}
			pieces={pieces}
			reachMeOn={reachMeOn}
		>
			<NotificationsScreen />
		</NotificationsData>
	);
}
