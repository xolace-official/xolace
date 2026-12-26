import { useAppLock } from "@/features/app-lock/app-lock-data";
import { useReadReceipts } from "@/features/chat/settings/use-read-receipts";
import { useReceiveLetters } from "@/features/letters/settings/use-letters-settings";
import {
	type AppLockSwitch,
	PrivacyData,
} from "@/features/settings/privacy/privacy-data";
import { PrivacyScreen } from "@/features/settings/privacy/privacy-screen";

export default function DataRoute() {
	const letters = useReceiveLetters();
	const readReceipts = useReadReceipts();
	const lock = useAppLock();
	// Both features name the same five timeouts; passing them both ways keeps them equal.
	const appLock: AppLockSwitch = {
		available: lock.state.available,
		on: lock.state.on,
		pickTimeout: lock.actions.pickTimeout,
		set: (on: boolean) => (on ? lock.actions.enable() : lock.actions.disable()),
		timeout: lock.state.timeout,
	};
	return (
		<PrivacyData
			appLock={appLock}
			letters={letters}
			readReceipts={readReceipts}
		>
			<PrivacyScreen />
		</PrivacyData>
	);
}
