import * as Sentry from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";

type GiftsSwitch = { on: boolean; set: (on: boolean) => void } | null;

const report = (error: unknown) => Sentry.captureException(error);

/**
 * The Gifts switch in Settings › Notifications (#1032): the giver's push when
 * a gift of theirs is claimed. On until they turn it off. Null while it loads.
 */
export function useGiftsPushSwitch(): GiftsSwitch {
	const on = useQuery(api.gifts.settings.getPush);
	const setPush = useMutation(api.gifts.settings.setPush).withOptimisticUpdate(
		(store, args) => {
			store.setQuery(api.gifts.settings.getPush, {}, args.on);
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
