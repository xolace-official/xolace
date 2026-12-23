import { yourKit } from "@/lib/kit-offer/kit-offer";
import { HEAVIER_PLACES, NEXT_STEP, type Place, STILL_PLACES } from "./copy";
import type { NextStep } from "./use-next-step";

type OfferedTool = NonNullable<NonNullable<NextStep>["tool"]>;

/** A line from their memory, as a sentence on the screen. */
export const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The tool's title: its name said to them, else a generic one (#1108). */
export const toolTitle = (tool: OfferedTool) =>
	tool.name ? sentence(tool.name) : NEXT_STEP.tool.unnamed;

/**
 * What the next step shows for a not-good answer (#1108): its message, and
 * the places under it. A careful check-in answered heavier puts crisis
 * resources first, above everything, and leaves them out of the places.
 */
export function ownStepOf(
	answer: "still_here" | "heavier",
	careful: boolean,
	{ kitItem, tool }: NonNullable<NextStep>
): { crisisFirst: boolean; message: string; places: readonly Place[] } {
	const heavier = answer === "heavier";
	const crisisFirst = heavier && careful;
	const places = heavier ? HEAVIER_PLACES : STILL_PLACES;
	const messages = tool ? NEXT_STEP.messages.tool : NEXT_STEP.messages.talk;
	const own = heavier ? messages.heavier : messages.still;
	return {
		crisisFirst,
		message: kitItem ? NEXT_STEP.kitItem.message(yourKit(kitItem)) : own,
		places: crisisFirst
			? places.filter((p) => p !== "crisis_resources")
			: places,
	};
}
