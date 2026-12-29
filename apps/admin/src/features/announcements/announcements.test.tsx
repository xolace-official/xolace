import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnnouncementsScreen } from "./announcements-screen";
import { NewAnnouncementScreen } from "./new-announcement-screen";

// What can go wrong (#1320): one click tells everyone; what goes out isn't what the preview
// showed; a link hides where it goes; a retry publishes twice; a refusal or a click on the
// sidebar loses what was written.

const server = vi.hoisted(() => ({
	canPush: true as boolean | undefined,
	list: { loadMore: vi.fn(), results: [] as unknown[], status: "Exhausted" },
	publish: vi.fn(),
	router: { push: vi.fn() },
	toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => server.router }));
vi.mock("sonner", () => ({ toast: server.toast }));
vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: true }),
	useMutation: () => server.publish,
	usePaginatedQuery: () => server.list,
	useQuery: () => server.canPush,
}));

const EDITED = /^Edited 11 Dec/;

beforeEach(() => {
	vi.clearAllMocks();
	server.publish.mockResolvedValue({ itemId: "i1" });
	server.canPush = true;
	server.list.results = [];
	server.list.status = "Exhausted";
});
afterEach(cleanup);

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => userEvent.click(button(name));
const box = (label: string) =>
	screen.getByLabelText<HTMLTextAreaElement>(label);
const type = (label: string, value: string) =>
	fireEvent.change(box(label), { target: { value } });
const preview = () => screen.getByRole("region", { name: "On a phone" });
const dialog = () => screen.findByRole("alertdialog");
const sent = () => server.publish.mock.calls.map(([args]) => args);

/** The form, on a page with a link beside it as the sidebar is. */
const page = () => (
	<>
		<a href="/feedback">Feedback</a>
		<NewAnnouncementScreen />
	</>
);
const openForm = () => render(page());

describe("publishing an announcement", () => {
	it("asks once more, then publishes what the preview showed", async () => {
		openForm();
		type("Title (optional)", " Camp opens ");
		type("Text", "Bring a [lamp](https://xolace.app/lamps).\n\nSee you.\n");
		expect(preview().textContent).toContain("Camp opens");
		expect(preview().textContent).toContain("Bring a lamp.\n\nSee you.");
		expect(preview().textContent).toContain(
			"lamp opens https://xolace.app/lamps"
		);

		await click("Publish");
		expect((await dialog()).textContent).toContain(
			"Everyone on Xolace will see it in Connect and get a notification. You can edit or delete it later, but a notification can't be taken back."
		);
		expect(server.publish).not.toHaveBeenCalled();
		await click("Publish to everyone");
		expect(sent()).toEqual([
			{
				clientId: expect.any(String),
				facets: [{ end: 12, start: 8, url: "https://xolace.app/lamps" }],
				push: true,
				text: "Bring a lamp.\n\nSee you.",
				title: "Camp opens",
			},
		]);
		expect(server.toast.success).toHaveBeenCalledWith("Announcement published");
		expect(server.router.push).toHaveBeenCalledWith("/announcements");
	});

	const WITHOUT_PUSH =
		"Everyone on Xolace will see it in Connect. You can edit or delete it later.";

	it("sends no notification when staff turn it off", async () => {
		openForm();
		type("Text", "Hello");
		await userEvent.click(
			screen.getByRole("checkbox", { name: "Send a notification too" })
		);
		await click("Publish");
		expect((await dialog()).textContent).toContain(WITHOUT_PUSH);
		await click("Publish to everyone");
		expect(sent()[0]).toMatchObject({ push: false });
	});

	it("says that nobody gets one while chat is off, and waits to know", async () => {
		server.canPush = undefined;
		const { rerender } = openForm();
		type("Text", "Hello");
		expect(button("Publish")).toHaveProperty("disabled", true);
		server.canPush = false;
		rerender(page());
		expect(screen.queryByRole("checkbox")).toBeNull();
		expect(
			screen.getByText(
				"Chat is switched off, so nobody gets a notification for this one."
			)
		).toBeTruthy();
		await click("Publish");
		expect((await dialog()).textContent).toContain(WITHOUT_PUSH);
		await click("Publish to everyone");
		expect(sent()[0]).toMatchObject({ push: false });
	});

	it("sends none by itself when chat is switched on after it said that nobody gets one", async () => {
		server.canPush = false;
		const { rerender } = openForm();
		type("Text", "Hello");
		await click("Publish");
		server.canPush = true;
		rerender(page());
		expect((await dialog()).textContent).toContain(WITHOUT_PUSH);
		await click("Publish to everyone");
		expect(sent()[0]).toMatchObject({ push: false });
	});

	it("leaves it to staff then", async () => {
		server.canPush = false;
		const { rerender } = openForm();
		type("Text", "Hello");
		server.canPush = true;
		rerender(page());
		const choice = screen.getByRole("checkbox", {
			name: "Send a notification too",
		});
		expect(choice.getAttribute("aria-checked")).toBe("false");
		await userEvent.click(choice);
		await click("Publish");
		await click("Publish to everyone");
		expect(sent()[0]).toMatchObject({ push: true });
	});

	it("publishes nothing when they go back to editing", async () => {
		openForm();
		type("Text", "Hello");
		await click("Publish");
		await dialog();
		await click("Keep editing");
		expect(server.publish).not.toHaveBeenCalled();
		expect(box("Text").value).toBe("Hello");
	});

	it("keeps the draft when it fails, and tries again under the same key", async () => {
		server.publish.mockRejectedValueOnce(new Error("offline"));
		const { rerender } = openForm();
		type("Text", "Hello");
		await click("Publish");
		await dialog();
		await click("Publish to everyone");
		expect(server.toast.error).toHaveBeenCalledWith("Couldn't publish it", {
			description:
				"What you wrote is still here. Check your connection and try again.",
		});
		expect(box("Text").value).toBe("Hello");
		expect(server.router.push).not.toHaveBeenCalled();

		rerender(page());
		await click("Publish");
		await dialog();
		await click("Publish to everyone");
		const [first, second] = sent();
		expect(second).toEqual(first);
		expect(first).not.toHaveProperty("title");
	});

	it("can't be asked twice while it is on its way, and leaves them where they went", async () => {
		let arrives: (sent: { itemId: string }) => void = () => undefined;
		server.publish.mockReturnValueOnce(
			new Promise((resolve) => {
				arrives = resolve;
			})
		);
		openForm();
		type("Text", "Hello");
		await click("Publish");
		await dialog();
		await click("Publish to everyone");
		expect(button("Publish")).toHaveProperty("disabled", true);

		const before = window.location.pathname;
		window.history.pushState(null, "", "/kits");
		arrives({ itemId: "i1" });
		await vi.waitFor(() => expect(server.toast.success).toHaveBeenCalled());
		expect(server.router.push).not.toHaveBeenCalled();
		window.history.pushState(null, "", before);
	});

	it("leaves out a title that shows nothing", async () => {
		openForm();
		type("Title (optional)", "\u200b");
		type("Text", "Hello");
		await click("Publish");
		await dialog();
		await click("Publish to everyone");
		expect(sent()[0]).not.toHaveProperty("title");
	});

	it("says what the server refused", async () => {
		server.publish.mockRejectedValueOnce(
			new ConvexError({ code: "too_long", message: "The text is too long." })
		);
		openForm();
		type("Text", "Hello");
		await click("Publish");
		await dialog();
		await click("Publish to everyone");
		expect(server.toast.error).toHaveBeenCalledWith("Couldn't publish it", {
			description: "The text is too long.",
		});
	});
});

