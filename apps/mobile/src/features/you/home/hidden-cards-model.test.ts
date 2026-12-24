import { describe, expect, it } from "vitest";
import {
	type HiddenCardsUpload,
	uploadDeviceCards,
} from "@/features/you/home/hidden-cards-model";
import type { ProfileCard } from "@/features/you/home/you-model";

function harness(initial: ProfileCard[]) {
	let device = [...initial];
	const sent: ProfileCard[] = [];
	const pending: (() => void)[] = [];
	const deps: HiddenCardsUpload = {
		forget: (card) => {
			device = device.filter((c) => c !== card);
		},
		onDevice: (card) => device.includes(card),
		sending: new Set(),
		upload: (card) => {
			sent.push(card);
			return new Promise<void>((resolve) => pending.push(resolve));
		},
	};
	return {
		deps,
		device: () => device,
		land: () => {
			for (const resolve of pending.splice(0)) {
				resolve();
			}
		},
		sent,
		show: (card: ProfileCard) => {
			device = device.filter((c) => c !== card);
		},
	};
}

describe("uploadDeviceCards", () => {
	it("keeps the device copy when the upload fails, to try again", async () => {
		const h = harness(["rank"]);
		h.deps.upload = () => Promise.reject(new Error("offline"));
		await Promise.all(uploadDeviceCards(h.device(), h.deps));
		expect(h.device()).toEqual(["rank"]);
		expect(h.deps.sending.size).toBe(0);
	});
});
