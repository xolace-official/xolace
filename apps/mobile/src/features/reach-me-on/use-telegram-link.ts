import { api } from "@xolace/backend/convex/_generated/api";
import { useAction } from "convex/react";
import { setStringAsync } from "expo-clipboard";
import { usePostHog } from "posthog-react-native";
import { useEffect, useEffectEvent, useReducer, useRef, useState } from "react";
import { Linking } from "react-native";
import { toast } from "@/components/shared/toast";
import {
	deviceRegion,
	TELEGRAM_OUTREACH_CONSENT_VERSION,
} from "@/features/reach-me-on/link-consent";
import {
	canReuseLink,
	isLinking,
	linkFlow,
	linkMsLeft,
	shareInFlight,
} from "@/features/reach-me-on/link-flow";
import type { ChannelEntry } from "@/features/reach-me-on/reach-view";
import { convexErrorCode } from "@/lib/convex-error-code";

type LinkSource = "settings" | "offer_card";
interface Minted {
	at: number;
	url: string;
}

const CONFIRMATION_MS = 4000;

function mintFailure(error: unknown): string {
	switch (convexErrorCode(error)) {
		case "telegram_unavailable":
			return "Telegram isn't available for check-ins right now.";
		case "rate_limited":
			return "That's a lot of links in a short time. Try again in a few minutes.";
		default:
			return "Couldn't make a link. Check your connection and try again.";
	}
}

export function useTelegramLink(
	telegram: ChannelEntry | undefined,
	source: LinkSource = "settings"
) {
	const createLink = useAction(api.outreach.telegram.link.createLink);
	const posthog = usePostHog();
	const [step, dispatch] = useReducer(linkFlow, "idle");
	const [minting, setMinting] = useState(false);
	const minted = useRef<Minted | null>(null);
	const inFlight = useRef<Promise<Minted | null>>(null);
	const [handedOffAt, setHandedOffAt] = useState<number | null>(null);
	const attempt = useRef(0);

	// Convex reporting the channel linked finishes a link under way. Adjusted while
	// rendering, so the confirmation draws in the same pass as the new flag.
	const linked = telegram?.linked ?? false;
	const [seenLinked, setSeenLinked] = useState(linked);
	if (linked !== seenLinked) {
		setSeenLinked(linked);
		dispatch({ linked, type: "channel_changed" });
	}

	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that dismisses the linked confirmation after a few seconds.
	useEffect(() => {
		if (step !== "linked") {
			return;
		}
		minted.current = null;
		const timer = setTimeout(
			() => dispatch({ type: "dismiss" }),
			CONFIRMATION_MS
		);
		return () => clearTimeout(timer);
	}, [step]);

	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that expires the Telegram link when its lifetime runs out.
	useEffect(() => {
		if (step !== "waiting" || handedOffAt === null) {
			return;
		}
		const timer = setTimeout(
			() => dispatch({ type: "link_expired" }),
			Math.max(0, linkMsLeft(handedOffAt, Date.now()))
		);
		return () => clearTimeout(timer);
	}, [step, handedOffAt]);

	const reportAbandoned = useEffectEvent(() => {
		if (isLinking(step)) {
			posthog.capture("channel_link_abandoned", { channel: "telegram", step });
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog a link was left unfinished when the sheet unmounts.
	useEffect(() => () => reportAbandoned(), []);

	const mintFresh = async (): Promise<Minted | null> => {
		setMinting(true);
		try {
			const regionCode = deviceRegion();
			const url = await createLink({
				consentLanguageVersion: TELEGRAM_OUTREACH_CONSENT_VERSION,
				source,
				...(regionCode && { regionCode }),
			});
			minted.current = { at: Date.now(), url };
			return minted.current;
		} catch (error) {
			toast(mintFailure(error), { variant: "danger" });
			return null;
		} finally {
			setMinting(false);
		}
	};

	const mint = (): Promise<Minted | null> => {
		const cached = minted.current;
		if (cached && canReuseLink(cached.at, Date.now())) {
			return Promise.resolve(cached);
		}
		return shareInFlight(inFlight, mintFresh);
	};

	const start = () => {
		posthog.capture("channel_link_started", {
			channel: "telegram",
			relink: telegram?.status === "disconnected",
			source,
		});
		dispatch({ type: "start" });
	};

	const handOff = (link: Minted) => {
		setHandedOffAt(link.at);
		dispatch({ type: "link_handed_off" });
	};

	const openTelegram = async () => {
		const mine = attempt.current;
		const link = await mint();
		if (!link || attempt.current !== mine) {
			return;
		}
		try {
			await Linking.openURL(link.url);
			handOff(link);
		} catch {
			toast("Couldn't open Telegram", {
				description: "Copy the link and open it where Telegram is installed.",
				variant: "warning",
			});
		}
	};

	const copyLink = async () => {
		const mine = attempt.current;
		const link = await mint();
		if (!link || attempt.current !== mine) {
			return;
		}
		await setStringAsync(link.url);
		posthog.capture("channel_link_copied", { channel: "telegram" });
		handOff(link);
		toast("Link copied", {
			description: "Open it in Telegram on your other device. It works once.",
		});
	};

	const cancel = () => {
		attempt.current += 1;
		if (isLinking(step)) {
			posthog.capture("channel_link_abandoned", { channel: "telegram", step });
		}
		dispatch({ type: "cancel" });
	};

	return {
		cancel,
		copyLink,
		dismiss: () => dispatch({ type: "dismiss" }),
		minting,
		openTelegram,
		start,
		step,
	};
}
