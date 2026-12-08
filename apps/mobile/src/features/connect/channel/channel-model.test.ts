import type { Channel } from "stream-chat";
import { describe, expect, it } from "vitest";
import { NOW } from "../dev/fixtures";
import { channelState, postView } from "./channel-model";

const HOUR = 3_600_000;
const US = { hour12: true, locale: "en-US" };

describe("postView", () => {
	it("survives a message with no reactions or text", () => {
		expect(postView({}, NOW, US)).toMatchObject({
			body: "",
			reactions: [],
			title: null,
		});
	});
});

describe("links", () => {
	it("keeps a link in the opening line tappable and in VoiceOver's actions", () => {
		const v = postView(
			{ text: "New at https://xolace.app/lantern\n\nEight short reads." },
			NOW,
			US
		);
		expect(v.title).toBeNull();
		expect(v.body).toContain("https://xolace.app/lantern");
		expect(v.links.map((l) => l.url)).toEqual(["https://xolace.app/lantern"]);
	});
});

describe("postView's kinds", () => {
	const at = new Date(NOW - 2 * HOUR).toISOString();
	const text = "Quiet hours\n\nNudges wait until morning.";
	const reaction_groups = { hug: { count: 3 } };

	it("keeps none of a removed post: no words, no reactions", () => {
		for (const removed of [
			{ type: "deleted" },
			{ deleted_at: at, type: "regular" },
		]) {
			const v = postView(
				{ created_at: at, reaction_groups, text, ...removed },
				NOW,
				US
			);
			expect(v).toMatchObject({
				body: "",
				edited: false,
				kind: "deleted",
				reactions: [],
				title: null,
			});
		}
	});

	it("tells the sender a broadcast didn't send, either way Stream marks it", () => {
		for (const failed of [{ type: "error" }, { status: "failed" }]) {
			const v = postView(
				{ created_at: at, reaction_groups, text, ...failed },
				NOW,
				US
			);
			expect(v).toMatchObject({
				kind: "failed",
				reactions: [],
				title: "Quiet hours",
			});
		}
	});
});

describe("channelState", () => {
	const channel = { cid: "xolace:camp" } as unknown as Channel;

	it("draws the list, with its channel, once Stream is up and the channel holds state", () => {
		expect(channelState("ready", true, channel)).toEqual({
			body: "messages",
			channel,
		});
	});

	it("waits while Stream connects, even with a channel in hand", () => {
		expect(channelState("connecting", true, channel)).toEqual({
			body: "connecting",
		});
		expect(channelState("connecting", false, null)).toEqual({
			body: "connecting",
		});
	});

	it("waits for the channel's state, and for a channel at all", () => {
		expect(channelState("ready", false, channel)).toEqual({
			body: "connecting",
		});
		expect(channelState("ready", true, null)).toEqual({ body: "connecting" });
	});

	it("offers a retry once Stream fails, whatever it held", () => {
		expect(channelState("unavailable", true, channel)).toEqual({
			body: "unavailable",
		});
	});
});
