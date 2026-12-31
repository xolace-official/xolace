import { LAST_UPDATED } from "@xolace/backend/convex/lib/crisisResources";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef, useState } from "react";
import { Linking } from "react-native";
import { toast } from "@/components/shared/toast";
import { COPY } from "@/features/care/help/copy";
import { detectCountry } from "@/features/care/help/detect-country";
import type { HelpScreenData } from "@/features/care/help/help-data";
import {
	choiceOf,
	countryOf,
	type HelpChoice,
	helpView,
	type LineKind,
} from "@/features/care/help/help-model";
import { openOrSay } from "@/features/care/help/open-line";
import { announceAboveLock } from "@/lib/announce";

export interface HelpOptions {
	/** Where it was opened from, for `crisis_resources_opened` (a route's `from` param). */
	from: string | undefined;
	/**
	 * How a line that can't open is said. A route toasts. Above the app lock toasts wait for
	 * unlock and announcements are quiet, so it's said inline and aloud instead.
	 */
	says: "toast" | "inline";
}

export function useHelp({ from, says }: HelpOptions): HelpScreenData {
	const posthog = usePostHog();
	const [notice, setNotice] = useState<string | null>(null);
	const say = (message: string) => {
		if (says === "toast") {
			toast(message, { fromHelp: true });
			return;
		}
		setNotice(message);
		announceAboveLock(message);
	};
	const open = (url: string, kind: LineKind) => {
		setNotice(null);
		// Called on Linking, never detached: its openURL reads `this`, and a throw here would
		// read as "the phone can't" and no crisis line would ever open.
		return openOrSay(url, kind, {
			openURL: (link) => Linking.openURL(link),
			say,
		});
	};
	const [choice, setChoice] = useState<HelpChoice>(() =>
		choiceOf(detectCountry())
	);
	const view = helpView(choice);
	const capture = (event: string, props: Record<string, string | null>) => {
		try {
			posthog.capture(event, props);
		} catch {
			// Analytics never stands between someone and a crisis line.
		}
	};
	const country = countryOf(choice);

	const counted = useRef<boolean>(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: tracks crisis_resources_opened in PostHog once per open.
	useEffect(() => {
		if (counted.current) {
			return;
		}
		counted.current = true;
		posthog.capture("crisis_resources_opened", {
			country: country ?? "unrecognized",
			entry_point: from ?? "idle_button",
		});
	}, [posthog, country, from]);

	return {
		actions: {
			callEmergency: async () => {
				if (!view.emergency) {
					return;
				}
				const called = await open(`tel:${view.emergency}`, "call");
				if (called) {
					capture("emergency_call_tapped", { country, from: from ?? null });
				}
			},
			choose: setChoice,
			openLine: async (line) => {
				if (!line.action) {
					return;
				}
				await open(line.action.url, line.action.kind);
				capture("crisis_resource_tapped", {
					country,
					from: from ?? null,
					source: line.source,
					type: line.type,
				});
			},
			reportError: async () => {
				await open(`mailto:${COPY.supportEmail}`, "email");
			},
		},
		state: { choice, lastUpdated: LAST_UPDATED, notice, view },
	};
}
