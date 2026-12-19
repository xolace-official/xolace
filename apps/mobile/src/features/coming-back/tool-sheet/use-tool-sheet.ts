import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { trackToolStarted } from "@/lib/check-in-analytics";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { playAffirmativePress, playErrorNotice } from "@/lib/haptics";
import { LANDING } from "@/lib/landing";
import type { CheckInAnswer } from "../coming-back-model";
import { TOOL_SHEET } from "../copy";
import type { ToolSheet } from "./tool-sheet-data";

/**
 * The tool's sheet over the check-in (#1108). It asks the same next step
 * the check-in did, so it opens on what that already loaded.
 */
export function useToolSheetData(): ToolSheet {
	const params = useLocalSearchParams<{ answer?: string; cardId?: string }>();
	const cardId = params.cardId as Id<"follow_up_cards"> | undefined;
	const answer = params.answer as CheckInAnswer["answer"] | undefined;
	const now = useQueryNow(HOUR_MS);
	const next = useQuery(
		api.followUps.nextStep.get,
		cardId && answer ? { answer, cardId, now } : "skip"
	);
	const startTool = useMutation(api.followUps.nextStep.startTool);
	const posthog = usePostHog();
	const [starting, setStarting] = useState(false);
	const tool = next?.tool ?? null;
	// Not now, or a swipe down, while I'll do it saves: the write still lands,
	// but nothing it brings back moves or speaks over the screen now showing.
	const open = useRef<boolean>(true);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the save's async answer whether the sheet is still open.
	useEffect(() => {
		open.current = true;
		return () => {
			open.current = false;
		};
	}, []);

	const start = async () => {
		if (!(cardId && tool) || starting) {
			return;
		}
		setStarting(true);
		const result = await startTool({ cardId, toolId: tool.id }).catch(
			() => null
		);
		setStarting(false);
		if (result === "started") {
			trackToolStarted(posthog, tool.askedAbout);
		}
		if (!open.current) {
			return;
		}
		if (result !== "started") {
			playErrorNotice();
			toast(TOOL_SHEET.failed);
			return;
		}
		playAffirmativePress();
		toast(TOOL_SHEET.started);
		// Off to do it: the check-in under the sheet is done too.
		router.dismissTo(LANDING);
	};

	return {
		actions: {
			notNow: () => {
				open.current = false;
				router.back();
			},
			start: () => {
				start().catch(() => undefined);
			},
		},
		state: {
			loading: Boolean(cardId && answer) && next === undefined,
			starting,
			tool,
		},
	};
}
