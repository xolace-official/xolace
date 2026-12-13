import type { ComponentProps } from "react";
import type { DevState } from "@/dev/dev-state";
import { FixtureCheckIn } from "./fixture-check-in";
import { FIXTURE_TOLD_ANCHOR, FIXTURE_TOOL_ANCHOR } from "./fixtures";

const anchored = (
	id: string,
	title: string,
	props: ComponentProps<typeof FixtureCheckIn>
): DevState => ({
	id,
	options: { headerShown: false },
	Screen: () => <FixtureCheckIn {...props} />,
	title,
});

/**
 * Check-ins that ask about something memory anchored them on (#1104, #1106),
 * with the answers the server sends for it, for visual review.
 */
export const anchorStates: readonly DevState[] = [
	anchored("tool-check-in", "Check-in about a tool they said helped", {
		anchor: FIXTURE_TOOL_ANCHOR,
	}),
	anchored("tool-helped", "Tool check-in: It helped", {
		anchor: FIXTURE_TOOL_ANCHOR,
		picked: "lighter",
	}),
	anchored("told-check-in", "Check-in about someone they told Xolace about", {
		anchor: FIXTURE_TOLD_ANCHOR,
	}),
	anchored("told-harder", "Told-item check-in: Harder", {
		anchor: FIXTURE_TOLD_ANCHOR,
		picked: "heavier",
	}),
];
