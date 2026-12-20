import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import type { KitPageState } from "./kit-page-data";

type PageRead = FunctionReturnType<typeof api.kits.page.get>;

/** What the page draws from `kits.page.get`: loading until it answers, closed unless on the shelf. */
export function pageState(page: PageRead | undefined): KitPageState {
	if (page === undefined) {
		return { phase: "loading" };
	}
	if (page.kind === "shelf") {
		return { isMaker: page.isMaker, kit: page.kit, phase: "ready" };
	}
	return { phase: "closed" };
}
