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
export const isRegistered = (as: Registration) => useNow.getState().is === as;

/** Pushes for the person here come to this phone from now on. */
export async function registerPhone(
	register: ReactMutation<Notifications["registerToken"]>,
	how: { autoEnable?: false; pushToken: string }
): Promise<void> {
	await register({ ...PUSH_BUILD, ...how });
	useNow.setState({ is: { pushToken: how.pushToken } });
}

/** And no longer. */
export async function unregisterPhone(
	remove: ReactMutation<Notifications["removeToken"]>,
	pushToken: string
): Promise<void> {
	useNow.setState({ is: null });
	await remove({ pushToken });
}

/** The server didn't know it under this one: nothing more is asked with it. */
export function dropRegistration(as: Registration): void {
	if (isRegistered(as)) {
		useNow.setState({ is: undefined });
	}
}
