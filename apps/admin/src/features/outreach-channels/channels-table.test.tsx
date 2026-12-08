import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChannelsTable } from "./channels-table";
import type { Channel, ChannelConfig } from "./types";

const CONFIGS: ChannelConfig[] = [
	{ channel: "push", enabled: true, plan: "free" },
	{ channel: "telegram", enabled: false, plan: "plus" },
	{
		channel: "email",
		enabled: false,
		notReachable: { complained: 3, unreachable: 1000 },
		plan: "free",
		updatedAt: Date.UTC(2026, 10, 20, 9, 30),
	},
];

function setup(busy: ReadonlySet<Channel> = new Set()) {
	const onSet = vi.fn();
	render(<ChannelsTable busy={busy} configs={CONFIGS} onSet={onSet} />);
	return { onSet, user: userEvent.setup() };
}

afterEach(cleanup);

describe("ChannelsTable", () => {
	it("asks before turning email on, and writes only once confirmed", async () => {
		const { onSet, user } = setup();
		await user.click(screen.getByRole("switch", { name: "Email outreach" }));

		const dialog = await screen.findByRole("alertdialog");
		expect(onSet).not.toHaveBeenCalled();

		await user.click(within(dialog).getByRole("button", { name: "Turn on" }));
		expect(onSet).toHaveBeenCalledExactlyOnceWith("email", {
			enabled: true,
			plan: "free",
		});
	});

	it("writes nothing when the confirmation is cancelled", async () => {
		const { onSet, user } = setup();
		const toggle = screen.getByRole("switch", { name: "Telegram outreach" });
		await user.click(toggle);

		const dialog = await screen.findByRole("alertdialog");
		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

		expect(onSet).not.toHaveBeenCalled();
		expect(toggle.getAttribute("aria-checked")).toBe("false");
	});

	it("keeps the channel's plan when it's toggled", async () => {
		const { onSet, user } = setup();
		await user.click(screen.getByRole("switch", { name: "Telegram outreach" }));
		const dialog = await screen.findByRole("alertdialog");

		await user.click(within(dialog).getByRole("button", { name: "Turn on" }));
		expect(onSet).toHaveBeenCalledExactlyOnceWith("telegram", {
			enabled: true,
			plan: "plus",
		});
	});

	it("writes a plan change at once, without asking, keeping the switch", async () => {
		const { onSet, user } = setup();
		await user.click(
			screen.getByRole("combobox", { name: "Telegram is open to" })
		);
		await user.click(await screen.findByRole("option", { name: "Everyone" }));

		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(onSet).toHaveBeenCalledExactlyOnceWith("telegram", {
			enabled: false,
			plan: "free",
		});
	});

	it("locks only the rows whose write is in flight", () => {
		setup(new Set<Channel>(["email", "push"]));
		const locked = (name: string) =>
			screen.getByRole("switch", { name }).hasAttribute("data-disabled");

		expect(locked("Email outreach")).toBe(true);
		expect(locked("Push outreach")).toBe(true);
		expect(locked("Telegram outreach")).toBe(false);
		expect(
			screen
				.getByRole("combobox", { name: "Email is open to" })
				.hasAttribute("data-disabled")
		).toBe(true);
	});
});
