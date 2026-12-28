"use client";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@xolace/ui/components/alert-dialog";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** The page a plain click on this would open in this tab, if it is one of ours. */
function pageOpenedBy(event: MouseEvent): Route | null {
	const link =
		event.target instanceof Element ? event.target.closest("a") : null;
	const isPlain =
		event.button === 0 &&
		!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
	return link &&
		isPlain &&
		link.target !== "_blank" &&
		link.origin === window.location.origin
		? (`${link.pathname}${link.search}${link.hash}` as Route)
		: null;
}

/**
 * Asks before what was typed is lost: by a link, the back button, or the tab closing (in the
 * browser's own words). Next has no way to hold a navigation, so a link is caught before Next
 * sees the click, and the back button by the browser's Navigation API, where it has one.
 */
export function LeaveGuard({ active }: { active: boolean }) {
	const router = useRouter();
	const [leave, setLeave] = useState<(() => void) | null>(null);

	// biome-ignore lint/plugin/no-unreasoned-effect: listens to the page being left, which only the browser tells
	useEffect(() => {
		if (!active) {
			return;
		}
		let isLeaving = false;
		const onClick = (event: MouseEvent) => {
			const page = pageOpenedBy(event);
			if (page) {
				event.preventDefault();
				event.stopPropagation();
				setLeave(() => () => router.push(page));
			}
		};
		const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
		const onNavigate = (event: NavigateEvent) => {
			if (event.navigationType !== "traverse" || !event.cancelable) {
				return;
			}
			if (!isLeaving) {
				const { key } = event.destination;
				event.preventDefault();
				setLeave(() => () => {
					isLeaving = true;
					window.navigation.traverseTo(key);
				});
			}
		};
		const { navigation } = window as Partial<Pick<Window, "navigation">>;
		document.addEventListener("click", onClick, true);
		window.addEventListener("beforeunload", onUnload);
		navigation?.addEventListener("navigate", onNavigate);
		return () => {
			document.removeEventListener("click", onClick, true);
			window.removeEventListener("beforeunload", onUnload);
			navigation?.removeEventListener("navigate", onNavigate);
		};
	}, [active, router]);

	return (
		<AlertDialog
			onOpenChange={(open) => (open ? null : setLeave(null))}
			open={leave !== null}
		>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Leave without publishing?</AlertDialogTitle>
					<AlertDialogDescription>
						What you wrote will be lost.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep editing</AlertDialogCancel>
					<AlertDialogAction
						onClick={() => {
							leave?.();
							setLeave(null);
						}}
						variant="destructive"
					>
						Leave
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
