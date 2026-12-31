import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OpeningQuestionsScreen } from "./opening-questions-screen";

// What can go wrong (#1385): a new question goes live before anyone approved it, one too
// long is sent, a failed save loses the words, an edit switches a question on or off.

const server = vi.hoisted(() => ({
	list: [] as unknown[],
	run: vi.fn(),
	toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: server.toast }));
vi.mock("convex/react", () => ({
	useConvexAuth: () => ({ isAuthenticated: true }),
	useMutation: (ref: Parameters<typeof getFunctionName>[0]) => (args: object) =>
		server.run(getFunctionName(ref).split(":")[1], args),
	useQuery: () => server.list,
}));

const QUESTION = {
	active: true,
	editedBy: "user_1",
	questionId: "q1",
	text: "What can wait until tomorrow?",
	timeOfDay: "evening",
	updatedAt: 1,
};
const RULE = /Never ask about suicide or self-harm/;

beforeEach(() => {
	vi.clearAllMocks();
	server.run.mockResolvedValue(null);
	server.list = [QUESTION];
});
afterEach(cleanup);

const click = (name: string) =>
	userEvent.click(screen.getByRole("button", { name }));
const words = () => screen.getByLabelText<HTMLTextAreaElement>("Question");
const type = (value: string) =>
	fireEvent.change(words(), { target: { value } });

it("adds a question switched off, with the rule for its words in sight", async () => {
	render(<OpeningQuestionsScreen />);
	await click("New question");
	expect(screen.getByText(RULE)).toBeTruthy();
	type("  What is  today asking of you? ");
	await click("Add question");
	expect(server.run.mock.calls).toEqual([
		[
			"create",
			{
				active: false,
				comeBack: false,
				text: "What is today asking of you?",
				timeOfDay: undefined,
				topic: undefined,
			},
		],
	]);
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("won't send an empty question or one over 120 characters", async () => {
	render(<OpeningQuestionsScreen />);
	await click("New question");
	await click("Add question");
	expect(screen.getByText("Write the question.")).toBeTruthy();
	type("a".repeat(121));
	expect(screen.getByText("Keep it to 120 characters.")).toBeTruthy();
	await click("Add question");
	expect(server.run).not.toHaveBeenCalled();
	type("a".repeat(120));
	await click("Add question");
	expect(server.run).toHaveBeenCalledTimes(1);
});

it("edits the words and leaves the switch and the time alone", async () => {
	render(<OpeningQuestionsScreen />);
	await click(`Edit “${QUESTION.text}”`);
	type("What can wait?");
	server.run.mockRejectedValueOnce(new Error("no"));
	await click("Save");
	expect(words().value).toBe("What can wait?");
	await click("Save");
	expect(server.run).toHaveBeenLastCalledWith("save", {
		active: true,
		comeBack: false,
		questionId: "q1",
		text: "What can wait?",
		timeOfDay: "evening",
		topic: undefined,
	});
});

it("switches one off without sending its words", async () => {
	render(<OpeningQuestionsScreen />);
	await userEvent.click(screen.getByRole("switch"));
	expect(server.run.mock.calls).toEqual([
		["setActive", { active: false, questionId: "q1" }],
	]);
});

it("offers the first set only while there are no ordinary questions", async () => {
	const { rerender } = render(<OpeningQuestionsScreen />);
	expect(screen.queryByText("Load the first set")).toBeNull();
	server.list = [];
	rerender(<OpeningQuestionsScreen key="empty" />);
	server.run.mockResolvedValueOnce(32);
	await click("Load the first set");
	expect(server.toast.success).toHaveBeenCalledWith(
		"32 questions loaded, all switched off"
	);
	server.list = [{ ...QUESTION, comeBack: true }];
	rerender(<OpeningQuestionsScreen key="come back" />);
	await click("Load the first set");
	expect(server.run).toHaveBeenLastCalledWith("loadFirstSet", {});
});

it("marks a question to come back to, and drops the time and topic it can't have", async () => {
	render(<OpeningQuestionsScreen />);
	await click(`Edit “${QUESTION.text}”`);
	await userEvent.click(
		screen.getByRole("checkbox", { name: "To come back to" })
	);
	expect(screen.queryByLabelText("Time of day")).toBeNull();
	await click("Save");
	expect(server.run).toHaveBeenLastCalledWith("save", {
		active: true,
		comeBack: true,
		questionId: "q1",
		text: QUESTION.text,
	});
});

it("offers the set to come back to only while there are none", async () => {
	const { rerender } = render(<OpeningQuestionsScreen />);
	server.run.mockResolvedValueOnce(8);
	await click("Load questions to come back to");
	expect(server.run).toHaveBeenLastCalledWith("loadComeBackSet", {});
	server.list = [{ ...QUESTION, comeBack: true }];
	rerender(<OpeningQuestionsScreen key="loaded" />);
	expect(screen.queryByText("Load questions to come back to")).toBeNull();
});
