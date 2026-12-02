import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GoodwillForm, type GoodwillGrant } from "./goodwill-form";

const SUBMIT = /grant|granting/i;
const GRANTING = /granting/i;
const TEN_MINUTES = /10 talk minutes/;

afterEach(cleanup);

function setup(onGrant = vi.fn(async (_: GoodwillGrant) => true)) {
	render(<GoodwillForm onGrant={onGrant} />);
	return {
		credits: screen.getByLabelText("Credits"),
		onGrant,
		reason: screen.getByLabelText("Reason"),
		submit: () => screen.getByRole("button", { name: SUBMIT }),
		user: userEvent.setup(),
	};
}

describe("GoodwillForm", () => {
	it("needs both credits and a reason before it can be sent", async () => {
		const { credits, reason, submit, user } = setup();
		expect(submit()).toHaveProperty("disabled", true);

		await user.type(credits, "600");
		expect(submit()).toHaveProperty("disabled", true);

		await user.type(reason, "   ");
		expect(submit()).toHaveProperty("disabled", true);

		await user.type(reason, "Talk dropped");
		expect(submit()).toHaveProperty("disabled", false);
	});

	it("shows the talk minutes the credits buy", async () => {
		const { credits, user } = setup();
		await user.type(credits, "600");
		expect(screen.getByText(TEN_MINUTES)).toBeTruthy();
	});

	it.each([
		["0", true],
		["1.5", true],
		["3601", true],
		["3600", false],
		["1", false],
	])("credits %s: submit disabled is %s", async (amount, disabled) => {
		const { credits, reason, submit, user } = setup();
		await user.type(reason, "Sorry");
		await user.type(credits, amount);
		expect(submit()).toHaveProperty("disabled", disabled);
	});

	it("sends the grant trimmed, is disabled while pending, then clears", async () => {
		let finish: (ok: boolean) => void = () => undefined;
		const onGrant = vi.fn(
			(_: GoodwillGrant) =>
				new Promise<boolean>((resolve) => {
					finish = resolve;
				})
		);
		const { credits, reason, submit, user } = setup(onGrant);
		await user.type(credits, "600");
		await user.type(reason, "  Talk dropped  ");

		await user.click(submit());

		expect(onGrant).toHaveBeenCalledWith({
			credits: 600,
			reason: "Talk dropped",
			requestId: expect.any(String),
		});
		expect(submit()).toHaveProperty("disabled", true);
		expect(submit().textContent).toMatch(GRANTING);
		// Locked while pending, so a landed grant never clears newer edits.
		expect(credits).toHaveProperty("disabled", true);
		expect(reason).toHaveProperty("disabled", true);

		finish(true);
		await vi.waitFor(() => expect(reason).toHaveProperty("value", ""));
		expect(credits).toHaveProperty("value", "");
		expect(credits).toHaveProperty("disabled", false);
		expect(reason).toHaveProperty("disabled", false);
	});

	it("keeps the request id after a failure, so a retry can't grant twice, and starts a new one after success", async () => {
		const onGrant = vi
			.fn(async (_: GoodwillGrant) => true)
			.mockResolvedValueOnce(false);
		const { credits, reason, submit, user } = setup(onGrant);
		await user.type(credits, "60");
		await user.type(reason, "Sorry");

		await user.click(submit()); // fails: fields kept
		await vi.waitFor(() => expect(submit()).toHaveProperty("disabled", false));
		await user.click(submit()); // retried: lands
		await vi.waitFor(() => expect(reason).toHaveProperty("value", ""));
		await user.type(credits, "60");
		await user.type(reason, "Another");
		await user.click(submit());

		const ids = onGrant.mock.calls.map(([grant]) => grant.requestId);
		expect(ids[1]).toBe(ids[0]);
		expect(ids[2]).not.toBe(ids[0]);
	});

	it("starts a new request when the grant is edited after a failure", async () => {
		const onGrant = vi.fn(async (_: GoodwillGrant) => false);
		const { credits, reason, submit, user } = setup(onGrant);
		await user.type(credits, "60");
		await user.type(reason, "Sorry");

		await user.click(submit()); // fails: fields kept
		await vi.waitFor(() => expect(submit()).toHaveProperty("disabled", false));
		await user.type(credits, "0"); // now 600
		await user.click(submit());

		const ids = onGrant.mock.calls.map(([grant]) => grant.requestId);
		expect(onGrant.mock.calls[1]?.[0].credits).toBe(600);
		expect(ids[1]).not.toBe(ids[0]);
	});
});
