import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	onTestFinished,
	vi,
} from "vitest";
import { EditAnnouncementScreen } from "./edit-announcement-screen";

// What can go wrong (#1321): an edit silently undoes someone else's; a delete is one slip away
// from Save; what was typed is lost to a refusal, a refresh of the sign-in or a delete.

const server = vi.hoisted(() => ({
	asked: undefined as unknown,
	edit: vi.fn(),
	get: undefined as unknown,
	remove: vi.fn(),
	router: { push: vi.fn() },
	toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => server.router }));
vi.mock("sonner", () => ({ toast: server.toast }));
vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: true }),
	useMutation: (fn: never) =>
		getFunctionName(fn).endsWith(":edit") ? server.edit : server.remove,
	useQuery: (_: never, args: unknown) => {
		server.asked = args;
		return server.get;
	},
}));

const PUBLISHED = {
	by: "user_ash",
	earlier: [] as unknown[],
	itemId: "i1",
	links: [{ end: 12, start: 8, url: "https://xolace.app/lamps" }],
	publishedAt: Date.UTC(2026, 11, 10, 12),
	reactions: [] as unknown[],
	text: "Bring a lamp.",
	title: "Camp opens",
	version: 1,
};
const THEIRS = { ...PUBLISHED, links: [], text: "Bring two.", version: 2 };

const BY = /^By/;
const MEANWHILE = /while you were writing/;
const VERSION_LINE = /^By user_fern, 10 Dec 2026.*\. Replaced 11 Dec 2026.*\.$/;

beforeEach(() => {
	vi.clearAllMocks();
	server.get = PUBLISHED;
	server.edit.mockResolvedValue(null);
	server.remove.mockResolvedValue(null);
});
afterEach(cleanup);

const page = () => <EditAnnouncementScreen itemId="i1" />;
/** Opens the page. Returns what has the server answer something else. */
function open() {
	const { rerender } = render(page());
	return (answer: unknown) => {
		server.get = answer;
		rerender(page());
	};
}
const button = (name: string) =>
	screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string) => userEvent.click(button(name));
const box = (label: string) =>
	screen.getByLabelText<HTMLTextAreaElement>(label);
const type = (value: string) =>
	fireEvent.change(box("Text"), { target: { value } });
const dialog = () => screen.findByRole("alertdialog");
const inDialog = async (name: string) =>
	userEvent.click(within(await dialog()).getByRole("button", { name }));
async function save() {
	await click("Save changes");
	await inDialog("Save changes");
}

