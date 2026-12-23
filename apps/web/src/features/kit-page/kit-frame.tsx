import { Nunito, Space_Grotesk } from "next/font/google";
import type { ReactNode } from "react";

import { KitFooter } from "./kit-footer";

// The faces `@xolace/ui/globals.css` reads, as admin loads them.
const nunito = Nunito({
	subsets: ["latin"],
	variable: "--font-nunito",
	weight: ["700", "800"],
});
const spaceGrotesk = Space_Grotesk({
	subsets: ["latin"],
	variable: "--font-space-grotesk",
});

/** What every kit page has around it, a closed one and a failed one too: the safety footer. */
export function KitFrame({
	children,
	report,
}: {
	children: ReactNode;
	/** The form that reports the kit, where there is one. */
	report?: ReactNode;
}) {
	return (
		<div
			className={`${nunito.variable} ${spaceGrotesk.variable} mx-auto flex min-h-svh w-full max-w-xl flex-col gap-10 px-5 py-10 font-sans`}
		>
			<main className="flex flex-1 flex-col gap-10">{children}</main>
			<KitFooter report={report} />
		</div>
	);
}
