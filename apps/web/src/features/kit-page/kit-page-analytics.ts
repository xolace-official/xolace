"use client";
// varlock fills in ENV's public values only in files marked as the browser's.

import type { CaptureResult, PostHogConfig } from "posthog-js";

import { ENV } from "@/env";
import type { Platform } from "./platform";

/** A shelf kit was reviewed; a link-only kit wasn't. */
export type KitSource = "shelf" | "link_only";

/**
 * What a kit's public page tells PostHog (#1223): two events, with no cookie, no
 * person and nothing sent on its own. Events: `docs/analytics/kits.md`.
 *
 * Never sent: the share id, the page's address, where the visitor came from, or
 * a word of the kit. PostHog adds the address and referrer to every event by
 * itself, so `onlyAllowed` rebuilds each one from the lists below.
 */
interface KitPageEvent {
	kit_source: KitSource;
	platform: Platform;
}
type EventName = "kit_page_viewed" | "kit_add_tapped";

const EVENTS: ReadonlySet<string> = new Set<EventName>([
	"kit_page_viewed",
	"kit_add_tapped",
]);
/** A record, so a key added to the type and not here fails to compile. */
const KIT_PAGE_EVENT_KEYS = {
	kit_source: true,
	platform: true,
} as const satisfies Record<keyof KitPageEvent, true>;
/** What PostHog needs to take an event, and to keep it off any person. */
const POSTHOG_KEYS = [
	"$insert_id",
	"$lib",
	"$lib_version",
	"$process_person_profile",
	"$time",
	"distinct_id",
	"token",
] as const;

const SENDABLE: ReadonlySet<string> = new Set(["string", "number", "boolean"]);

export function onlyAllowed(
	result: CaptureResult | null
): CaptureResult | null {
	if (!(result && EVENTS.has(result.event))) {
		return null;
	}
	const properties: CaptureResult["properties"] = {};
	for (const key of [...Object.keys(KIT_PAGE_EVENT_KEYS), ...POSTHOG_KEYS]) {
		const value: unknown = result.properties[key];
		if (SENDABLE.has(typeof value)) {
			properties[key] = value;
		}
	}
	return {
		event: result.event,
		properties,
		timestamp: result.timestamp,
		uuid: result.uuid,
	};
}

const CONFIG = {
	advanced_disable_flags: true,
	autocapture: false,
	before_send: onlyAllowed,
	capture_exceptions: false,
	capture_pageleave: false,
	capture_pageview: false,
	capture_performance: false,
	disable_session_recording: true,
	disable_surveys: true,
	persistence: "memory",
	person_profiles: "never",
} as const satisfies Partial<PostHogConfig>;

/** The build with no replay, surveys or scripts of its own to fetch; loaded once, on first use. */
async function load() {
	const token = ENV.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
	const host = ENV.NEXT_PUBLIC_POSTHOG_HOST;
	if (!(token && host)) {
		return null;
	}
	const { default: posthog } = await import(
		"posthog-js/dist/module.slim.no-external"
	);
	posthog.init(token, { ...CONFIG, api_host: host });
	return posthog;
}
let loading: ReturnType<typeof load> | undefined;

async function send(event: EventName, properties: KitPageEvent) {
	loading ??= load();
	const posthog = await loading;
	// A tap leaves the page: a beacon outlives it.
	posthog?.capture(event, properties, {
		send_instantly: true,
		transport: "sendBeacon",
	});
}

/** A failed capture never reaches the page; the log says nothing of the kit. */
export function trackKitPage(event: EventName, properties: KitPageEvent): void {
	send(event, properties).catch(() => {
		console.error(`PostHog didn't take ${event}`);
	});
}