describe("editing an announcement", () => {
	it("starts from what it says, and asks before it saves the new words over those", async () => {
		open();
		expect(box("Title (optional)").value).toBe("Camp opens");
		expect(box("Text").value).toBe("Bring a [lamp](https://xolace.app/lamps).");
		expect(button("Save changes").disabled).toBe(true);

		type("Bring a [lantern](https://xolace.app/lamps).");
		await click("Save changes");
		expect((await dialog()).textContent).toContain(
			"Nobody is told again, and it doesn't come back as unread."
		);
		expect(server.edit).not.toHaveBeenCalled();
		await inDialog("Save changes");
		expect(server.edit.mock.calls).toEqual([
			[
				{
					expectedVersion: 1,
					facets: [{ end: 15, start: 8, url: "https://xolace.app/lamps" }],
					itemId: "i1",
					text: "Bring a lantern.",
					title: "Camp opens",
				},
			],
		]);
		expect(server.toast.success).toHaveBeenCalledWith("Changes saved");
	});

	it("has the checks that publishing has", async () => {
		open();
		type("[Go](javascript:alert)");
		await click("Save changes");
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(screen.getByRole("alert").textContent).toContain("can't be a link");
	});

	it("goes on from the saved words", async () => {
		const answer = open();
		type("Bring two.");
		await save();
		answer(THEIRS);
		expect(screen.queryByText(MEANWHILE)).toBeNull();
		expect(button("Save changes").disabled).toBe(true);
		type("Bring three.");
		await save();
		expect(server.edit.mock.lastCall?.[0]).toMatchObject({
			expectedVersion: 2,
			text: "Bring three.",
		});
	});

	it("keeps the draft when it fails", async () => {
		server.edit.mockRejectedValueOnce(new Error("offline"));
		open();
		type("Bring two.");
		await save();
		expect(server.toast.error).toHaveBeenCalledWith("Couldn't save it", {
			description:
				"What you wrote is still here. Check your connection and try again.",
		});
		expect(box("Text").value).toBe("Bring two.");
		expect(button("Save changes").disabled).toBe(false);
	});

	it("keeps the draft while sign-in is refreshed, and the new counts come in", () => {
		const answer = open();
		type("Bring three.");
		answer(undefined);
		expect(box("Text").value).toBe("Bring three.");
		expect(screen.queryByRole("alert")).toBeNull();
		expect(button("Save changes").disabled).toBe(false);
		answer({ ...PUBLISHED, reactions: [{ count: 2, emoji: "🙏" }] });
		expect(box("Text").value).toBe("Bring three.");
		expect(button("Save changes").disabled).toBe(false);
	});

	it("asks before the changes are lost, and only when there are any", () => {
		const asks = () =>
			!window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
		open();
		expect(asks()).toBe(false);
		type("Bring two.");
		expect(asks()).toBe(true);
	});
});

