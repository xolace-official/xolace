import { useGiftsPushSwitch } from "@/features/gifts/push/use-gifts-push";
import { useLettersPushSwitch } from "@/features/letters/settings/use-letters-settings";
import { usePiecesPushSwitch } from "@/features/pieces/notice/use-pieces-push";
import { useReachMeOnRow } from "@/features/reach-me-on/use-reach-me-on-row";
import { NotificationsData } from "@/features/settings/notifications/notifications-data";
import { NotificationsScreen } from "@/features/settings/notifications/notifications-screen";

export default function NotificationsRoute() {
	const reachMeOn = useReachMeOnRow();
	const gifts = useGiftsPushSwitch();
	const letters = useLettersPushSwitch();
	const pieces = usePiecesPushSwitch();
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
