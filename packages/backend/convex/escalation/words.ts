import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { resourcesFor, type TalkPeak } from "../ai/safeguard";
import { countryOf } from "../preferences/country";
import { raiseEscalation } from "./events";

/** Words someone wrote outside a session read as a crisis: the care sheet opened. */
export async function raiseWordsCrisis(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	source: "piece" | "kit",
	peak: TalkPeak | undefined
): Promise<void> {
	await raiseEscalation(ctx, {
		actionTaken: "crisis_line_presented",
		emotionalProfileId: profileId,
		resourcesPresented: resourcesFor("crisis", await countryOf(ctx, profileId)),
		source,
		triggerConfidence: peak?.triggerConfidence ?? 0,
		triggerEvidence: peak?.triggerEvidence ?? `${source} check: crisis`,
		triggerType: peak?.triggerType ?? "implicit_risk_language",
	});
}
