// @vitest-environment edge-runtime
import pushNotificationsTest from "@convex-dev/expo-push-notifications/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { PUSH_DEVICE_MAX_AGE_MS } from "./pushDevices";
import {
	deletePushDevice,
	pushNotifications,
	sendPushToProfile,
} from "./pushNotifications";

vi.mock("./aggregates", () => aggregatesMock());

const notification = { body: "It's been a little while.", title: "Xolace" };

async function user(): Promise<SeededUser> {
	const seeded = await asNewUser();
	pushNotificationsTest.register(seeded.root);
	return seeded;
}

const addDevice = (u: SeededUser, lastRegisteredAt: number, n = 1) =>
	u.root.run(async (ctx) => {
		const token = `ExponentPushToken[device-${n}]`;
		const deviceId = await ctx.db.insert("push_devices", {
			emotionalProfileId: u.profileId,
			expoPushToken: token,
			lastRegisteredAt,
		});
		await pushNotifications.recordToken(ctx, {
			pushToken: token,
			userId: deviceId,
		});
		return deviceId;
	});

const send = (u: SeededUser) =>
	u.root.run((ctx) =>
		sendPushToProfile(ctx, {
			emotionalProfileId: u.profileId,
			notification,
		})
	);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

describe("sendPushToProfile", () => {
	it("reaches nobody when the profile has no token at all", async () => {
		const u = await user();
		expect(await send(u)).toBe(0);
	});

	it("reaches the pre-registry profile-keyed recipient", async () => {
		const u = await user();
		await u.root.run((ctx) =>
			pushNotifications.recordToken(ctx, {
				pushToken: "ExponentPushToken[legacy]",
				userId: u.profileId,
			})
		);
		expect(await send(u)).toBe(1);
	});

	it("gives the kit item's body only to a build that says it can draw one, as it last registered (#1252)", async () => {
		const u = await user();
		const kitItemBody = `${notification.body} There's one thing.`;
		const register = (n: number, canShowKitItem?: true) =>
			u.t.mutation(api.notifications.registerToken, {
				autoEnable: false,
				pushToken: `ExponentPushToken[device-${n}]`,
				...(canShowKitItem && { canShowKitItem }),
			});
		const lastSent = () =>
			u.root.run(async (ctx) => {
				const bodies: Record<string, unknown> = {};
				for (const d of await ctx.db.query("push_devices").collect()) {
					const [last] = await pushNotifications.getNotificationsForUser(ctx, {
						userId: d._id,
					});
					bodies[d.expoPushToken] = last?.body;
				}
				return Object.values(bodies);
			});
		const push = () =>
			u.root.run((ctx) =>
				sendPushToProfile(ctx, {
					emotionalProfileId: u.profileId,
					kitItemBody,
					notification,
				})
			);

		await register(1);
		await register(2, true);
		await push();
		expect(await lastSent()).toEqual([notification.body, kitItemBody]);

		// Back on an older build.
		await register(2);
		await push();
		expect(await lastSent()).toEqual([notification.body, notification.body]);
	});

	it("reaches nobody once every device has been reaped", async () => {
		const u = await user();
		const deviceId: Id<"push_devices"> = await addDevice(
			u,
			Date.now() - PUSH_DEVICE_MAX_AGE_MS - 1
		);
		expect(await send(u)).toBe(0);
		expect(
			await u.root.run((ctx) => ctx.db.get("push_devices", deviceId))
		).toBeNull();
	});
});

describe("deletePushDevice", () => {
	const status = (u: SeededUser, deviceId: Id<"push_devices">) =>
		u.root.run((ctx) =>
			pushNotifications.getStatusForUser(ctx, { userId: deviceId })
		);
	const device = (u: SeededUser, deviceId: Id<"push_devices">) =>
		u.root.run((ctx) => ctx.db.get("push_devices", deviceId));
	const drain = async (u: SeededUser) => {
		const { drainPushDevices } = await import(
			"../jobs/accountDeletionFinalize"
		);
		return await u.root.run((ctx) => drainPushDevices(ctx, u.profileId));
	};

	it("keeps a pushed device's token, paused, until its pushes can be cleared", async () => {
		const u = await user();
		const deviceId = await addDevice(u, Date.now());
		expect(await send(u)).toBe(1);

		expect(await drain(u)).toBe(false);

		expect(await status(u, deviceId)).toEqual({ hasToken: true, paused: true });
		expect(await device(u, deviceId)).not.toBeNull();
		expect(await send(u)).toBe(0);
		expect(await drain(u)).toBe(false);
	});

	it("removes a retiring device once nothing it was sent remains", async () => {
		const u = await user();
		const deviceId = await addDevice(u, Date.now());
		expect(await send(u)).toBe(1);
		await u.root.run((ctx) => deletePushDevice(ctx, deviceId));

		await u.root.mutation(internal.notifications.retirePushDevice, {
			deviceId,
		});
		expect(await device(u, deviceId)).not.toBeNull();

		await u.root.run((ctx) =>
			pushNotifications.deleteNotificationsForUser(ctx, { userId: deviceId })
		);
		await u.root.mutation(internal.notifications.retirePushDevice, {
			deviceId,
		});
		expect(await device(u, deviceId)).toBeNull();
		expect(await status(u, deviceId)).toEqual({
			hasToken: false,
			paused: false,
		});
	});

	it("brings a retiring device back when it registers again", async () => {
		const u = await user();
		const deviceId = await addDevice(u, Date.now());
		expect(await send(u)).toBe(1);
		await u.root.run((ctx) => deletePushDevice(ctx, deviceId));

		await u.t.mutation(api.notifications.registerToken, {
			autoEnable: false,
			pushToken: "ExponentPushToken[device-1]",
		});

		expect(await status(u, deviceId)).toEqual({
			hasToken: true,
			paused: false,
		});
		expect((await device(u, deviceId))?.retiringSince).toBeUndefined();
		expect(await send(u)).toBe(1);
	});

	it("drains every device without looping on the ones still retiring", async () => {
		const u = await user();
		const first = await addDevice(u, Date.now(), 1);
		const second = await addDevice(u, Date.now() + 1, 2);
		expect(await send(u)).toBe(2);

		expect(await drain(u)).toBe(true);
		expect(await drain(u)).toBe(false);
		expect(await drain(u)).toBe(false);
		expect(await status(u, first)).toEqual({ hasToken: true, paused: true });
		expect(await status(u, second)).toEqual({ hasToken: true, paused: true });
	});

	it("clears what a device was sent after a day of retiring, settled or not", async () => {
		const u = await user();
		const deviceId = await addDevice(u, Date.now());
		expect(await send(u)).toBe(1);
		await u.root.run((ctx) => deletePushDevice(ctx, deviceId));

		vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
		await u.root.mutation(internal.notifications.retirePushDevice, {
			deviceId,
		});

		expect(await device(u, deviceId)).toBeNull();
		const left = await u.root.run(async (ctx) => {
			await pushNotifications.recordToken(ctx, {
				pushToken: "ExponentPushToken[device-1]",
				userId: "probe",
			});
			return await pushNotifications.getNotificationsForUser(ctx, {
				userId: "probe",
			});
		});
		expect(left).toEqual([]);
	});
});
