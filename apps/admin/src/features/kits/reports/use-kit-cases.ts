"use client";

import { api } from "@xolace/backend/api";
import { useConvexAuth, useQuery } from "convex/react";

/** The open cases, for Reports and Overview's count. */
export function useKitCases() {
	const { isAuthenticated } = useConvexAuth();
	return useQuery(
		api.admin.kitReports.listCases,
		isAuthenticated ? {} : "skip"
	);
}
