import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { router, useIsPreview } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef } from "react";
import { DAY_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { playSoftPress } from "@/lib/haptics";
import { type KitPageFrom, trackKitPageOpened } from "@/lib/kit-analytics";
import { useBlockMaker } from "./block/use-block-maker";
import { staleFills } from "./items/device-fills";
import { forgetContacts, useReachOutMemory } from "./items/reach-out-memory";
import { useOpenKitItem } from "./items/use-open-kit-item";
import { usePlainItems } from "./items/use-plain-items";
import type { KitPageScreenData } from "./kit-page-data";
import {
	installSource,
	type KitAt,
	pageState,
	takeOut,
} from "./kit-page-model";
import type { ReportSurface } from "./report/report-model";
import { useFixKit } from "./share/use-send-fix";
import { useShareKit } from "./share/use-share-kit";
import { useStopSharing } from "./share/use-stop-sharing";
import { useAddKit } from "./use-add-kit";
import { useInstalledKitChanges } from "./use-installed-kit-changes";
import { useTakeBack } from "./use-take-back";

/**
 * A support kit's page, by its id or a share link's: the one place it reads
 * Convex and sends `kit_page_opened`, once per kit, with only coarse properties
 * (no kit id, need or maker). Adding sends `kit_installed` from the server.
 */
export function useKitPage(at: KitAt, from: KitPageFrom): KitPageScreenData {
	// Only a reach out slot's person reads the clock, and none expires: a day is plenty.
	const which = "shareId" in at ? { shareId: at.shareId } : { kitId: at.kitId };
	const page = useQuery(api.kits.page.get, {
		...which,
		now: useQueryNow(DAY_MS),
	});
	const posthog = usePostHog();
	const isPreview = useIsPreview();
	const sentFor = useRef<string | null>(null);
	const contacts = useReachOutMemory((s) => s.contacts);
	const deviceKey = useReachOutMemory((s) => s.deviceKey);
	const read = pageState(page, contacts, deviceKey);
	const installed = read.phase === "ready" ? read.installed : null;
	const openItem = useOpenKitItem(installed);
	const plain = usePlainItems(installed);
	const unchecked = read.phase === "ready" && read.unchecked;
	const changes = useInstalledKitChanges(installed, unchecked);
	const share = useShareKit(which, read.phase === "ready" && read.isMaker);
	const fix = useFixKit(read.phase === "ready" ? read.kit.id : null);
	const stopSharing = useStopSharing();
	const review = useTakeBack();
	const { blockMaker, unblockMaker } = useBlockMaker(which, read);
	const state =
		read.phase === "ready"
			? { ...read, changing: changes.changing, takingBack: review.busy }
			: read;

	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog the kit page opened, once per kit, when the read first shows it.
	useEffect(() => {
		// A maker opening their own kit isn't someone finding one, and a long
		// press on its card only peeks at it.
		if (
			isPreview ||
			!page ||
			page.kind === "closed" ||
			page.isMaker ||
			sentFor.current === page.kit.id
		) {
			return;
		}
		sentFor.current = page.kit.id;
		trackKitPageOpened(posthog, {
			from,
			kitSource: page.kind,
			makerType: page.kit.maker.type,
		});
	}, [from, isPreview, page, posthog]);

	// biome-ignore lint/plugin/no-unreasoned-effect: drops the contacts this phone kept for slots the server says are no longer its fill (another phone refilled them, a person took them), so a third party's details don't outlive their use.
	useEffect(() => {
		if (installed) {
			forgetContacts(staleFills(installed, contacts, deviceKey));
		}
	}, [contacts, deviceKey, installed]);

	// Your kits may already be under this page (opened from it): go back to it then.
	const viewYourKits = () =>
		from === "installed" ? router.dismissTo("/kits") : router.push("/kits");

	const addKit = useAddKit(viewYourKits);

	return {
		actions: {
			add: () =>
				addKit({
					...which,
					acknowledgedUnreviewed: unchecked,
					source: installSource(at),
				}),
			appeal: () => {
				if (read.phase === "ready") {
					router.push({
						params: { kitId: read.kit.id },
						pathname: "/kits/appeal",
					});
				}
			},
			blockMaker,
			didIt: plain.didIt,
			editItem: ({ itemKey }) => {
				if (read.phase === "ready") {
					router.push({
						params: { itemKey, kitId: read.kit.id },
						pathname: "/kits/edit-item",
					});
				}
			},
			editKit: () => {
				if (read.phase === "ready") {
					router.push({
						params: { from: "edit", kitId: read.kit.id },
						pathname: "/kits/make",
					});
				}
			},
			fillReachOut: plain.fillReachOut,
			getHelp: () => router.push("/crisis-resources"),
			openItem,
			openMaker: () => {
				if (read.phase === "ready" && read.xolacerProfileId) {
					router.push({
						params: { profileId: read.xolacerProfileId },
						pathname: "/xolacer/[profileId]",
					});
				}
			},
			openRemix: (kitId) => {
				playSoftPress();
				router.push({ params: { kitId }, pathname: "/kits/[kitId]" });
			},
			putOnShelf: () => {
				if (read.phase === "ready") {
					router.push({
						params: { kitId: read.kit.id },
						pathname: "/kits/submit",
					});
				}
			},
			reachOut: plain.reachOut,
			remix: () => {
				if (read.phase === "ready") {
					router.push({
						params: { from: "remix", kitId: read.kit.id },
						pathname: "/kits/make",
					});
				}
			},
			removeItem: changes.removeItem,
			removeKit: changes.removeKit,
			report: () => {
				if (read.phase === "ready") {
					router.push({
						params: {
							...which,
							surface: (read.installed
								? "installed"
								: "page") satisfies ReportSurface,
						},
						pathname: "/kits/report",
					});
				}
			},
			restoreItem: changes.restoreItem,
			setSuggestions: changes.setSuggestions,
			setTimerMinutes: plain.setTimerMinutes,
			startTimer: plain.startTimer,
			stopSharing: () => {
				if (read.phase === "ready") {
					stopSharing(read.kit.id, takeOut(read) ?? "link");
				}
			},
			takeBack: () => {
				if (read.phase === "ready") {
					review.takeBack(read.kit.id);
				}
			},
			takeMakers: changes.takeMakers,
			unblockMaker,
			viewYourKits,
		},
		fix,
		share,
		state,
	};
}
