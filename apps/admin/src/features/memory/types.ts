import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";

/** One user's memory as the admin memory view returns it (#1085). */
export type UserMemory = NonNullable<
	FunctionReturnType<typeof api.admin.memoryView.viewUserMemory>
>;

export type MemoryItemVersion =
	UserMemory["chains"][number]["versions"][number];
