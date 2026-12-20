import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { router } from "expo-router";
import { Linking } from "react-native";
import { toast } from "@/components/shared/toast";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";
import type { UsedSignal } from "@/lib/tool-use/use-mark-tool-used";
import { KIT_PAGE } from "../copy";
import { type InstalledKit, toolFor } from "../kit-page-model";
import { type ReachOutFill, reachOutUrl } from "./plain-item-model";

const COPY = KIT_PAGE.item.plain;

/**
 * A plain item's actions on their copy (#1235): run its timer, set their
 * minutes, fill its reach out slot and go through to that person, or say "I
 * did it". Going through, the timer ending (on its screen) and "I did it" mark
 * the item's tool used; opening alone never does.
 */
export function usePlainItems(installed: InstalledKit | null) {
	const markUsed = useMutation(api.memory.tools.markUsed);
	const setTimer = useMutation(api.kits.install.setTimer);

	const mark = (item: KitPageItem, signal: UsedSignal) => {
		const toolId = toolFor(installed, item.itemKey);
		if (!toolId) {
			return Promise.resolve();
		}
		return markUsed({
			signal,
			toolId: toolId as Id<"memory_items">,
		}).catch((error: unknown) => captureException(error));
	};

	const didIt = async (item: KitPageItem) => {
		await mark(item, "did_it");
		toast(COPY.didItDone, { haptic: playAffirmativePress });
	};

	const startTimer = (item: KitPageItem, minutes: number) => {
		const toolId = toolFor(installed, item.itemKey);
		if (!toolId) {
			return;
		}
		playSoftPress();
		router.push({
			params: { minutes: String(minutes), name: item.name, toolId },
			pathname: "/kits/timer",
		});
	};

	const setTimerMinutes = async (item: KitPageItem, minutes: number) => {
		if (!installed) {
			return;
		}
		const result = await setTimer({
			installId: installed.installId,
			itemKey: item.itemKey,
			minutes,
		}).catch(() => null);
		if (!result?.ok) {
			toast(COPY.failed, { variant: "danger" });
		}
	};

	const fillReachOut = (item: KitPageItem, slot: string) => {
		if (!installed) {
			return;
		}
		router.push({
			params: { installId: installed.installId, itemKey: item.itemKey, slot },
			pathname: "/kits/reach-out",
		});
	};

	const reachOut = async (
		item: KitPageItem,
		fill: ReachOutFill,
		how: "call" | "message"
	) => {
		playSoftPress();
		const url = reachOutUrl(
			how,
			fill.kind === "contact" ? fill.number : undefined
		);
		try {
			await Linking.openURL(url);
		} catch {
			toast(COPY.noNumber, { variant: "warning" });
			return;
		}
		await mark(item, "reached_out");
	};

	return { didIt, fillReachOut, reachOut, setTimerMinutes, startTimer };
}
