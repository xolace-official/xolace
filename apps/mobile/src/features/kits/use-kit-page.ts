import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef } from "react";
import { type KitPageFrom, trackKitPageOpened } from "@/lib/kit-analytics";
import type { KitPageScreenData } from "./kit-page-data";
import { pageState } from "./kit-page-model";

/**
 * A support kit's page: the one place it reads Convex and sends `kit_page_opened`,
 * once per kit, with only coarse properties (no kit id, need or maker).
 */
export function useKitPage(
	kitId: string,
	from: KitPageFrom
): KitPageScreenData {
	const page = useQuery(api.kits.page.get, { kitId });
	const posthog = usePostHog();
	const sentFor = useRef<string | null>(null);

	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog the kit page opened, once per kit, when the read first says it is on the shelf.
	useEffect(() => {
		if (page?.kind !== "shelf" || sentFor.current === kitId) {
			return;
		}
		sentFor.current = kitId;
		trackKitPageOpened(posthog, {
			from,
			kitSource: "shelf",
			makerType: page.kit.maker.type,
		});
	}, [from, kitId, page, posthog]);

	return {
		actions: {
			getHelp: () => router.push("/crisis-resources"),
		},
		state: pageState(page),
	};
}
