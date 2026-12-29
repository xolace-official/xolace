import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useNeedsConnection } from "@/lib/connection/use-needs-connection";
import { HOUR_MS, MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { isOn, type Off, offOf } from "../chat-model";
import { useServerNow } from "../use-server-now";
import { type Footer, footerOf, offline, type Page } from "./ask-model";

export type ReadPage =
	| { phase: "loading" }
	| Off
	/** Unpublished, blocked by either, or never a Xolacer: it never says which. */
	| { phase: "gone" }
	| { footer: Footer; needs?: string; page: Page; phase: "ready" };

/** A Xolacer, and whether they can be asked now, as the server has it. */
export function useReadPage(profileId: Page["xolacerProfileId"]): ReadPage {
	const status = useQuery(api.chat.reads.status, {});
	const off = offOf(status);
	const minute = useQueryNow(MINUTE_MS);
	const now = useServerNow(MINUTE_MS);
	const page = useStableQuery(
		api.xolacers.roster.profile,
		isOn(status) ? { now: minute, xolacerProfileId: profileId } : "skip"
	);
	const age = useStableQuery(api.age.declarations.status, {
		now: useQueryNow(HOUR_MS),
	})?.status;
	const needs = useNeedsConnection();
	if (off) {
		return off;
	}
	if (!page) {
		return { phase: page === null ? "gone" : "loading" };
	}
	const footer = footerOf(page, {
		minor: age === "13_17" || age === "under_13",
		now,
	});
	return {
		footer: needs ? offline(footer) : footer,
		needs,
		page,
		phase: "ready",
	};
}
