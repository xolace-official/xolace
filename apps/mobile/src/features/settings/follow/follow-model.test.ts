import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import {
	FOLLOW_LIMITED,
	FOLLOW_TOP,
	FOLLOW_TYPING,
} from "@/features/settings/follow/dev/fixtures";
import {
	canSendFeedback,
	feedbackView,
	isLimited,
	sendErrorMessage,
} from "@/features/settings/follow/follow-model";

describe("feedbackView", () => {
	it("keeps Send dim until there are words (render 34's dialog, empty)", () => {
		const view = feedbackView({ ...FOLLOW_TOP.feedback, open: true });
		expect(view).toMatchObject({
			editable: true,
			limited: false,
			okDisabled: true,
		});
	});

	it("doesn't count spaces alone as a note", () => {
		const view = feedbackView({ ...FOLLOW_TYPING.feedback, draft: "   " });
		expect(view.okDisabled).toBe(true);
	});

	it("locks the field and Send once today's note is sent (render 37)", () => {
		const view = feedbackView(FOLLOW_LIMITED.feedback);
		expect(view.limited).toBe(true);
		expect(view.editable).toBe(false);
		expect(view.okDisabled).toBe(true);
	});
});

describe("canSendFeedback", () => {
	it("lets a note go while the limit loads (production; the backend still refuses)", () => {
		expect(
			canSendFeedback({ canSubmit: undefined, draft: "hi", phase: "idle" })
		).toBe(true);
		expect(isLimited({ canSubmit: undefined, phase: "idle" })).toBe(false);
	});

	it("never sends twice", () => {
		expect(
			canSendFeedback({ canSubmit: true, draft: "hi", phase: "busy" })
		).toBe(false);
		expect(
			canSendFeedback({ canSubmit: true, draft: "hi", phase: "sent" })
		).toBe(false);
	});
});

describe("sendErrorMessage", () => {
	it("says today's limit is reached when production scrubs the message", () => {
		const limited = new ConvexError({ code: "rate_limited" });
		limited.message =
			"[CONVEX M(feedback:submit)] [Request ID: abc123] Server Error";
		expect(sendErrorMessage(limited)).toBe(
			"You’ve sent feedback today. Come back tomorrow."
		);
	});
});
