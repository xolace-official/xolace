import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { toast } from "@/components/shared/toast";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_PAGE } from "./copy";
import { installFills } from "./items/device-fills";
import { forgetContacts, useReachOutMemory } from "./items/reach-out-memory";
import type { InstalledKit } from "./kit-page-model";

const ITEM = KIT_PAGE.item.remove;

/**
 * Taking things off their copy (#1236): the whole kit, or one item, and adding
 * a removed item back. Each runs after the page's own confirm; the server
 * purges the tools and what they taught in the background. A removed kit
 * takes the contacts this phone kept for it; a removed item's contact goes
 * with the page's stale-fill sweep.
 */
export function useKitCopy(installed: InstalledKit | null) {
	const uninstall = useMutation(api.kits.install.uninstall);
	const remove = useMutation(api.kits.install.removeItem);
	const restore = useMutation(api.kits.install.restoreItem);
	const changing = useSingleFlight();

	const removeKit = () =>
		changing.run(async () => {
			if (!installed) {
				return;
			}
			const result = await uninstall({
				installId: installed.installId as Id<"kit_installs">,
			}).catch((error: unknown) => {
				captureException(error);
				return null;
			});
			if (!result) {
				toast(KIT_PAGE.remove.failed, { variant: "danger" });
				return;
			}
			forgetContacts(
				installFills(installed.installId, useReachOutMemory.getState().contacts)
			);
			if (result.ok) {
				toast(KIT_PAGE.remove.done, { haptic: playSoftPress });
			} else {
				toast(KIT_PAGE.closed, { variant: "warning" });
			}
		});

	const change = (item: KitPageItem, how: "remove" | "restore") =>
		changing.run(async () => {
			if (!installed) {
				return;
			}
			const args = {
				installId: installed.installId as Id<"kit_installs">,
				itemKey: item.itemKey,
			};
			const result = await (how === "remove"
				? remove(args)
				: restore(args)
			).catch((error: unknown) => {
				captureException(error);
				return null;
			});
			if (!result) {
				toast(ITEM.failed, { variant: "danger" });
			} else if (result.ok) {
				if (how === "restore") {
					toast(ITEM.addedBack, { haptic: playAffirmativePress });
				}
			} else if (result.code === "unavailable") {
				toast(ITEM.gone, { variant: "warning" });
			} else {
				toast(KIT_PAGE.closed, { variant: "warning" });
			}
		});

	return {
		removeItem: (item: KitPageItem) => change(item, "remove"),
		removeKit,
		restoreItem: (item: KitPageItem) => change(item, "restore"),
	};
}
