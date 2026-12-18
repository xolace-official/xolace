import { type Infer, v } from "convex/values";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { CHANNEL_DEFAULTS } from "../outreach/channels";
import { countEmailStates } from "../outreach/email/state";
import {
	channelPlanValidator,
	notReachableCountsValidator,
	type OutreachChannel,
	outreachChannelValidator,
} from "../outreach/validators";

/**
 * People counted per email state, at most. Past it the count reads as this
 * many: enough to show a deliverability problem without an unbounded read.
 */
const NOT_REACHABLE_COUNT_CAP = 1000;

/** Every outreach channel, in the order the admin lists them. */
const CHANNELS: readonly OutreachChannel[] = ["push", "telegram", "email"];

const channelConfigValidator = v.object({
	channel: outreachChannelValidator,
	enabled: v.boolean(),
	/** Email only: people it can't reach, by why (#916). */
	notReachable: v.optional(notReachableCountsValidator),
	plan: channelPlanValidator,
	updatedAt: v.optional(v.number()),
});

/**
 * Every channel's kill switch and plan (#914): its row, else the coded
 * default (email and Telegram ship off). `updatedAt` once an admin set it.
 * Email also says how many people it can't reach (#916): hard bounces and
 * spam complaints, each counted up to {@link NOT_REACHABLE_COUNT_CAP}.
 */
export const listChannelConfigs = adminQuery({
	args: {},
	handler: async (ctx) => {
		const configs: Infer<typeof channelConfigValidator>[] = [];
		for (const channel of CHANNELS) {
			const row = await ctx.db
				.query("outreach_channels")
				.withIndex("by_channel", (q) => q.eq("channel", channel))
				.unique();
			const config = row
				? {
						channel,
						enabled: row.enabled,
						plan: row.plan,
						updatedAt: row.updatedAt,
					}
				: { channel, ...CHANNEL_DEFAULTS[channel] };
			configs.push(
				channel === "email"
					? {
							...config,
							notReachable: await countEmailStates(
								ctx,
								NOT_REACHABLE_COUNT_CAP
							),
						}
					: config
			);
		}
		return configs;
	},
	returns: v.array(channelConfigValidator),
});

/**
 * Upsert a channel's outreach config (#760): the kill switch (`enabled`) and
 * whether it's open to free users or only Plus. Read inside `outreach.enqueue`
 * on every call, so it takes effect at once. Turning a channel off never
 * unlinks anyone; routing falls through to the next channel.
 */
export const setChannelConfig = adminMutation({
	args: {
		channel: outreachChannelValidator,
		enabled: v.boolean(),
		plan: channelPlanValidator,
	},
	handler: async (ctx, args) => {
		const fields = {
			enabled: args.enabled,
			plan: args.plan,
			updatedAt: Date.now(),
			updatedBy: ctx.identity.subject,
		};
		const existing = await ctx.db
			.query("outreach_channels")
			.withIndex("by_channel", (q) => q.eq("channel", args.channel))
			.unique();
		if (existing) {
			await ctx.db.patch("outreach_channels", existing._id, fields);
		} else {
			await ctx.db.insert("outreach_channels", {
				channel: args.channel,
				...fields,
			});
		}
		return null;
	},
	returns: v.null(),
});
