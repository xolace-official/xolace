import { api } from "@xolace/backend/api";
import { validateSpaceName } from "@xolace/backend/convex/lib/spaceName";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { type Href, useFocusEffect, useRouter } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useRef, useState } from "react";
import { Linking } from "react-native";
import { toast } from "@/components/shared/toast";
import { useFullContext } from "@/lib/convex/use-full-context";
import { type KitOffer, offerHref } from "@/lib/kit-offer/kit-offer";
import { LANDING } from "@/lib/landing";
import { useSessionEndHref } from "@/lib/path-session/session-end-href";
import { useProfileSummary } from "@/lib/profile-summary";
import { useSingleFlight } from "@/lib/use-single-flight";
import { useAppStore } from "@/store/store";
import { trackPeerLine } from "../analytics";
import { COPY, type PathId } from "../copy";
import { type ResourceRow, WRITE_SCREENS } from "../reflect-model";
import { reportFailure } from "./report-failure";
import { extractErrorMessage } from "./session-service";
import type { PeerLine } from "./use-peer-line";
import type { useReflectionMachine } from "./use-reflection-machine";
import type { useSoloOffer } from "./use-solo-offer";

type Machine = ReturnType<typeof useReflectionMachine>;

/** The line they tapped goes along, to be first on that screen. */
const activityHref = (
	path: Exclude<PathId, "exit">,
	line: PeerLine | null
): Href => {
	if (path === "solo") {
		return "/sit-with-this";
	}
	return line
		? { params: { lineId: line.id }, pathname: "/peer-reflections" }
		: "/peer-reflections";
};

export function useWhereNext(
	m: Machine,
	{
		heard,
		peerLine,
		setHeard,
		solo,
	}: {
		/** The session they left with "I just needed to say it". */
		heard: Id<"sessions"> | null;
		/** What the peers tile shows. */
		peerLine: PeerLine | null;
		setHeard: (heard: Id<"sessions"> | null) => void;
		solo: ReturnType<typeof useSoloOffer>;
	}
) {
	const router = useRouter();
	const posthog = usePostHog();
	const context = useFullContext();
	const summary = useProfileSummary();
	const updatePreferences = useMutation(api.preferences.update);
	const clearReplySeed = useAppStore((s) => s.clearReplySeed);
	const endHref = useSessionEndHref(heard);
	const going = useSingleFlight();
	// Taking a path waits on a save; it opens nothing once they've left Reflect.
	const onReflect = useRef<boolean>(true);
	useFocusEffect(() => {
		onReflect.current = true;
		return () => {
			onReflect.current = false;
		};
	});
	const goOn = (href: Href) => {
		if (onReflect.current) {
			router.replace(href);
		}
	};

	if (heard && m.state.screen === "error") {
		setHeard(null);
	}

	const [asked, setAsked] = useState(false);
	const [spaceNameOpen, setSpaceNameOpen] = useState(false);
	const prefs = context?.preferences;
	if (
		m.state.screen === "path-selection" &&
		!asked &&
		prefs &&
		!prefs.spaceName &&
		!prefs.spaceNamePromptDismissed
	) {
		setAsked(true);
		setSpaceNameOpen(true);
	}

	const completePath = useMutation(api.sessions.completePath);
	/**
	 * Trying the offered item is the solo path taken: it closes the session, as
	 * a sit's end would, since the kit's page doesn't come back here (#1251).
	 */
	const tryKitItem = async (offer: KitOffer) => {
		const { sessionId } = m;
		if (!(sessionId && (await m.handleSelectSolo()))) {
			return;
		}
		goOn(offerHref(offer));
		await completePath({ pathCompleted: true, sessionId });
	};

	const leave = () => {
		solo.pass();
		if (router.canGoBack()) {
			router.back();
		} else {
			router.dismissTo(LANDING);
		}
	};

	const goPath = (path: PathId) =>
		going.run(async () => {
			if (path === "exit") {
				setHeard(m.sessionId);
				await m.handleSelectExit();
				return;
			}
			if (path === "solo" && solo.offer && solo.take()) {
				await tryKitItem(solo.offer).catch(reportFailure);
				return;
			}
			const selected = await (path === "solo"
				? m.handleSelectSolo()
				: m.handleSelectPeers());
			if (selected) {
				if (path === "peers" && peerLine) {
					trackPeerLine(posthog, "peer_line_opened");
				}
				goOn(activityHref(path, peerLine));
			}
		});

	return {
		close: () => {
			const { entryText, screen, selectedTextures } = m.state;
			const wrote = screen !== "idle" && entryText.trim().length > 0;
			if (WRITE_SCREENS.has(screen) && (wrote || selectedTextures.length > 0)) {
				toast(COPY.write.draftKept);
			}
			clearReplySeed();
			leave();
		},
		dismissSpaceName: () => {
			setSpaceNameOpen(false);
			updatePreferences({ spaceNamePromptDismissed: true }).catch(
				reportFailure
			);
		},
		finish: () => router.replace(endHref("exit")),
		goPath: (path: PathId) => {
			goPath(path);
		},
		openHelp: () => router.push("/crisis-resources?from=idle_button"),
		openResource: (row: ResourceRow) => {
			if (row.href) {
				Linking.openURL(row.href).catch(reportFailure);
			}
		},
		saveSpaceName: async (name: string): Promise<string | null> => {
			const checked = validateSpaceName(name);
			if (!checked.ok) {
				return checked.message;
			}
			try {
				await updatePreferences({ spaceName: checked.trimmed });
				setSpaceNameOpen(false);
				return null;
			} catch (error) {
				reportFailure(error);
				return extractErrorMessage(error);
			}
		},
		spaceNameOpen,
		stepAway: () => {
			toast(m.state.heldSend ? COPY.write.draftKept : COPY.wait.keepsGoing);
			leave();
		},
		streak: summary?.currentStreak ?? null,
	};
}
