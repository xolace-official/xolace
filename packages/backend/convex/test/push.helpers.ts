import pushNotificationsTest from "@convex-dev/expo-push-notifications/test";
import type { FunctionReference } from "convex/server";
import { api, internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { pushNotifications } from "../lib/pushNotifications";
import type { SeededUser } from "./harness.helpers";

type Root = SeededUser["root"];

/** What to fake of the clock: with a real `setTimeout` the component would call Expo. */
export const PUSH_CLOCK = ["Date", "setTimeout"] as const;

export const registerPushes = (root: Root) =>
	pushNotificationsTest.register(root);

/** `@convex-dev/workpool`, whose jobs wait for `runPushes` with the others. */
export const workpoolMock = async (
	original: () => Promise<typeof import("@convex-dev/workpool")>
) => {
	const real = await original();
	return {
		...real,
		Workpool: class extends real.Workpool {
			override async enqueueMutationBatch(
				ctx: MutationCtx,
				job: FunctionReference<"mutation", "internal">,
				all: object[]
			) {
				for (const args of all) {
					await ctx.scheduler.runAfter(0, job, args);
				}
				return [];
			}
		},
	};
};

const token = (phone: string) => `ExponentPushToken[${phone}]`;

/** Their phone signs in: with a `version` one with Chat v1 in it, without one an old build. */
export const phoneOf = (
	{ t }: SeededUser,
	phone: string,
	version?: string,
	build?: { canShowMessages?: true; platform: "android" | "ios" }
) =>
	t.mutation(api.notifications.registerToken, {
		pushToken: token(phone),
		...(version && {
			appVersion: version,
			platform: "ios" as const,
			...build,
		}),
	});

/** By the name `convex-test` gives each. */
const JOBS: Record<string, FunctionReference<"mutation", "internal">> = {
	"chat/announcementPush:fanOut": internal.chat.announcementPush.fanOut,
	"chat/announcementPush:toPerson": internal.chat.announcementPush.toPerson,
	"chat/push:badge": internal.chat.push.badge,
	"chat/push:message": internal.chat.push.message,
	"chatNotifications:send": internal.chatNotifications.send,
	"xolacers/push:answer": internal.xolacers.push.answer,
	"xolacers/push:pickedBackUp": internal.xolacers.push.pickedBackUp,
};

/** Runs every push job that waits, and those they start. How many there were. */
export async function runPushes(root: Root): Promise<number> {
	const waiting = await root.run(async (ctx) => {
		const jobs = (
			await ctx.db.system.query("_scheduled_functions").collect()
		).filter(({ name, state }) => state.kind === "pending" && name in JOBS);
		for (const { _id } of jobs) {
			await ctx.scheduler.cancel(_id);
		}
		return jobs;
	});
	for (const { args, name } of waiting) {
		const job = JOBS[name];
		if (job) {
			await root.mutation(job, args[0] as never);
		}
	}
	return waiting.length && waiting.length + (await runPushes(root));
}

/** What was sent to this phone since it was last asked, the oldest first. */
export const takePushes = (root: Root, phone: string) =>
	root.run(async (ctx) => {
		const device = await ctx.db
			.query("push_devices")
			.withIndex("by_token", (q) => q.eq("expoPushToken", token(phone)))
			.unique();
		if (!device) {
			return [];
		}
		const sent = await pushNotifications.getNotificationsForUser(ctx, {
			userId: device._id,
		});
		await pushNotifications.deleteNotificationsForUser(ctx, {
			userId: device._id,
		});
		return sent
			.reverse()
			.map(
				({
					_creationTime,
					errorMessage,
					expoTicketId,
					id,
					numPreviousFailures,
					state,
					...notification
				}) => notification
			);
	});
