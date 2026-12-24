// @vitest-environment edge-runtime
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
