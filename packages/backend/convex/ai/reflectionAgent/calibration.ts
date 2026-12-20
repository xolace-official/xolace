import { v } from "convex/values";
import { internalMutation } from "../../_generated/server";
import { posthog } from "../../posthog";
import { writeCalibrationInternal } from "../../semanticProfiles";
import {
	computeCalibration,
	deriveCalibrationSignals,
} from "./calibrationSignals";

export const CALIBRATION_VERSION = "calibration-v1-deterministic";

const SIGNAL_WINDOW = 40;

export const refreshCalibration = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		const rows = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.order("desc")
			.take(SIGNAL_WINDOW);

		const calibration = computeCalibration(deriveCalibrationSignals(rows));
		if (!calibration) {
			return null;
		}

		const result = await writeCalibrationInternal(ctx, {
			calibration,
			emotionalProfileId: args.emotionalProfileId,
			writerVersion: CALIBRATION_VERSION,
		});

		if (result) {
			await posthog.capture(ctx, {
				distinctId: args.emotionalProfileId,
				event: "reflect_calibration_written",
				properties: { writerVersion: CALIBRATION_VERSION },
			});
		}
		return null;
	},
});
