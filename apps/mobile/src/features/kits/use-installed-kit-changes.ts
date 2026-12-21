import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "@/components/shared/toast";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_PAGE } from "./copy";
import { installFills } from "./items/device-fills";
import { forgetContacts, useReachOutMemory } from "./items/reach-out-memory";
import type { InstalledKit } from "./kit-page-model";

const ITEM = KIT_PAGE.item.remove;

/** What removing or adding back an item answers: add back can also find it gone. */
type ItemChange =
	| FunctionReturnType<typeof api.kits.install.removeItem>
	| FunctionReturnType<typeof api.kits.install.restoreItem>;

/** Null when the call itself failed (offline, a server error): reported, not thrown. */
function reported<T>(call: Promise<T>): Promise<T | null> {
	return call.catch((error: unknown) => {
		captureException(error);
		return null;
	});
}

/** The toast for an item change the server refused, or one that never arrived. */
function toastRefused(result: ItemChange | null) {
	if (!result) {
		toast(ITEM.failed, { variant: "danger" });
	} else if (!result.ok) {
		toast(result.code === "unavailable" ? ITEM.gone : KIT_PAGE.closed, {
			variant: "warning",
		});
	}
}

/**
 * Changes to their installed kit (#1236): removing the whole kit or one item,
 * and adding a removed item back. Each runs after the page's own confirm; the
 * server purges the tools and what they taught in the background. Removing
 * the kit drops the contacts this phone kept for it; a removed item's contact
 * goes with the page's stale-fill sweep.
 */
export function useInstalledKitChanges(installed: InstalledKit | null) {
	const uninstall = useMutation(api.kits.install.uninstall);
	const remove = useMutation(api.kits.install.removeItem);
	const restore = useMutation(api.kits.install.restoreItem);
	const changing = useSingleFlight();

	const removeKit = () =>
		changing.run(async () => {
			if (!installed) {
				return;
			}
			const result = await reported(
				uninstall({ installId: installed.installId })
			);
			if (!result) {
				toast(KIT_PAGE.remove.failed, { variant: "danger" });
			} else if (result.ok) {
				forgetContacts(
					installFills(
						installed.installId,
						useReachOutMemory.getState().contacts
					)
				);
				toast(KIT_PAGE.remove.done, { haptic: playSoftPress });
			} else {
				toast(KIT_PAGE.closed, { variant: "warning" });
			}
		});

	const removeItem = (item: KitPageItem) =>
		changing.run(async () => {
			if (installed) {
				toastRefused(
					await reported(
						remove({ installId: installed.installId, itemKey: item.itemKey })
					)
				);
			}
		});

	const restoreItem = (item: KitPageItem) =>
		changing.run(async () => {
			if (!installed) {
				return;
			}
			const result = await reported(
				restore({ installId: installed.installId, itemKey: item.itemKey })
			);
			if (result?.ok) {
				toast(ITEM.addedBack, { haptic: playAffirmativePress });
			} else {
				toastRefused(result);
			}
		});

	return { removeItem, removeKit, restoreItem };
}
