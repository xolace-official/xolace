"use client";

import { Spinner } from "@xolace/ui/components/spinner";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { useAudio } from "@/features/audio/audio-provider";
import { useLibrary } from "@/features/library/library-provider";

/**
 * Pages that read neither list. The lists also go away while a sign-in can't be refreshed, and
 * holding one of these back then would lose what is being written in it, and log a second visit to
 * a chat report.
 */
const READS_NEITHER = /^\/(announcements|chat-reports)(\/|$)/;

/**
 * Holds a screen back until the Library and Audio lists have arrived, so an editor
 * route never shows "not found" for an item that's still loading. The shell around
 * it renders straight away.
 */
export function StoresReady({ children }: { children: ReactNode }) {
	const library = useLibrary();
	const audio = useAudio();
	const path = usePathname();
	const isReady = library.meta.ready && audio.meta.ready;
	if (!(isReady || READS_NEITHER.test(path))) {
		return (
			<div
				aria-live="polite"
				className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
			>
				<Spinner />
				Loading content…
			</div>
		);
	}
	return children;
}