describe("when someone else edits it meanwhile", () => {
	it("shows their words, and saves over them only once told to", async () => {
		const answer = open();
		type("Bring three.");
		answer(THEIRS);
		const notice = screen.getByRole("alert");
		expect(notice.textContent).toContain(
			"Someone else changed this while you were writing"
		);
		expect(notice.textContent).toContain("Bring two.");
		expect(button("Save changes").disabled).toBe(true);
		await click("Keep mine");
		expect(box("Text").value).toBe("Bring three.");
		await save();
		expect(server.edit.mock.lastCall?.[0]).toMatchObject({
			expectedVersion: 2,
			text: "Bring three.",
		});
	});

	it("can go on from theirs", async () => {
		const answer = open();
		type("Bring three.");
		answer(THEIRS);
		await click("Use theirs");
		expect(box("Text").value).toBe("Bring two.");
		expect(screen.queryByRole("alert")).toBeNull();
		expect(button("Save changes").disabled).toBe(true);
	});

	it("takes theirs without a word when nothing was typed", () => {
		const answer = open();
		answer(THEIRS);
		expect(box("Text").value).toBe("Bring two.");
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("stops asking to save, and doesn't ask again by itself", async () => {
		const answer = open();
		type("Bring three.");
		await click("Save changes");
		await dialog();
		answer(THEIRS);
		await vi.waitFor(() =>
			expect(screen.queryByRole("alertdialog")).toBeNull()
		);
		await click("Keep mine");
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it("leaves it to the page to say so when the server refused the save", async () => {
		server.edit.mockRejectedValueOnce(
			new ConvexError({ code: "announcement_changed", message: "Changed." })
		);
		open();
		type("Bring three.");
		await save();
		expect(server.toast.error).not.toHaveBeenCalled();
		expect(server.toast.success).not.toHaveBeenCalled();
	});
});

describe("deleting an announcement", () => {
	it("asks first, then takes them back to the list", async () => {
		open();
		await click("Delete announcement");
		expect((await dialog()).textContent).toContain("This can't be undone.");
		await inDialog("Cancel");
		expect(server.remove).not.toHaveBeenCalled();
		await click("Delete announcement");
		await inDialog("Delete for everyone");
		expect(server.remove).toHaveBeenCalledWith({ itemId: "i1" });
		expect(server.toast.success).toHaveBeenCalledWith("Announcement deleted");
		expect(server.router.push).toHaveBeenCalledWith("/announcements");
	});

	it("leaves them where they went meanwhile", async () => {
		let arrives: (done: null) => void = () => undefined;
		server.remove.mockReturnValueOnce(
			new Promise((resolve) => {
				arrives = resolve;
			})
		);
		open();
		await click("Delete announcement");
		await inDialog("Delete for everyone");
		const before = window.location.pathname;
		window.history.pushState(null, "", "/kits");
		arrives(null);
		await vi.waitFor(() => expect(server.toast.success).toHaveBeenCalled());
		expect(server.router.push).not.toHaveBeenCalled();
		window.history.pushState(null, "", before);
	});

	it("can be tried again when it fails", async () => {
		server.remove.mockRejectedValueOnce(new Error("offline"));
		open();
		await click("Delete announcement");
		await inDialog("Delete for everyone");
		expect(server.toast.error).toHaveBeenCalledWith("Couldn't delete it", {
			description: "Check your connection and try again.",
		});
		expect(server.router.push).not.toHaveBeenCalled();
		expect(button("Delete announcement").disabled).toBe(false);
	});

	it("by someone else leaves what was being written, to copy and not to save", () => {
		const answer = open();
		type("Bring three.");
		answer(null);
		expect(screen.getByRole("alert").textContent).toContain(
			"This was deleted while you were writing"
		);
		expect(box("Text").value).toBe("Bring three.");
		expect(button("Save changes").disabled).toBe(true);
		expect(
			screen.queryByRole("button", { name: "Delete announcement" })
		).toBeNull();
	});

	it("by someone else, or an address that is none, says it isn't here", () => {
		const answer = open();
		answer(null);
		expect(screen.getByText("This announcement isn't here")).toBeTruthy();
		expect(screen.queryByLabelText("Text")).toBeNull();
		cleanup();
		render(page());
		expect(screen.getAllByText("This announcement isn't here")).toHaveLength(1);
	});
});

describe("what it shows beside the form", () => {
	it("says so while it reads, and when nobody reacted or edited", () => {
		server.get = undefined;
		const answer = open();
		expect(screen.getByText("Reading the announcement…")).toBeTruthy();
		answer(PUBLISHED);
		expect(screen.getByText("No reactions yet")).toBeTruthy();
		expect(screen.getByText("No earlier versions")).toBeTruthy();
	});

	it("asks again each hour, so that no version outstays its 30 days on an open page", () => {
		vi.useFakeTimers({ now: Date.UTC(2026, 11, 10, 12, 59, 30) });
		onTestFinished(() => {
			vi.useRealTimers();
		});
		open();
		expect(server.asked).toEqual({
			itemId: "i1",
			now: Date.UTC(2026, 11, 10, 12),
		});
		act(() => vi.advanceTimersByTime(60_000));
		expect(server.asked).toEqual({
			itemId: "i1",
			now: Date.UTC(2026, 11, 10, 13),
		});
	});

	it("shows every kind of reaction, and each earlier version with who wrote it", () => {
		server.get = {
			...PUBLISHED,
			earlier: [
				{
					at: Date.UTC(2026, 11, 10, 12),
					by: "user_fern",
					links: [{ end: 5, start: 0, url: "https://xolace.app" }],
					replacedAt: Date.UTC(2026, 11, 11, 12),
					text: "Bring one.",
					title: "Soon",
				},
			],
			reactions: [..."👍🙏🌱🔥🎉🌊🌙"].map((emoji) => ({ count: 1204, emoji })),
		};
		open();
		const region = (name: string) =>
			within(screen.getByRole("region", { name }));
		expect(region("Reactions").getAllByRole("listitem")).toHaveLength(7);
		const versions = region("Earlier versions");
		expect(versions.getByText(BY).textContent).toMatch(VERSION_LINE);
		expect(versions.getByText("Bring one.")).toBeTruthy();
		expect(versions.getByText("https://xolace.app")).toBeTruthy();
	});
});
