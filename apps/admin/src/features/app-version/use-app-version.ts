"use client";

import { api } from "@xolace/backend/api";
import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

export type AppVersionSettings = FunctionReturnType<
	typeof api.admin.appVersion.get
>;

/** `admin.appVersion.get`, skipped until Convex has the Clerk token. */
export function useAppVersionSettings(): AppVersionSettings | undefined {
	const { isAuthenticated } = useConvexAuth();
	return useQuery(api.admin.appVersion.get, isAuthenticated ? {} : "skip");
}
