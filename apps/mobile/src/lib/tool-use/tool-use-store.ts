import { create } from "zustand";
import type { ToolInUse } from "./tool-use-model";

/**
 * The tool whose content is open right now, if a tool opened it. In memory only:
 * a finish after the app restarts marks nothing, which is the safe side.
 */
export const useToolInUse = create<{ inUse: ToolInUse | null }>(() => ({
	inUse: null,
}));

/** A tool opened its content: its finish may mark it used. */
export function openedFromTool(inUse: Omit<ToolInUse, "at">) {
	useToolInUse.setState({ inUse: { ...inUse, at: Date.now() } });
}
