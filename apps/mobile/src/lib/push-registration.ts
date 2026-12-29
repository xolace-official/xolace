import type { api } from "@xolace/backend/api";
import type { ReactMutation } from "convex/react";
import { create } from "zustand";
import { PUSH_BUILD } from "@/lib/push-token";

type Notifications = typeof api.notifications;
export interface Registration {
	pushToken: string;
}

/**
 * What this phone is registered under for the person here, a new one each time. Undefined until this
 * run has registered it, and null once it was taken back. Whatever needs the server to know this
 * phone first waits for it (`features/chat/push`).
 */
const useNow = create<{ is: Registration | null | undefined }>(() => ({
	is: undefined,
}));
export const useRegistration = () => useNow(({ is }) => is);
/** The token this run registered it under, so far as it knows. */
export const registeredToken = () => useNow.getState().is?.pushToken;

/** What an earlier run registered it under for the person here. */
let earlier: string | undefined;
export const wasRegisteredUnder = (pushToken: string | undefined) => {
	earlier = pushToken;
};
/** That, while this run has neither registered it nor taken it back. It can have another by now. */
export const earlierToken = () =>
	useNow.getState().is === undefined ? earlier : undefined;
export const isRegistered = (as: Registration) => useNow.getState().is === as;

/** How often it was taken back. */
let takenBack = 0;

/** Pushes for the person here come to this phone from now on. */
export async function registerPhone(
	register: ReactMutation<Notifications["registerToken"]>,
	how: { autoEnable?: false; pushToken: string }
): Promise<void> {
	const before = takenBack;
	await register({ ...PUSH_BUILD, ...how });
	if (takenBack === before) {
		useNow.setState({ is: { pushToken: how.pushToken } });
	}
}

/** And no longer. */
export async function unregisterPhone(
	remove: ReactMutation<Notifications["removeToken"]>,
	pushToken: string
): Promise<void> {
	takenBack += 1;
	useNow.setState({ is: null });
	await remove({ pushToken });
}

/** The server didn't know it under this one: nothing more is asked with it. */
export function dropRegistration(as: Registration): void {
	if (isRegistered(as)) {
		useNow.setState({ is: undefined });
	}
}
