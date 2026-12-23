import { Spinner } from "@xolace/ui/components/spinner";
import type { ReactNode } from "react";

/** A kits screen while its query loads. */
export function Reading({ children }: { children: ReactNode }) {
	return (
		<div
			aria-live="polite"
			className="flex min-h-64 items-center justify-center gap-3 text-muted-foreground"
		>
			<Spinner />
			{children}
		</div>
	);
}
