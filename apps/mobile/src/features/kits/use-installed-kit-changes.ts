import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { usePostHog } from "posthog-react-native";
import { useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";
import { trackKitSuggestionsSwitched } from "@/lib/kit-analytics";
import { KIT_PAGE } from "./copy";
import { deviceFillKey, installFills } from "./items/device-fills";
import { forgetContacts, useReachOutMemory } from "./items/reach-out-memory";
import type { InstalledKit, KitChange } from "./kit-page-model";

const ITEM = KIT_PAGE.item.remove;

/** What removing or adding back an item answers: add back can also find it gone. */
type ItemChange =
	| FunctionReturnType<typeof api.kits.install.removeItem>
	| FunctionReturnType<typeof api.kits.install.restoreItem>;

/** By the code. The last is a kit taken off the shelf since the page asked. */
const REFUSED = {
	closed: KIT_PAGE.closed,
	needs_acknowledgement: ITEM.failed,
	unavailable: ITEM.gone,
} as const;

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
		toast(REFUSED[result.code], { variant: "warning" });
	}
}

/**
 * Changes to their installed kit (#1236): removing the whole kit or one item,
 * adding a removed item back, and taking the maker's words for one they edited.
 * Each runs after the page's own confirm; the server purges the tools and what they taught in the background. One runs
 * at a time: `changing` says which, so the page disables the rest and shows
 * the item changing, and one asked for meanwhile says so rather than vanish.
 * Removing the kit, or one item, drops the contacts this phone kept for it
 * as soon as the server says so, page open or not; the page's stale-fill
 * sweep catches the rest. `unchecked`: a kit shared by link, where adding an
 * item back comes after its own alert, which the server asks for (#1240).
 * And whether Xolace offers anything from it unasked (#1251).
 */
export function useInstalledKitChanges(
	installed: InstalledKit | null,
	unchecked: boolean
) {
	const uninstall = useMutation(api.kits.install.uninstall);
	const remove = useMutation(api.kits.install.removeItem);
	const restore = useMutation(api.kits.install.restoreItem);
	const makers = useMutation(api.kits.install.takeMakersVersion);
	const setOffers = useMutation(api.kits.install.setOffers);
	const posthog = usePostHog();
	const { status: plan } = usePlusEntitlement();
	const [changing, setChanging] = useState<KitChange | null>(null);
	// The state lags a render; this guards two taps in one.
	const running = useRef<boolean>(false);

	const run = async (
		change: KitChange,
		work: (copy: InstalledKit) => Promise<void>
	) => {
		if (!installed) {
			return;
		}
		if (running.current) {
			toast(KIT_PAGE.remove.busy, { variant: "warning" });
			return;
		}
		running.current = true;
		setChanging(change);
		await work(installed).finally(() => {
			running.current = false;
			setChanging(null);
		});
	};

	const removeKit = () =>
		run({ kind: "kit" }, async (copy) => {
			const result = await reported(uninstall({ installId: copy.installId }));
			if (!result) {
				toast(KIT_PAGE.remove.failed, { variant: "danger" });
			} else if (result.ok) {
				forgetContacts(
					installFills(copy.installId, useReachOutMemory.getState().contacts)
				);
				toast(KIT_PAGE.remove.done, { haptic: playSoftPress });
			} else {
				toast(KIT_PAGE.closed, { variant: "warning" });
			}
		});

	const removeItem = (item: KitPageItem) =>
		run({ itemKey: item.itemKey, kind: "remove" }, async (copy) => {
			const result = await reported(
				remove({ installId: copy.installId, itemKey: item.itemKey })
			);
			if (result?.ok) {
				forgetContacts([deviceFillKey(copy.installId, item.itemKey)]);
			}
			toastRefused(result);
		});

	const restoreItem = (item: KitPageItem) =>
		run({ itemKey: item.itemKey, kind: "restore" }, async (copy) => {
			const result = await reported(
				restore({
					acknowledgedUnreviewed: unchecked,
					installId: copy.installId,
					itemKey: item.itemKey,
				})
			);
			if (result?.ok) {
				toast(ITEM.addedBack, { haptic: playAffirmativePress });
			} else {
				toastRefused(result);
			}
		});

	const takeMakers = ({ itemKey }: KitPageItem) =>
		run({ itemKey, kind: "makers" }, async (copy) => {
			toastRefused(
				await reported(makers({ installId: copy.installId, itemKey }))
			);
		});

	// Not through `run`: it changes no item, so nothing on the page waits for it.
	const setSuggestions = async (on: boolean) => {
		if (!installed) {
			return;
		}
		const result = await reported(
			setOffers({ installId: installed.installId, on })
		);
		if (!result?.ok) {
			toast(KIT_PAGE.suggestions.failed, { variant: "danger" });
			return;
		}
		trackKitSuggestionsSwitched(posthog, { on, plan, scope: "one_kit" });
		if (!on) {
			toast(KIT_PAGE.suggestions.off, { haptic: playSoftPress });
		}
	};

	return {
		changing,
		removeItem,
		removeKit,
		restoreItem,
		setSuggestions,
		takeMakers,
	};
}
