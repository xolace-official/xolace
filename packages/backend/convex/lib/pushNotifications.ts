import { PushNotifications } from "@convex-dev/expo-push-notifications";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
	classifyPushDevice,
	decidePushHistoryPrune,
	PUSH_HISTORY_PRUNE_GRACE_MS,
	type PushDeviceVerdict,
	type PushHistoryRow,
} from "./pushDevices";

export const pushNotifications = new PushNotifications<string>(
	components.pushNotifications
);

export type Notification = Parameters<
	typeof pushNotifications.sendPushNotification
>[1]["notification"];

export const MAX_DEVICES_PER_PROFILE = 50;

const PUSH_HISTORY_READ_LIMIT = 10;

async function pushDeviceHistory(
	ctx: MutationCtx,
	deviceId: Id<"push_devices">
): Promise<(PushHistoryRow & { errorMessage?: string })[]> {
	const rows = await pushNotifications.getNotificationsForUser(ctx, {
		limit: PUSH_HISTORY_READ_LIMIT,
		userId: deviceId,
	});
	return rows.map(({ _creationTime, errorMessage, state }) => ({
		_creationTime,
		errorMessage,
		state,
	}));
}

/**
 * Notifications go first because the component resolves them through the token
 * row, so removing the token would strand the stored titles and bodies. Until
 * they can be cleared the device retires: its token is paused, `retiringSince`
 * hides it from `profilePushDevices`, and `finishRetiringPushDevice` retries
 * every `PUSH_HISTORY_PRUNE_GRACE_MS`, clearing regardless after
 * `RETIRE_LIMIT_MS`. Registering again brings it back (`registerToken`).
 *
 * The clear runs through the same `decidePushHistoryPrune` veto as registration.
 *
 * the component clears 1000 notifications per call and reschedules for the
 * rest, but that continuation resolves through the token row removed here, so a
 * device holding more leaves the remainder orphaned.
 */
export async function deletePushDevice(
	ctx: MutationCtx,
	deviceId: Id<"push_devices">
): Promise<void> {
	const device = await ctx.db.get("push_devices", deviceId);
	if (device?.retiringSince !== undefined) {
		return;
	}
	if (await removeIfCleared(ctx, deviceId)) {
		return;
	}
	await pushNotifications.pauseNotificationsForUser(ctx, { userId: deviceId });
	await ctx.db.patch("push_devices", deviceId, {
		previewCredentialHash: undefined,
		retiringSince: Date.now(),
	});
	await scheduleRetire(ctx, deviceId);
}

const RETIRE_LIMIT_MS = 24 * 60 * 60 * 1000;

export async function finishRetiringPushDevice(
	ctx: MutationCtx,
	deviceId: Id<"push_devices">
): Promise<void> {
	const device = await ctx.db.get("push_devices", deviceId);
	if (device?.retiringSince === undefined) {
		return;
	}
	if (Date.now() - device.retiringSince >= RETIRE_LIMIT_MS) {
		await pushNotifications.deleteNotificationsForUser(ctx, {
			userId: deviceId,
		});
		await removeDevice(ctx, deviceId);
		return;
	}
	if (!(await removeIfCleared(ctx, deviceId))) {
		await scheduleRetire(ctx, deviceId);
	}
}

const scheduleRetire = (ctx: MutationCtx, deviceId: Id<"push_devices">) =>
	ctx.scheduler.runAfter(
		PUSH_HISTORY_PRUNE_GRACE_MS,
		internal.notifications.retirePushDevice,
		{ deviceId }
	);

async function removeIfCleared(
	ctx: MutationCtx,
	deviceId: Id<"push_devices">
): Promise<boolean> {
	if (!(await prunePushDeviceHistory(ctx, deviceId))) {
		return false;
	}
	await removeDevice(ctx, deviceId);
	return true;
}

async function removeDevice(ctx: MutationCtx, deviceId: Id<"push_devices">) {
	await pushNotifications.removeToken(ctx, { userId: deviceId });
	// `db.delete` throws on an id that is already gone.
	if (await ctx.db.get("push_devices", deviceId)) {
		await ctx.db.delete("push_devices", deviceId);
	}
}

/**
 * Clear a device's stored notification bodies, which the component otherwise
 * keeps forever. True when none are left.
 */
export async function prunePushDeviceHistory(
	ctx: MutationCtx,
	deviceId: Id<"push_devices">
): Promise<boolean> {
	const device = await ctx.db.get("push_devices", deviceId);
	if (!device) {
		return true;
	}

	const rows = await pushDeviceHistory(ctx, deviceId);
	if (rows.length === 0) {
		return true;
	}
	const { prune, watch } = decidePushHistoryPrune({
		now: Date.now(),
		rows,
		watch: device.historyWatch,
	});

	if (prune) {
		await pushNotifications.deleteNotificationsForUser(ctx, {
			userId: deviceId,
		});
	}
	await ctx.db.patch("push_devices", deviceId, {
		historyWatch: prune ? undefined : watch,
	});
	return prune;
}