describe("what stops it, before anyone is asked", () => {
	const FAMILY = "👨‍👩‍👧‍👦";
	const many = (count: number) => "[a](https://x.co) ".repeat(count);
	const refused = async (title: string, text: string) => {
		openForm();
		type("Title (optional)", title);
		type("Text", text);
		await click("Publish");
		expect(screen.queryByRole("alertdialog")).toBeNull();
		return screen.getAllByRole("alert").map(({ textContent }) => textContent);
	};

	it.each([
		["", " \n ", "Write something to publish."],
		["", "a".repeat(4001), "This text is too long. Take out 1 character."],
		["a".repeat(85), "Hi", "This title is too long. Take out 5 characters."],
		[
			"",
			"[Go](javascript:alert)",
			'"javascript:alert" can\'t be a link. Use an https:// or mailto: address, or a Xolace screen like xolace://letters.',
		],
		[
			"",
			"[Go](https://a.com:99999/)",
			'"https://a.com:99999/" can\'t be a link. Use an https:// or mailto: address, or a Xolace screen like xolace://letters.',
		],
		[
			"",
			"[[a](https://x.co)](https://y.co)",
			'A link can\'t go inside another one. Take the brackets out of "[a](https://x.co)".',
		],
		["", many(21), "An announcement can have 20 links at most."],
	])("title %j, text %j", async (title, text, message) => {
		expect(await refused(title, text)).toEqual([message]);
	});

	it("counts characters as people do, and a link's words but not its address", async () => {
		openForm();
		type("Title (optional)", FAMILY.repeat(80));
		type("Text", `[${FAMILY}](https://xolace.app)${"a".repeat(3999)}`);
		expect(screen.getByText("80 of 80")).toBeTruthy();
		expect(screen.getByText("4,000 of 4,000")).toBeTruthy();
		await click("Publish");
		expect(await dialog()).toBeTruthy();
	});
});

