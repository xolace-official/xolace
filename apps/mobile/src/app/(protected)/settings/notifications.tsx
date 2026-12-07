import { useReachMeOnRow } from "@/features/reach-me-on/use-reach-me-on-row";
import { NotificationsData } from "@/features/settings/notifications/notifications-data";
import { NotificationsScreen } from "@/features/settings/notifications/notifications-screen";
import { usePushSwitch } from "@/lib/convex/use-push-switch";

export default function NotificationsRoute() {
	const reachMeOn = useReachMeOnRow();
	const gifts = usePushSwitch("gifts");
	const letters = usePushSwitch("letters");
	const pieces = usePushSwitch("pieces");
	return (
		<NotificationsData
			gifts={gifts}
			letters={letters}
			pieces={pieces}
			reachMeOn={reachMeOn}
		>
			<NotificationsScreen />
		</NotificationsData>
	);
}