export async function profilePushDevices(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
) {
	return await ctx.db
		.query("push_devices")
		.withIndex("by_profile_live", (q) =>
			q
				.eq("emotionalProfileId", emotionalProfileId)
				.eq("retiringSince", undefined)
		)
		.order("desc")
		.take(MAX_DEVICES_PER_PROFILE);
}

const MAX_REAPS_PER_SEND = 1;

async function reapDeadDevices(
	ctx: MutationCtx,
	devices: Doc<"push_devices">[]
): Promise<Doc<"push_devices">[]> {
	const now = Date.now();
	const live: Doc<"push_devices">[] = [];
	const gone: {
		device: Doc<"push_devices">;
		verdict: Exclude<PushDeviceVerdict, "keep">;
	}[] = [];

	for (const device of devices) {
		const history = await pushDeviceHistory(ctx, device._id);
		const verdict = classifyPushDevice({
			lastRegisteredAt: device.lastRegisteredAt,
			latest: history[0],
			now,
		});

		if (verdict === "keep") {
			live.push(device);
		} else {
			gone.push({ device, verdict });
		}
	}

	for (const { device, verdict } of gone.slice(0, MAX_REAPS_PER_SEND)) {
		console.log(`[push] reaping device ${device._id} (${verdict})`);
		await deletePushDevice(ctx, device._id);
	}

	return live;
}

/** Has Chat v1 in it: only those say their version as they register (ADR 0019). */
export const hasChatV1 = ({ appVersion }: Doc<"push_devices">) =>
	appVersion !== undefined;

/** This person's phones with Chat v1 in them. */
export const chatV1DevicesOf = async (
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<Doc<"push_devices">[]> =>
	(await profilePushDevices(ctx, emotionalProfileId)).filter(hasChatV1);

/** What their phones' push code opens chat with (`chat/previewCredential.ts`) opens it no more. */
export async function forgetPreviewCredentials(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	for (const { _id } of await chatV1DevicesOf(ctx, emotionalProfileId)) {
		await ctx.db.patch("push_devices", _id, {
			previewCredentialHash: undefined,
		});
	}
}

/** Gives those it went to. A device that is gone isn't one, nor one that is paused. */
export async function sendPushToDevices(
	ctx: MutationCtx,
	devices: Doc<"push_devices">[],
	notificationFor: (device: Doc<"push_devices">) => Notification
): Promise<Doc<"push_devices">[]> {
	const live = await reapDeadDevices(ctx, devices);
	if (live.length === 0) {
		return [];
	}
	const ids = await pushNotifications.sendPushNotificationBatch(ctx, {
		allowUnregisteredTokens: true,
		notifications: live.map((device) => ({
			notification: notificationFor(device),
			userId: device._id,
		})),
	});
	return live.filter((_, index) => ids[index] !== null);
}

/**
 * Expo's own send runs later in the component, so a transient Expo failure
 * never shows up here.
 */
export async function sendPushToProfile(
	ctx: MutationCtx,
	args: {
		emotionalProfileId: Id<"emotional_profiles">;
		/** Leaves out phones with Chat v1 in them, which have pushes of their own. */
		exceptChatV1?: boolean;
		/** The body for a device whose build can draw a kit item (#1252). */
		kitItemBody?: string;
		notification: Notification;
	}
): Promise<number> {
	const devices = await profilePushDevices(ctx, args.emotionalProfileId);

	// DEPRECATED(remove-after: app >= 1.9.0): profile-keyed fallback. A user who
	// has not relaunched since this deploy still has their token under the
	// profile-keyed recipient, and the nudge meant to bring them back is exactly
	// the one that must still reach them. Any registration retires that
	// recipient, so remove this once the supported version floor has passed.
	if (devices.length === 0) {
		const id = await pushNotifications.sendPushNotification(ctx, {
			allowUnregisteredTokens: true,
			notification: args.notification,
			userId: args.emotionalProfileId,
		});
		return id === null ? 0 : 1;
	}

	const sent = await sendPushToDevices(
		ctx,
		args.exceptChatV1 ? devices.filter((one) => !hasChatV1(one)) : devices,
		(device) =>
			args.kitItemBody && device.canShowKitItem
				? { ...args.notification, body: args.kitItemBody }
				: args.notification
	);
	return sent.length;
}
