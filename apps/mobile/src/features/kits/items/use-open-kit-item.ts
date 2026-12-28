import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useConvex } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { router, useFocusEffect } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useRef } from "react";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { usePaywall } from "@/features/purchases/use-paywall";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { CHAT_V1 } from "@/lib/chat-v1";
import { playSoftPress } from "@/lib/haptics";
import { leftToolContent, openedFromTool } from "@/lib/tool-use/tool-use-store";
import { rosterHref, xolacerHref } from "@/lib/xolacer-paths";
import {
	type InstalledKit,
	type ItemOpen,
	itemOpen,
	toolFor,
} from "../kit-page-model";

type Specialty = FunctionArgs<
	typeof api.xolacerChat.specialtySuggestion
>["specialty"];

/** Where a kit item's content opens from, on the events and params that take an origin. */
const KIT_ITEM = "kit_item";

/**
 * Opens a kit item's content. A kit item is exactly as free as its content: a
 * free user's track meets the Plus sheet (`kit_item`, with its added line). A
 * Xolacer item picks the person by specialty when opened and never names one.
 * With the kit added, the tool is recorded as opened, so the content's finish
 * marks it used (`@/lib/tool-use`); opening alone never does.
 */
export function useOpenKitItem(installed: InstalledKit | null) {
	const convex = useConvex();
	const posthog = usePostHog();
	const locked = usePlusEntitlement().status === "free";
	// The Xolacer item waits on a read; it opens nothing once they've left the page.
	// Back on the page, an item's content was left unfinished (a finish marks the
	// tool before returning), so its tool is no longer in use; a track's or piece's stays
	// while it plays on, until its playback marks it or stops (`keptOnReturn`).
	const onPage = useRef<boolean>(true);
	useFocusEffect(() => {
		onPage.current = true;
		leftToolContent();
		return () => {
			onPage.current = false;
		};
	});

	const openXolacer = async (specialty: string) => {
		const person = await convex
			.query(api.xolacerChat.specialtySuggestion, {
				specialty: specialty as Specialty,
			})
			.catch((error: unknown) => {
				captureException(error);
				return null;
			});
		if (!onPage.current) {
			return;
		}
		if (person) {
			router.push(
				xolacerHref({ profileId: person.xolacerProfileId, specialty })
			);
		} else if (CHAT_V1) {
			router.push(rosterHref({ specialty }));
		} else {
			router.dismissTo(rosterHref({ specialty }));
		}
	};

	const go = (open: ItemOpen, itemKey: string) => {
		switch (open.kind) {
			case "exercise":
				router.push({
					params: { from: "kit", title: open.key },
					pathname: "/sit-with-this",
				});
				return;
			case "track":
				router.push({
					params: { from: KIT_ITEM, slug: open.key },
					pathname: "/player",
				});
				return;
			case "read":
				router.push({
					params: { from: KIT_ITEM, slug: open.key },
					pathname: "/library/[slug]",
				});
				return;
			case "piece":
				router.push({
					params: { id: open.key, installId: open.installId, itemKey },
					pathname: "/pieces/[id]",
				});
				return;
			case "xolacer":
				openXolacer(open.key);
				return;
			case "vent":
				router.push("/voice-vent");
				return;
			case "reflection":
				router.dismissTo("/reflect");
				return;
			default:
				return;
		}
	};

	return (item: KitPageItem) => {
		const open = itemOpen(item, installed);
		if (!open) {
			return;
		}
		playSoftPress();
		if (open.kind === "track" && locked) {
			// The existing Plus upsell events, with the kit item as their surface (#1223).
			posthog.capture("plus_upsell_tapped", { surface: KIT_ITEM });
			posthog.capture("plus_upsell_shown", { surface: KIT_ITEM });
			usePaywall.getState().open(KIT_ITEM);
			return;
		}
		const toolId = toolFor(installed, item.itemKey);
		if (toolId) {
			openedFromTool({
				kind: open.kind,
				...("key" in open ? { key: open.key } : {}),
				toolId,
			});
		}
		go(open, item.itemKey);
	};
}
