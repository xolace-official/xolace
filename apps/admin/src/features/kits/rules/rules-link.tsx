import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

/** The review rules, in a tab of their own: a review half done stays open. */
export function RulesLink({
	children,
	version,
}: {
	children: ReactNode;
	version: string;
}) {
	return (
		<Link
			className="underline underline-offset-4"
			href={`/kits/rules?version=${encodeURIComponent(version)}` as Route}
			target="_blank"
		>
			{children}
		</Link>
	);
}