describe("adding a link", () => {
	it("puts it on the words that are selected", async () => {
		openForm();
		type("Text", "Bring a lamp.");
		box("Text").setSelectionRange(8, 12);
		await click("Add link");
		expect(box("Text").value).toBe("Bring a [lamp](https://).");
	});

	it("puts it on words with brackets of their own", async () => {
		openForm();
		type("Text", "Read the [new] guide.");
		box("Text").setSelectionRange(5, 20);
		await click("Add link");
		const linked = "Read [the [new] guide](https://).";
		expect(box("Text").value).toBe(linked);
		type("Text", linked.replace("https://", "https://xolace.app/guide"));
		await click("Publish");
		await dialog();
		await click("Publish to everyone");
		expect(sent()[0]).toMatchObject({
			facets: [{ end: 20, start: 5, url: "https://xolace.app/guide" }],
			text: "Read the [new] guide.",
		});
	});

	it("leaves brackets that are no part of a link as they are", async () => {
		openForm();
		type(
			"Text",
			"[a] [b](https://x.co), [see [c](https://y.co)] and [](https://z.co)"
		);
		await click("Publish");
		await dialog();
		await click("Publish to everyone");
		expect(sent()[0]).toMatchObject({
			facets: [
				{ end: 5, start: 4, url: "https://x.co" },
				{ end: 13, start: 12, url: "https://y.co" },
			],
			text: "[a] b, [see c] and [](https://z.co)",
		});
	});

	it("puts in words to change when nothing is", async () => {
		openForm();
		await click("Add link");
		expect(box("Text").value).toBe("[words](https://)");
	});
});

describe("leaving", () => {
	const follow = () => userEvent.click(screen.getByText("Feedback"));
	/** Whether the browser would ask before it closes or reloads the tab. */
	const asksToClose = () =>
		!window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

	it("asks first when something is typed", async () => {
		openForm();
		type("Text", "Hello");
		expect(asksToClose()).toBe(true);
		await follow();
		expect((await dialog()).textContent).toContain("Leave without publishing?");
		await click("Keep editing");
		expect(server.router.push).not.toHaveBeenCalled();
		expect(box("Text").value).toBe("Hello");

		await follow();
		await dialog();
		await click("Leave");
		expect(server.router.push).toHaveBeenCalledWith("/feedback");
	});

	it("lets a click that opens another tab through", () => {
		openForm();
		type("Text", "Hello");
		fireEvent.click(screen.getByText("Feedback"), { metaKey: true });
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it("asks before the back button too, then goes where it was going", async () => {
		const navigation = Object.assign(new EventTarget(), {
			traverseTo: vi.fn(),
		});
		vi.stubGlobal("navigation", navigation);
		/** Whether the browser goes there at once. */
		const goes = (navigationType: string) =>
			navigation.dispatchEvent(
				Object.assign(new Event("navigate", { cancelable: true }), {
					destination: { key: "before" },
					navigationType,
				})
			);
		openForm();
		type("Text", "Hello");
		expect(goes("push")).toBe(true);
		expect(goes("traverse")).toBe(false);
		await dialog();
		await click("Leave");
		expect(navigation.traverseTo).toHaveBeenCalledWith("before");
		expect(goes("traverse")).toBe(true);
		vi.unstubAllGlobals();
	});

	it("doesn't ask when nothing is", async () => {
		openForm();
		expect(asksToClose()).toBe(false);
		await follow();
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});
});

describe("the list", () => {
	it("says so when there are none, and while it reads them", () => {
		const { rerender } = render(<AnnouncementsScreen />);
		expect(screen.getByText("No announcements yet")).toBeTruthy();
		server.list.status = "LoadingFirstPage";
		rerender(<AnnouncementsScreen />);
		expect(screen.getByText("Reading the announcements…")).toBeTruthy();
	});

	it("shows each with its links' addresses, who published and edited it, how many reacted, and more on request", async () => {
		server.list.results = [
			{
				by: "user_staff",
				edited: { at: Date.UTC(2026, 11, 11, 9, 5), by: "user_editor" },
				itemId: "i1",
				links: [{ end: 12, start: 8, url: "https://xolace.app/lamps" }],
				publishedAt: Date.UTC(2026, 11, 10, 12),
				reactions: [..."👍🙏🌱🔥🎉🌊🌙"].map((emoji, index) => ({
					count: 1204 - index,
					emoji,
				})),
				text: "Bring a lamp.",
				title: "Camp opens",
			},
			{
				by: "user_staff",
				itemId: "i2",
				links: [],
				publishedAt: Date.UTC(2026, 11, 9, 12),
				reactions: [],
				text: "Hello",
			},
		];
		server.list.status = "CanLoadMore";
		render(<AnnouncementsScreen />);
		const row = within(screen.getAllByRole("row")[1] as HTMLElement);
		expect(row.getByText("Camp opens")).toBeTruthy();
		expect(row.getByText("https://xolace.app/lamps")).toBeTruthy();
		expect(row.getByText("user_staff")).toBeTruthy();
		expect(row.getByText(EDITED).textContent).toContain("by user_editor");
		expect(row.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
			"lamp opens https://xolace.app/lamps",
			"👍 1,204",
			"🙏 1,203",
			"🌱 1,202",
			"🔥 1,201",
			"🎉 1,200",
			"+2 more",
		]);
		expect(row.getByText("Edit").getAttribute("href")).toBe(
			"/announcements/i1"
		);
		const second = screen.getAllByRole("row")[2] as HTMLElement;
		expect(second.textContent).toContain("None yet");
		expect(second.textContent).not.toContain("Edited");
		await click("Load more");
		expect(server.list.loadMore).toHaveBeenCalled();
	});
});
