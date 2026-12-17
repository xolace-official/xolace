import { useState } from "react";
import type { AppLockStatus } from "@/features/app-lock/app-lock-types";
import {
	type LockHelp,
	type LockHelpEvent,
	lockHelpStep,
} from "@/features/app-lock/lock-help";

/**
 * Crisis help on the lock's window (`lock-help.ts`). The status is folded in during render,
 * not in an effect, so a lock that comes back never draws one frame of the last one's help.
 */
export function useLockHelp(status: AppLockStatus) {
	const [help, setHelp] = useState<LockHelp>({
		backFromHelp: false,
		readingHelp: false,
		status,
	});
	if (help.status !== status) {
		setHelp(lockHelpStep(help, { status, type: "status" }));
	}
	const send = (event: LockHelpEvent) =>
		setHelp((current) => lockHelpStep(current, event));
	const current = help.status === status;
	return {
		backFromHelp: current && help.backFromHelp,
		closeHelp: () => send({ type: "close-help" }),
		needHelp: () => send({ type: "need-help" }),
		readingHelp: current && help.readingHelp,
	};
}
