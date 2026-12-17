import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";

/** A switch a screen draws: null while it loads. */
export type ComposedSwitch = { on: boolean; set: (on: boolean) => void } | null;

/** Each feature with its own push switch, by the module that holds it. */
const SETTINGS = {
	gifts: api.gifts.settings,
	letters: api.letters.settings,
	pieces: api.pieces.settings,
} as const;

const report = (error: unknown) => captureException(error);

/**
 * A feature's push switch in Settings › Notifications: on until the person
 * turns it off. Null while it loads. A tap shows at once, offline too.
 */
export function usePushSwitch(feature: keyof typeof SETTINGS): ComposedSwitch {
	const settings = SETTINGS[feature];
	const on = useQuery(settings.getPush);
	const setPush = useMutation(settings.setPush).withOptimisticUpdate(
		(store, args) => {
			store.setQuery(settings.getPush, {}, args.on);
		}
	);
	if (on === undefined) {
		return null;
	}
	return {
		on,
		set: (next) => {
			setPush({ on: next }).catch(report);
		},
	};
}
