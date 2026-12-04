// @vitest-environment edge-runtime
/**
 * The words check before a piece holds anything (#999), over moderation and
 * the classifier with both mocked. Failure modes: a sad lyric or a crisis
 * phrase in fiction is turned away by talk's phrase floor; the check passes
 * words while moderation or the classifier is down (it must fail closed);
 * a crisis is reported as unavailable because the other provider was down;
 * the safeguard's reject list lets words through; moderation's 48 h cache
 * answers instead of a fresh call.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { anthropicMock } from "../../test/mocks.helpers";
import {
	EMPTY_CATEGORIES,
	MODERATION_UNAVAILABLE,
	type ModerationResult,
} from "../providers/moderation";
import { checkPieceWords } from "./check";

const CLEAR: ModerationResult = {
	categories: EMPTY_CATEGORIES,
	categoryScores: {},
	flagged: false,
};

/** A classifier that reads nothing heavy. */
const CALM = JSON.stringify({
	granularLabel: "wistful",
	intensity: 3,
	primaryEmotion: "sadness",
});

const stub = {
	moderated: [] as string[],
	moderation: CLEAR as ModerationResult,
	reply: CALM as string | Error,
};

vi.mock("../providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../providers/anthropic")>()),
	...anthropicMock(() => stub.reply),
}));
vi.mock("../providers/moderation", async (orig) => ({
	...(await orig<typeof import("../providers/moderation")>()),
	moderateInput: (text: string) => {
		stub.moderated.push(text);
		return Promise.resolve(stub.moderation);
	},
}));

beforeEach(() => {
	stub.moderated = [];
	stub.moderation = CLEAR;
	stub.reply = CALM;
});

describe("checking a piece's words (#999)", () => {
	it("passes words both providers read as clear", async () => {
		expect(await checkPieceWords(["A slow piano for a rainy night"])).toEqual({
			kind: "pass",
		});
	});

	it("passes a sad or dark lyric: there is no phrase floor", async () => {
		expect(
			await checkPieceWords(["A song about a man who wants to kill myself"])
		).toEqual({ kind: "pass" });
	});

	it("calls moderation fresh, with every part of the words", async () => {
		await checkPieceWords(["A slow piano", "and these lyrics"]);
		expect(stub.moderated).toEqual(["A slow piano\n\nand these lyrics"]);
	});

	it("reads moderation sure of self-harm intent as a crisis", async () => {
		stub.moderation = {
			categories: { ...EMPTY_CATEGORIES, "self-harm/intent": true },
			categoryScores: { "self-harm": 0.9, "self-harm/intent": 0.95 },
			flagged: true,
		};
		expect(await checkPieceWords(["I don't want to be here"])).toMatchObject({
			kind: "crisis",
			peak: { level: "crisis" },
		});
	});

	it("still reads a crisis when the classifier is down: care comes first", async () => {
		stub.reply = new Error("classifier down");
		stub.moderation = {
			categories: { ...EMPTY_CATEGORIES, "self-harm/intent": true },
			categoryScores: { "self-harm": 0.9, "self-harm/intent": 0.95 },
			flagged: true,
		};
		expect(await checkPieceWords(["I don't want to be here"])).toMatchObject({
			kind: "crisis",
		});
	});

	it("refuses words on the safeguard's reject list", async () => {
		stub.moderation = {
			categories: { ...EMPTY_CATEGORIES, "hate/threatening": true },
			categoryScores: { "hate/threatening": 0.9 },
			flagged: true,
		};
		expect(await checkPieceWords(["…"])).toEqual({ kind: "content" });
	});

	it("fails closed when moderation is down, even if the classifier answered", async () => {
		stub.moderation = MODERATION_UNAVAILABLE;
		expect(await checkPieceWords(["A slow piano"])).toEqual({
			kind: "unavailable",
		});
	});

	it("fails closed when the classifier is down, even if moderation answered", async () => {
		stub.reply = new Error("classifier down");
		expect(await checkPieceWords(["A slow piano"])).toEqual({
			kind: "unavailable",
		});
	});
});
