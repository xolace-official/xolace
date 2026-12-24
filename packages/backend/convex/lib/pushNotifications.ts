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

type Notification = Parameters<
	typeof pushNotifications.sendPushNotification
>[1]["notification"];

export const MAX_DEVICES_PER_PROFILE = 50;

const PUSH_HISTORY_READ_LIMIT = 10;

async function pushDeviceHistory(
	ctx: MutationCtx,
	deviceId: Id<"push_devices">
): Promise<PushHistoryRow[]> {
	const rows = await pushNotifications.getNotificationsForUser(ctx, {
		limit: PUSH_HISTORY_READ_LIMIT,
		userId: deviceId,
	});
	return rows.map(({ state, _creationTime }) => ({ _creationTime, state }));
}

/**
 * Notifications go first because the component resolves them through the token
 * row, so removing the token would strand the stored titles and bodies. Until
 * they can be cleared the device retires: its token is paused, `retiringSince`
 * hides it from `profilePushDevices`, and `finishRetiringPushDevice` retries
 * every `PUSH_HISTORY_PRUNE_GRACE_MS`, clearing regardless after
 * `RETIRE_LIMIT_MS`. Registering again brings it back (`registerToken`).
 *
 * The clear runs through the same `decidePushHistoryPrune` veto as registration,
 * for the same reason: the component's delete takes in-flight rows with it, and
 * a sender that comes back to a missing document throws, rolling back the state
 * patches for up to 99 other users batched with it.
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
	await ctx.db.patch("push_devices", deviceId, { retiringSince: Date.now() });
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
			latestStates: history.map((row) => row.state),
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

/**
 * Expo's own send runs later in the component, so a transient Expo failure
 * never shows up here.
 */
export async function sendPushToProfile(
	ctx: MutationCtx,
	args: {
		emotionalProfileId: Id<"emotional_profiles">;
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

	const live = await reapDeadDevices(ctx, devices);

	if (live.length === 0) {
		return 0;
	}

	const ids = await pushNotifications.sendPushNotificationBatch(ctx, {
		allowUnregisteredTokens: true,
		notifications: live.map((device) => ({
			notification:
				args.kitItemBody && device.canShowKitItem
					? { ...args.notification, body: args.kitItemBody }
					: args.notification,
			userId: device._id,
		})),
	});
	return ids.filter((id) => id !== null).length;
}
