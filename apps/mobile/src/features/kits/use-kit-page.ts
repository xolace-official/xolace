import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef } from "react";
import { toast } from "@/components/shared/toast";
import { DAY_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { playAffirmativePress } from "@/lib/haptics";
import { type KitPageFrom, trackKitPageOpened } from "@/lib/kit-analytics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_PAGE } from "./copy";
import { staleFills } from "./items/device-fills";
import { forgetContacts, useReachOutMemory } from "./items/reach-out-memory";
import { useOpenKitItem } from "./items/use-open-kit-item";
import { usePlainItems } from "./items/use-plain-items";
import type { KitPageScreenData } from "./kit-page-data";
import { installSource, type KitAt, pageState } from "./kit-page-model";
import { useShareKit } from "./share/use-share-kit";
import { useStopSharing } from "./share/use-stop-sharing";
import { useInstalledKitChanges } from "./use-installed-kit-changes";

type AddResult = FunctionReturnType<typeof api.kits.install.add>;

function toastAdded(result: AddResult, viewYourKits: () => void) {
	if (!result.ok) {
		toast(result.code === "closed" ? KIT_PAGE.closed : KIT_PAGE.add.failed, {
			variant: "warning",
		});
		return;
	}
	toast(result.existing ? KIT_PAGE.add.already : KIT_PAGE.add.added, {
		action: { label: KIT_PAGE.add.view, onPress: viewYourKits },
		haptic: playAffirmativePress,
	});
}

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
	const addKit = useMutation(api.kits.install.add);
	const adding = useSingleFlight();
	const posthog = usePostHog();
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
	const stopSharing = useStopSharing();
	const state =
		read.phase === "ready" ? { ...read, changing: changes.changing } : read;

	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog the kit page opened, once per kit, when the read first shows it.
	useEffect(() => {
		// A maker opening their own kit isn't someone finding one.
		if (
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
	}, [from, page, posthog]);

	// biome-ignore lint/plugin/no-unreasoned-effect: drops the contacts this phone kept for slots the server says are no longer its fill (another phone refilled them, a person took them), so a third party's details don't outlive their use.
	useEffect(() => {
		if (installed) {
			forgetContacts(staleFills(installed, contacts, deviceKey));
		}
	}, [contacts, deviceKey, installed]);

	// Your kits may already be under this page (opened from it): go back to it then.
	const viewYourKits = () =>
		from === "installed" ? router.dismissTo("/kits") : router.push("/kits");

	const add = () =>
		adding.run(async () => {
			try {
				const result = await addKit({
					...which,
					acknowledgedUnreviewed: unchecked,
					source: installSource(at),
				});
				toastAdded(result, viewYourKits);
			} catch {
				toast(KIT_PAGE.add.failed, { variant: "danger" });
			}
		});

	return {
		actions: {
			add,
			didIt: plain.didIt,
			fillReachOut: plain.fillReachOut,
			getHelp: () => router.push("/crisis-resources"),
			openItem,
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
			restoreItem: changes.restoreItem,
			setTimerMinutes: plain.setTimerMinutes,
			startTimer: plain.startTimer,
			stopSharing: () => {
				if (read.phase === "ready") {
					stopSharing(read.kit.id);
				}
			},
			viewYourKits,
		},
		share,
		state,
	};
}
