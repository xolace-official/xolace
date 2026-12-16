import { useAppLock } from "@/features/app-lock/app-lock-data";
import { useReceiveLetters } from "@/features/letters/settings/use-letters-settings";
import { PrivacyData } from "@/features/settings/privacy/privacy-data";
import { PrivacyScreen } from "@/features/settings/privacy/privacy-screen";

export default function DataRoute() {
	const letters = useReceiveLetters();
	const lock = useAppLock();
	const appLock = {
		available: lock.state.available,
		on: lock.state.on,
		set: (on: boolean) => (on ? lock.actions.enable() : lock.actions.disable()),
	};
	return (
		<PrivacyData appLock={appLock} letters={letters}>
			<PrivacyScreen />
		</PrivacyData>
	);
}
