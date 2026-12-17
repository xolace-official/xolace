import type { DevState } from "@/dev/dev-state";
import {
	type AppLock,
	AppLockProvider,
} from "@/features/app-lock/app-lock-data";
import { AppLockScreen } from "@/features/app-lock/app-lock-screen";
import {
	FAILED,
	LOCK_ACTIONS,
	LOCKED,
	UNAVAILABLE,
	UNLOCKING,
} from "@/features/app-lock/dev/fixtures";

const OPTIONS = { headerShown: false };
const ignore = () => undefined;

function FixtureLock({ state }: { state: AppLock["state"] }) {
	return (
		<AppLockProvider value={{ actions: LOCK_ACTIONS, state }}>
			<AppLockScreen onNeedHelp={ignore} />
		</AppLockProvider>
	);
}

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "locked",
		options: OPTIONS,
		Screen: () => <FixtureLock state={LOCKED} />,
		title: "Locked: the Unlock button, after a cancel",
	},
	{
		id: "unlocking",
		options: OPTIONS,
		Screen: () => <FixtureLock state={UNLOCKING} />,
		title: "Unlocking: the system prompt is up",
	},
	{
		id: "failed",
		options: OPTIONS,
		Screen: () => <FixtureLock state={FAILED} />,
		title: "Unlock failed: try again",
	},
	{
		id: "unavailable",
		options: OPTIONS,
		Screen: () => <FixtureLock state={UNAVAILABLE} />,
		title: "Unavailable: the phone has no passcode",
	},
];
