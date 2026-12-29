import { api } from "@xolace/backend/convex/_generated/api";
import type { OptimisticLocalStore } from "convex/browser";
import type { FunctionArgs } from "convex/server";
import { expect, it, vi } from "vitest";

type Args = FunctionArgs<typeof api.preferences.update>;
type Update = (store: OptimisticLocalStore, args: Args) => void;

const convex = vi.hoisted(() => ({ update: undefined as Update | undefined }));
vi.mock("convex/react", () => ({
	useMutation: () => ({
		withOptimisticUpdate: (update: Update) => {
			convex.update = update;
		},
	}),
}));

it("shows the message previews they chose at once, and changes nothing beside them", async () => {
	const { usePreferenceMutation } = await import("./use-preference-mutation");
	usePreferenceMutation();
	const set = vi.fn();
	const current = {
		notifications: { chat: false, enabled: true, reach: "more" },
		theme: "dark",
	};
	convex.update?.({ getQuery: () => current, setQuery: set } as never, {
		notificationChatPreviews: "none",
	});
	expect(set).toHaveBeenCalledWith(
		api.preferences.get,
		{},
		{
			...current,
			notifications: { ...current.notifications, chatPreviews: "none" },
		}
	);
});
