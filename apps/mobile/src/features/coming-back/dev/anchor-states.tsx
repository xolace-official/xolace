import type { ComponentProps } from "react";
import type { DevState } from "@/dev/dev-state";
import { FixtureCheckIn } from "./fixture-check-in";
import {
	FIXTURE_EVENT_AFTER_ANCHOR,
	FIXTURE_EVENT_BEFORE_ANCHOR,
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
 * Check-ins that ask about something memory anchored them on (#1104, #1106, #1107),
 * with the answers the server sends for it, for visual review. Their ids stay
 * literal in `states.tsx`, where the dev registry reads them.
 */
export const ANCHORED = {
	eventAfter: anchored("Check-in after an event they told Xolace about", {
		anchor: FIXTURE_EVENT_AFTER_ANCHOR,
	}),
	eventAfterWentWell: anchored("After-event check-in: It went well", {
		anchor: FIXTURE_EVENT_AFTER_ANCHOR,
		picked: "lighter",
	}),
	eventBefore: anchored("Check-in before an event they told Xolace about", {
		anchor: FIXTURE_EVENT_BEFORE_ANCHOR,
	}),
	eventBeforeDreading: anchored("Before-event check-in: Dreading it", {
		anchor: FIXTURE_EVENT_BEFORE_ANCHOR,
		picked: "heavier",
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
	toolHelped: anchored("Tool check-in: It helped", {
		anchor: FIXTURE_TOOL_ANCHOR,
		picked: "lighter",
	}),
} as const;
