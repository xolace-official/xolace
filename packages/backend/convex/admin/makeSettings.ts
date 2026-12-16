/**
 * Staff's settings for Make (#1003): the switch that pauses it for everyone,
 * and the monthly ceiling in minutes. Each keeps its latest value and which
 * admin set it when; generate reads both on every tap (`pieces/pause.ts`).
 */

import { ConvexError, v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { PIECE_CEILING_MINUTES_MAX } from "../lib/shared";
import {
	CEILING_MINUTES_DEFAULT,
	monthSeconds,
	PLAN_MINUTES,
	pauseFrom,
	SECONDS_PER_MINUTE,
	settingRow,
} from "../pieces/pause";

const audit = {
	updatedAt: v.optional(v.number()),
	/** The admin's Clerk user id, from their token. */
	updatedBy: v.optional(v.string()),
};

/**
 * The switch and the ceiling, each with who set it last and when (absent
 * while the coded default holds), the ElevenLabs plan's monthly minutes to
 * warn beside the ceiling, this UTC month's minutes so far (charged and
 * held) and why Make is paused, if it is.
 */
export const get = adminQuery({
	args: {
		// The admin client's clock, by the hour: the month's minutes turn over
		// with the UTC month. An admin build from before it omits it.
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const makeRow = await settingRow(ctx, "make");
		const ceilingRow = await settingRow(ctx, "ceiling");
		const ceiling =
			ceilingRow?.key === "ceiling"
				? {
						minutes: ceilingRow.minutes,
						updatedAt: ceilingRow.updatedAt,
						updatedBy: ceilingRow.updatedBy,
					}
				: { minutes: CEILING_MINUTES_DEFAULT };
		const make =
			makeRow?.key === "make"
				? {
						on: makeRow.on,
						updatedAt: makeRow.updatedAt,
						updatedBy: makeRow.updatedBy,
					}
				: { on: true };
		const seconds = await monthSeconds(ctx, clientNow(args.now));
		return {
			ceiling,
			make,
			monthMinutes: seconds / SECONDS_PER_MINUTE,
			paused: pauseFrom({
				ceilingMinutes: ceiling.minutes,
				monthSeconds: seconds,
				on: make.on,
			}),
			planMinutes: PLAN_MINUTES,
		};
	},
	returns: v.object({
		ceiling: v.object({ minutes: v.number(), ...audit }),
		make: v.object({ on: v.boolean(), ...audit }),
		monthMinutes: v.number(),
		paused: v.union(v.literal("switch"), v.literal("ceiling"), v.null()),
		planMinutes: v.number(),
	}),
});

type Setting =
	| { key: "make"; on: boolean }
	| { key: "ceiling"; minutes: number };

/** Writes a setting's latest value with who set it and when. */
async function put(ctx: MutationCtx, by: string, setting: Setting) {
	const fields = { ...setting, updatedAt: Date.now(), updatedBy: by };
	const row = await settingRow(ctx, setting.key);
	if (row) {
		await ctx.db.replace("piece_settings", row._id, fields);
	} else {
		await ctx.db.insert("piece_settings", fields);
	}
}

/** Turns Make on or off for everyone. Pieces already held still finish. */
export const setOn = adminMutation({
	args: { on: v.boolean() },
	handler: async (ctx, { on }) => {
		await put(ctx, ctx.identity.subject, { key: "make", on });
		return null;
	},
	returns: v.null(),
});

/**
 * Raises or lowers the monthly ceiling, in whole minutes from 1 to
 * {@link PIECE_CEILING_MINUTES_MAX}: never removed. Below what this month
 * has used, Make pauses until the month turns.
 */
export const setCeiling = adminMutation({
	args: { minutes: v.number() },
	handler: async (ctx, { minutes }) => {
		if (
			!Number.isInteger(minutes) ||
			minutes < 1 ||
			minutes > PIECE_CEILING_MINUTES_MAX
		) {
			throw new ConvexError({
				code: "invalid_args",
				message: `Set the ceiling to a whole number of minutes from 1 to ${PIECE_CEILING_MINUTES_MAX.toLocaleString("en-US")}`,
			});
		}
		await put(ctx, ctx.identity.subject, { key: "ceiling", minutes });
		return null;
	},
	returns: v.null(),
});
