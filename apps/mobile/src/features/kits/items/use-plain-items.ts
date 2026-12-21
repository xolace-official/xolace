import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { router } from "expo-router";
import { Linking } from "react-native";
import { toast } from "@/components/shared/toast";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";
import { KIT_PAGE } from "../copy";
import type { InstalledKit } from "../kit-page-model";
import { type ReachOutFill, reachOutUrl } from "./plain-item-model";

const COPY = KIT_PAGE.item.plain;

/**
 * A plain item's actions on their copy (#1235): run its timer, set their
 * minutes, fill its reach out slot and go through to that person, or say "I
 * did it". Going through, the timer ending (on its screen) and "I did it" mark
 * the item's tool used; opening alone never does.
 */
export function usePlainItems(installed: InstalledKit | null) {
	const markUsed = useMutation(api.kits.itemUse.markUsed);
	const setTimer = useMutation(api.kits.install.setTimer);

	/** True once the server took the mark (it may still mark nothing, memory off). */
	const mark = async (item: KitPageItem, signal: "did_it" | "reached_out") => {
		if (!installed) {
			return false;
		}
		const result = await markUsed({
			installId: installed.installId as Id<"kit_installs">,
			itemKey: item.itemKey,
			signal,
		}).catch((error: unknown) => {
			captureException(error);
			return null;
		});
		return result?.ok === true;
	};

	const didIt = async (item: KitPageItem) => {
		if (await mark(item, "did_it")) {
			toast(COPY.didItDone, { haptic: playAffirmativePress });
		} else {
			toast(COPY.failed, { variant: "danger" });
		}
	};

	// The timer starts from these, so it runs offline; it checks their copy too.
	const startTimer = (item: KitPageItem, minutes: number) => {
		if (!installed) {
			return;
		}
		playSoftPress();
		router.push({
			params: {
				installId: installed.installId,
				itemKey: item.itemKey,
				minutes: String(minutes),
				name: item.name,
			},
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
