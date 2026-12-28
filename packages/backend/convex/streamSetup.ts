import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalQuery } from "./_generated/server";
import {
	addStreamChannelMembers,
	assignStreamChannelRole,
	createStreamBlockList,
	createStreamChannelType,
	createStreamRole,
	deleteStreamBlockList,
	ensureStreamUsers,
	getStreamChannelType,
	getStreamModerationPolicy,
	listStreamBlockLists,
	listStreamRoles,
	setStreamUserFields,
	tryGetStreamChannelType,
	updateStreamBlockList,
	updateStreamChannelType,
	upsertStreamChannel,
	upsertStreamModerationPolicy,
} from "./integrations/stream";
import { GENERIC_CAMPER_NAME } from "./lib/camperTag";
import { streamGone } from "./lib/oldChat";
import {
	type ChannelTypeConfig,
	CONTACT_LEAK_BLOCKLIST,
	DESIRED_BLOCK_LIST_POLICY,
	DESIRED_MESSAGING,
	DESIRED_XOLACE_BROADCAST,
	MESSAGING_POLICY_KEY,
	type ModerationPolicy,
	needsBroadcasterRole,
	planBlockList,
	planChannelTypeUpdate,
	planModerationPolicy,
	planXolaceBroadcastType,
	XOLACE_BROADCAST_CHANNEL_TYPE,
	XOLACE_BROADCASTER_ROLE,
	XOLACE_CHANNEL_ID,
	type XolaceBroadcastConfig,
} from "./lib/streamSetup";

export const setup = internalAction({
	args: { apply: v.optional(v.boolean()) },
	handler: async (_ctx, { apply = false }) => {
		const changes: string[] = [];

		const lists = await listStreamBlockLists();
		const existing = lists.find((l) => l.name === CONTACT_LEAK_BLOCKLIST.name);
		const listPlan = planBlockList(
			existing
				? {
						name: existing.name,
						type: existing.type ?? "",
						words: existing.words,
					}
				: undefined,
			CONTACT_LEAK_BLOCKLIST
		);
		if (listPlan) {
			changes.push(
				`blocklist ${CONTACT_LEAK_BLOCKLIST.name}: ${JSON.stringify(listPlan)}`
			);
			if (apply) {
				if (listPlan.op === "recreate") {
					await deleteStreamBlockList(CONTACT_LEAK_BLOCKLIST.name);
				}
				if (listPlan.op === "update") {
					await updateStreamBlockList(
						CONTACT_LEAK_BLOCKLIST.name,
						CONTACT_LEAK_BLOCKLIST.words
					);
				} else {
					await createStreamBlockList(CONTACT_LEAK_BLOCKLIST);
				}
			}
		}

		const current = (await getStreamChannelType(
			"messaging"
		)) as ChannelTypeConfig;
		const plan = planChannelTypeUpdate(current, DESIRED_MESSAGING);
		if (plan) {
			for (const [key, diff] of Object.entries(plan.changes)) {
				changes.push(
					`messaging.${key}: ${JSON.stringify(diff.from)} → ${JSON.stringify(diff.to)}`
				);
			}
			if (apply) {
				await updateStreamChannelType("messaging", plan.body);
			}
		}

		const policy = (await getStreamModerationPolicy(
			MESSAGING_POLICY_KEY
		)) as ModerationPolicy;
		const policyPlan = planModerationPolicy(policy, DESIRED_BLOCK_LIST_POLICY);
		if (policyPlan) {
			changes.push(
				`${MESSAGING_POLICY_KEY}.block_list_config: ${JSON.stringify(policyPlan.from)} → ${JSON.stringify(DESIRED_BLOCK_LIST_POLICY)}`
			);
			if (apply) {
				await upsertStreamModerationPolicy(policyPlan.body);
			}
		}

		const existingRoles = await listStreamRoles();
		if (needsBroadcasterRole(existingRoles)) {
			changes.push(`role ${XOLACE_BROADCASTER_ROLE}: create`);
			if (apply) {
				await createStreamRole(XOLACE_BROADCASTER_ROLE);
			}
		}

		const currentBroadcast = (await tryGetStreamChannelType(
			XOLACE_BROADCAST_CHANNEL_TYPE
		)) as XolaceBroadcastConfig | null;
		const broadcastPlan = planXolaceBroadcastType(
			currentBroadcast,
			DESIRED_XOLACE_BROADCAST
		);
		if (broadcastPlan) {
			if (broadcastPlan.op === "create") {
				changes.push(
					`${XOLACE_BROADCAST_CHANNEL_TYPE}: create ${JSON.stringify(broadcastPlan.body)}`
				);
				if (apply) {
					await createStreamChannelType(broadcastPlan.body);
				}
			} else {
				for (const [key, diff] of Object.entries(broadcastPlan.changes)) {
					changes.push(
						`${XOLACE_BROADCAST_CHANNEL_TYPE}.${key}: ${JSON.stringify(diff.from)} → ${JSON.stringify(diff.to)}`
					);
				}
				if (apply) {
					await updateStreamChannelType(
						XOLACE_BROADCAST_CHANNEL_TYPE,
						broadcastPlan.body
					);
				}
			}
		}

		for (const line of changes) {
			console.log(line);
		}
		if (changes.length === 0) {
			console.log("Stream app already matches desired state");
		} else if (!apply) {
			console.log('Dry run — pass {"apply":true} to apply');
		}
		return { applied: apply && changes.length > 0, changes };
	},
	returns: v.object({ applied: v.boolean(), changes: v.array(v.string()) }),
});

