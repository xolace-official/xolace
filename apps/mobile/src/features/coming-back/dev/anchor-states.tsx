import type { ComponentProps } from "react";
import type { DevState } from "@/dev/dev-state";
import { FixtureCheckIn } from "./fixture-check-in";
import {
	FIXTURE_NEXT_STEP,
	FIXTURE_NEXT_STEP_AGAIN,
	FIXTURE_NEXT_STEP_KIT,
	FIXTURE_NEXT_STEP_TALK,
	FIXTURE_NEXT_STEP_UNNAMED,
	FIXTURE_WHAT_HELPED,
	FIXTURE_WHAT_HELPED_KEPT,
	FIXTURE_WHAT_HELPED_PICKED,
	FIXTURE_WHAT_HELPED_WORDS,
} from "./fixture-next-step";
import { FixtureToolSheet } from "./fixture-tool-sheet";
import {
	FIXTURE_EVENT_AFTER_ANCHOR,
	FIXTURE_EVENT_BEFORE_ANCHOR,
	FIXTURE_EVENT_MOVED_ANCHOR,
	FIXTURE_TOLD_ANCHOR,
	FIXTURE_TOOL_ANCHOR,
} from "./fixtures";

const anchored = (
	title: string,
	props: ComponentProps<typeof FixtureCheckIn>
): Omit<DevState, "id"> => ({
	options: { headerShown: false },
	Screen: () => <FixtureCheckIn {...props} />,
	title,
});

/**
 * Check-ins that ask about something memory anchored them on (#1104, #1106, #1107, #1111),
 * with the answers the server sends for it, for visual review. Their ids stay
 * literal in `states.tsx`, where the dev registry reads them.
 */
export const ANCHORED = {
	eventAfter: anchored("Follow-up about a told event, after it", {
		anchor: FIXTURE_EVENT_AFTER_ANCHOR,
	}),
	eventAfterWentWell: anchored("Event follow-up, after it: It went well", {
		anchor: FIXTURE_EVENT_AFTER_ANCHOR,
		picked: "lighter",
	}),
	eventBefore: anchored("Follow-up about a told event, before it", {
		anchor: FIXTURE_EVENT_BEFORE_ANCHOR,
	}),
	eventBeforeDreading: anchored("Event follow-up, before it: Dreading it", {
		anchor: FIXTURE_EVENT_BEFORE_ANCHOR,
		picked: "heavier",
	}),
	eventMoved: anchored("Event follow-up once It got moved", {
		anchor: FIXTURE_EVENT_MOVED_ANCHOR,
	}),
	eventMoving: anchored("Event follow-up: It got moved's day picker", {
		anchor: FIXTURE_EVENT_BEFORE_ANCHOR,
		moving: true,
	}),
	helped: anchored("What helped? after It went well: their tools", {
		anchor: FIXTURE_EVENT_AFTER_ANCHOR,
		picked: "lighter",
		whatHelped: FIXTURE_WHAT_HELPED,
	}),
	helpedKept: anchored("What helped?: their words kept, with Undo", {
		anchor: FIXTURE_EVENT_AFTER_ANCHOR,
		picked: "lighter",
		whatHelped: FIXTURE_WHAT_HELPED_KEPT,
	}),
	helpedPicked: anchored("What helped?: a tool picked, with Undo", {
		anchor: FIXTURE_EVENT_AFTER_ANCHOR,
		picked: "lighter",
		whatHelped: FIXTURE_WHAT_HELPED_PICKED,
	}),
	helpedProcessed: anchored("What got you there?: their tools", {
		picked: "processed",
		whatHelped: FIXTURE_WHAT_HELPED,
	}),
	helpedWords: anchored("What helped? with no tools yet: their words", {
		picked: "lighter",
		whatHelped: FIXTURE_WHAT_HELPED_WORDS,
	}),
	told: anchored("Check-in about someone they told Xolace about", {
		anchor: FIXTURE_TOLD_ANCHOR,
	}),
	toldHarder: anchored("Told-item check-in: Harder", {
		anchor: FIXTURE_TOLD_ANCHOR,
		picked: "heavier",
	}),
	tool: anchored("Check-in about a tool they said helped", {
		anchor: FIXTURE_TOOL_ANCHOR,
	}),
	toolAgain: anchored("Tool check-in: Didn't get to it (the same tool again)", {
		anchor: FIXTURE_TOOL_ANCHOR,
		nextStep: FIXTURE_NEXT_STEP_AGAIN,
		picked: "still_here",
	}),
	toolCareful: anchored(
		"Careful check-in: Got heavier, crisis resources first",
		{
			escalation: true,
			nextStep: FIXTURE_NEXT_STEP,
			picked: "heavier",
		}
	),
	toolHarder: anchored("Told-item check-in: Harder, their own tool first", {
		anchor: FIXTURE_TOLD_ANCHOR,
		nextStep: FIXTURE_NEXT_STEP_UNNAMED,
		picked: "heavier",
	}),
	toolHelped: anchored("Tool check-in: It helped", {
		anchor: FIXTURE_TOOL_ANCHOR,
		picked: "lighter",
	}),
	toolNotThisTime: anchored("Tool check-in: Not this time, their next tool", {
		anchor: FIXTURE_TOOL_ANCHOR,
		nextStep: FIXTURE_NEXT_STEP,
		picked: "still_here",
	}),
	toolOnlyOne: anchored(
		"Tool check-in: Not this time, their only tool (Talk leads)",
		{
			anchor: FIXTURE_TOOL_ANCHOR,
			nextStep: FIXTURE_NEXT_STEP_TALK,
			picked: "still_here",
		}
	),
	toolSheet: {
		options: { headerShown: false },
		Screen: () => <FixtureToolSheet next={FIXTURE_NEXT_STEP} />,
		title: "Their tool's sheet, from the check-in",
	},
	toolSheetKit: {
		options: { headerShown: false },
		Screen: () => <FixtureToolSheet next={FIXTURE_NEXT_STEP_KIT} />,
		title: "A kit tool's sheet, from the check-in (#1250)",
	},
} as const;
