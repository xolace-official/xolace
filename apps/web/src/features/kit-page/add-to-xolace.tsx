"use client";

import { buttonVariants } from "@xolace/ui/components/button";
import { cn } from "@xolace/ui/lib/utils";
import { type MouseEvent, useState, useSyncExternalStore } from "react";

import {
	APP_STORE,
	androidLink,
	appLink,
	PLAY_STORE,
	playStore,
	shareLink,
} from "./add-links";
import { KIT_WEB } from "./copy";
import { type KitSource, trackKitPage } from "./kit-page-analytics";
import { browserPlatform, isIPad, type Platform } from "./platform";

/** How long iOS gets to open the app before the App Store. */
const APP_OPENS_WITHIN_MS = 1500;

/**
 * The app, or the App Store when no app takes the link, which iOS never says.
 * The page being hidden means the app opened. Safari's own alerts ("Open in
 * Xolace?", or "address is invalid" with no app) only take the focus, so the
 * wait starts again once the reader has answered one.
 */
function openAppOrStore(app: string) {
	const done = new AbortController();
	const { signal } = done;
	let timer: ReturnType<typeof setTimeout>;
	const pause = () => clearTimeout(timer);
	const wait = () => {
		pause();
		timer = setTimeout(() => {
			done.abort();
			window.location.href = APP_STORE;
		}, APP_OPENS_WITHIN_MS);
	};
	const opened = () => {
		pause();
		done.abort();
	};
	window.addEventListener("blur", pause, { signal });
	window.addEventListener("focus", wait, { signal });
	document.addEventListener("visibilitychange", opened, { signal });
	window.addEventListener("pagehide", opened, { signal });
	wait();
	window.location.href = app;
}

/**
 * Puts the kit's link on the clipboard, for the app's Paste button after an App
 * Store install, which carries nothing over. Safari allows it only inside the
 * tap; an app's built-in browser may refuse, and then nothing says it copied.
 */
async function copyLink(shareId: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(shareLink(shareId));
		return true;
	} catch {
		return false;
	}
}

const never = () => () => undefined;

/**
 * "Add to Xolace": the app, or its store. Nothing is added from the web. On a
 * computer, which has no Xolace to open, both stores and a word on where to go.
 * A build from before kits opens the link on "not found", so its store sits
 * underneath; that tap isn't counted, being no try at adding.
 */
export function AddToXolace({
	kitSource,
	serverPlatform,
	shareId,
}: {
	kitSource: KitSource;
	/** What the request said, until the browser can tell an iPad from a Mac. */
	serverPlatform: Platform;
	shareId: string;
}) {
	const platform = useSyncExternalStore(
		never,
		browserPlatform,
		() => serverPlatform
	);
	const [copied, setCopied] = useState(false);
	const tapped = () =>
		trackKitPage("kit_add_tapped", { kit_source: kitSource, platform });
	if (platform === "desktop") {
		return (
			<div className="flex flex-col items-center gap-3">
				<div className="flex flex-wrap justify-center gap-3">
					<a
						className={buttonVariants()}
						href={APP_STORE}
						onClick={tapped}
						rel="noopener"
					>
						{KIT_WEB.add.stores.ios}
					</a>
					<a
						className={buttonVariants()}
						href={playStore(shareId)}
						onClick={tapped}
						rel="noopener"
					>
						{KIT_WEB.add.stores.android}
					</a>
				</div>
				<p className="type-small text-ink-muted">{KIT_WEB.add.desktop}</p>
			</div>
		);
	}
	const ios = platform === "ios";
	const onClick = async (event: MouseEvent) => {
		tapped();
		if (ios) {
			event.preventDefault();
			// Before the app's address: leaving the page ends the tap.
			// The app offers Paste on an iPhone only.
			const copying = isIPad() ? false : copyLink(shareId);
			openAppOrStore(appLink(shareId));
			setCopied(await copying);
		}
	};
	return (
		<div className="flex flex-col items-center gap-3">
			<a
				className={buttonVariants({ size: "lg" })}
				href={ios ? APP_STORE : androidLink(shareId)}
				onClick={onClick}
			>
				{KIT_WEB.add.button}
			</a>
			{ios ? (
				<p aria-live="polite" className="type-small text-center text-ink-muted">
					{copied ? KIT_WEB.add.copied : KIT_WEB.add.tapAgain}
				</p>
			) : null}
			<a
				className={cn(buttonVariants({ size: "sm", variant: "link" }))}
				href={ios ? APP_STORE : PLAY_STORE}
				rel="noopener"
			>
				{KIT_WEB.add.update}
			</a>
		</div>
	);
}
