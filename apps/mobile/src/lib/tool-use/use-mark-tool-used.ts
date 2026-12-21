import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { type Finished, finishes } from "./tool-use-model";
import { useToolInUse } from "./tool-use-store";

export type UsedSignal = FunctionArgs<
	typeof api.memory.tools.markUsed
>["signal"];

/**
 * Call at a content's finishing point: when a tool opened that content, marks the
 * tool used (once) with this signal. Nothing when no tool opened it; the server
 * does nothing with memory off.
 */
export function useMarkToolUsed(): (
	done: Finished,
	signal: UsedSignal
) => void {
	const markUsed = useMutation(api.memory.tools.markUsed);
	return (done, signal) => {
		const { inUse } = useToolInUse.getState();
		if (!finishes(inUse, done, Date.now())) {
			return;
		}
		useToolInUse.setState({ inUse: null });
		markUsed({
			signal,
			toolId: inUse.toolId as Id<"memory_items">,
		}).catch((error: unknown) => captureException(error));
	};
}
