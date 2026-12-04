import * as Sentry from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";

type PiecesSwitch = { on: boolean; set: (on: boolean) => void } | null;

const report = (error: unknown) => Sentry.captureException(error);

/**
 * The Pieces switch in Settings › Notifications (#1005): on until the maker
 * turns it off. Null while it loads. Shown at once, offline too.
 */
export function usePiecesPushSwitch(): PiecesSwitch {
	const on = useQuery(api.pieces.settings.getPush);
	const setPush = useMutation(api.pieces.settings.setPush).withOptimisticUpdate(
		(store, args) => {
			store.setQuery(api.pieces.settings.getPush, {}, args.on);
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
