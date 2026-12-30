/** A chat taken from them while it is open, with Convex's own client over a socket of ours. */
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { act, createElement } from "react";
import { expect, it, onTestFinished, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import { message, THREAD } from "../dev/fixtures";
import { useAnswer } from "./use-answer";
import { useItems } from "./use-items";

vi.mock("@/lib/notification-tray", () => ({ clearChatFromTray: vi.fn() }));

interface Query {
	args: [{ now?: number }];
	queryId: number;
	type: string;
	udfPath: string;
}
const u64 = (n: number) => {
	const bytes = Buffer.alloc(8);
	bytes.writeBigUInt64LE(BigInt(n));
	return bytes.toString("base64");
};
const PAGE = {
	continueCursor: "",
	isDone: true,
	page: [message(1, false, "Hi.")],
};

/** Convex's server: it answers what it is asked in one step, and tells of a change in one step. */
class Socket {
	static open: Socket;
	/** The minute it hasn't answered for yet. */
	static late: number | undefined;
	static refusal: string | undefined;
	onclose?: (event: object) => void;
	onmessage?: (event: { data: string }) => void;
	onopen?: () => void;
	readyState = 1;
	private readonly asked = new Map<number, Query>();
	private version = { identity: 0, querySet: 0, ts: 0 };

	constructor() {
		Socket.open = this;
		setTimeout(() => this.onopen?.(), 1);
	}
	close() {
		this.readyState = 3;
		this.onclose?.({ code: 1000, reason: "" });
	}
	send(data: string) {
		const { modifications, newVersion, type } = JSON.parse(data);
		if (type === "ModifyQuerySet") {
			for (const query of modifications as Query[]) {
				if (query.type === "Add") {
					this.asked.set(query.queryId, query);
				} else {
					this.asked.delete(query.queryId);
				}
			}
			this.tells(newVersion);
		}
	}
	tells(querySet = this.version.querySet) {
		const from = this.version;
		this.version = { ...from, querySet, ts: from.ts + 1 };
		const encoded = (at: Socket["version"]) => ({ ...at, ts: u64(at.ts) });
		const data = JSON.stringify({
			endVersion: encoded(this.version),
			modifications: [...this.asked.values()].flatMap(answerTo),
			startVersion: encoded(from),
			type: "Transition",
		});
		setTimeout(() => this.onmessage?.({ data }), 1);
	}
}

function answerTo({ args: [{ now }], queryId, udfPath }: Query): object[] {
	const said = { journal: null, logLines: [], queryId };
	const value = { type: "QueryUpdated", ...said };
	if (udfPath.endsWith("thread")) {
		return now !== undefined && now === Socket.late
			? []
			: [{ ...value, value: Socket.refusal ? null : THREAD }];
	}
	if (Socket.refusal) {
		const errorData = { code: Socket.refusal };
		return [
			{ type: "QueryFailed", ...said, errorData, errorMessage: "Refused" },
		];
	}
	return [{ ...value, value: PAGE }];
}

const pass = () =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(50);
	});

it("asks for nothing more of a chat that is taken as the next minute is asked for", async () => {
	vi.useFakeTimers();
	onTestFinished(() => {
		vi.useRealTimers();
	});
	const client = new ConvexReactClient("https://xolace.convex.cloud", {
		logger: false,
		webSocketConstructor: Socket as unknown as typeof WebSocket,
	});
	const shown: { answer?: unknown; items?: unknown } = {};
	const Chat = ({ minute }: { minute: number }) => {
		const answer = useAnswer(THREAD.conversationId, true, minute);
		const live = answer ?? undefined;
		shown.answer = answer;
		shown.items = useItems(THREAD.conversationId, live).items;
		return null;
	};
	const drawn = (minute: number) =>
		createElement(ConvexProvider, { client }, createElement(Chat, { minute }));
	const tree = renderTree(drawn(0));
	onTestFinished(async () => {
		tree.unmount();
		await client.close();
	});
	await pass();
	await pass();
	const { conversationId } = THREAD;
	const open = { answer: { conversationId }, items: [{ mine: false }] };
	expect(shown).toMatchObject(open);

	Socket.late = 60_000;
	tree.rerender(drawn(60_000));
	await pass();
	expect(shown).toMatchObject(open);
	Socket.refusal = "chat_not_found";
	Socket.open.tells();
	await pass();
	expect(shown).toEqual({ answer: null, items: undefined });
});
