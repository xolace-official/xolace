import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UserMemoryScreen } from "./user-memory-screen";

const view = vi.hoisted(() => vi.fn(async () => null));
vi.mock("convex/react", () => ({ useMutation: () => view }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

afterEach(() => {
	cleanup();
	view.mockClear();
});

const NO_ONE = "No one found";

describe("UserMemoryScreen", () => {
	it("looks only when staff press Look up: every look writes an audit row", async () => {
		render(<UserMemoryScreen />);
		expect(view).not.toHaveBeenCalled();

		fireEvent.change(screen.getByLabelText("Clerk user id"), {
			target: { value: " user_abc " },
		});
		expect(view).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: "Look up" }));

		expect(await screen.findByText(NO_ONE)).toBeTruthy();
		expect(view).toHaveBeenCalledExactlyOnceWith({ clerkUserId: "user_abc" });
	});
});
