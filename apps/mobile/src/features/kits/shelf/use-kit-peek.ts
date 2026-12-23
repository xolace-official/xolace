import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import type { ReportSurface } from "../report/report-model";
import { askParams } from "../share/share-model";
import { useSendLink } from "../share/use-send-link";
import { useAddKit } from "../use-add-kit";
import type { KitPeek } from "./kit-peek-data";

/**
 * What a shelf card's long press can do without opening the kit (#1192): add
 * it, send its link and report it (#1247).
 */
export function useKitPeek({
	fromYourKits,
}: {
	fromYourKits: boolean;
}): KitPeek {
	const mine = useQuery(api.kits.mine.ids);
	const add = useAddKit(() =>
		fromYourKits ? router.dismissTo("/kits") : router.push("/kits")
	);
	const made = (kitId: Id<"kits">) => mine?.made.includes(kitId) ?? false;
	const { send } = useSendLink({
		// Only a kit that left the shelf since the menu opened: a maker's own.
		onAsk: (ask, { kitId }) =>
			router.push({
				params: { kitId, ...askParams(ask) },
				pathname: "/kits/share",
			}),
		onCrisis: () => router.push("/crisis-resources"),
		onSent: () => undefined,
	});
	return {
		actions: {
			add: (kitId) => {
				add({ kitId, source: "shelf" });
			},
			report: (kitId) =>
				router.push({
					params: { kitId, surface: "shelf" satisfies ReportSurface },
					pathname: "/kits/report",
				}),
			sendLink: (kitId) => {
				send({ kitId }, { ownKit: made(kitId) });
			},
		},
		state: {
			has: (kitId) => mine?.installed.includes(kitId) ?? false,
			made,
		},
	};
}