export const createXolaceChannel = internalAction({
	args: {
		senderDisplayName: v.optional(v.string()),
		senderProfileId: v.id("emotional_profiles"),
	},
	handler: async (_ctx, { senderProfileId, senderDisplayName }) => {
		const name = senderDisplayName ?? "Xolace Inc";
		// Create-if-missing then patch the name: a full upsert would wipe the
		// account's existing Stream image/custom fields.
		await ensureStreamUsers([{ id: senderProfileId, name }]);
		await setStreamUserFields(senderProfileId, { name });
		await upsertStreamChannel(
			XOLACE_BROADCAST_CHANNEL_TYPE,
			XOLACE_CHANNEL_ID,
			{
				createdById: senderProfileId,
				members: [senderProfileId],
			}
		);
		await assignStreamChannelRole(
			XOLACE_BROADCAST_CHANNEL_TYPE,
			XOLACE_CHANNEL_ID,
			[{ channelRole: XOLACE_BROADCASTER_ROLE, userId: senderProfileId }]
		);
		console.log(
			`Xolace channel "${XOLACE_CHANNEL_ID}" ready; ${senderProfileId} granted ${XOLACE_BROADCASTER_ROLE}`
		);
		return null;
	},
	returns: v.null(),
});

export const XOLACE_ADD_MAX_ATTEMPTS = 4;
const XOLACE_ADD_BACKOFF_MS = 1000;

export const addToXolaceChannel = internalAction({
	args: {
		attempt: v.optional(v.number()),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { profileId, attempt = 1 }) => {
		if (streamGone()) {
			return null;
		}
		try {
			await ensureStreamUsers([{ id: profileId, name: GENERIC_CAMPER_NAME }]);
			await addStreamChannelMembers(
				XOLACE_BROADCAST_CHANNEL_TYPE,
				XOLACE_CHANNEL_ID,
				[profileId]
			);
		} catch (error) {
			if (attempt >= XOLACE_ADD_MAX_ATTEMPTS) {
				console.error(
					`[xolace-channel] giving up on ${profileId} after ${attempt} attempts; backfill will retry`,
					error
				);
				return null;
			}
			const delayMs = XOLACE_ADD_BACKOFF_MS * 4 ** (attempt - 1);
			console.warn(
				`[xolace-channel] attempt ${attempt} failed for ${profileId}, retrying in ${delayMs}ms`,
				error
			);
			await ctx.scheduler.runAfter(
				delayMs,
				internal.streamSetup.addToXolaceChannel,
				{
					attempt: attempt + 1,
					profileId,
				}
			);
		}
		return null;
	},
	returns: v.null(),
});

export const backfillXolaceChannelMembership = internalAction({
	args: {},
	handler: async (ctx): Promise<{ added: number }> => {
		let cursor: string | null = null;
		let added = 0;
		for (;;) {
			const page: {
				profileIds: string[];
				continueCursor: string;
				isDone: boolean;
			} = await ctx.runQuery(internal.streamSetup.listProfileIdsPage, {
				cursor,
			});

			if (page.profileIds.length > 0) {
				await ensureStreamUsers(
					page.profileIds.map((id) => ({ id, name: GENERIC_CAMPER_NAME }))
				);
				await addStreamChannelMembers(
					XOLACE_BROADCAST_CHANNEL_TYPE,
					XOLACE_CHANNEL_ID,
					page.profileIds
				);
				added += page.profileIds.length;
			}

			if (page.isDone) {
				break;
			}
			cursor = page.continueCursor;
		}
		console.log(`Backfilled ${added} Xolace channel member(s)`);
		return { added };
	},
	returns: v.object({ added: v.number() }),
});

export const listProfileIdsPage = internalQuery({
	args: { cursor: v.union(v.string(), v.null()) },
	handler: async (ctx, { cursor }) => {
		const result = await ctx.db
			.query("emotional_profiles")
			.paginate({ cursor, numItems: 100 }); // Stream add_members caps at 100 ids per call
		return {
			continueCursor: result.continueCursor,
			isDone: result.isDone,
			profileIds: result.page.map((p) => p._id),
		};
	},
	returns: v.object({
		continueCursor: v.string(),
		isDone: v.boolean(),
		profileIds: v.array(v.string()),
	}),
});
