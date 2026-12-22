import { Layers } from "lucide-react";
import type { ReactNode } from "react";

/** A page with no kit to show: closed, shared by link only, or one that didn't load. */
export function KitNotice({
	children,
	title,
}: {
	children?: ReactNode;
	title: string;
}) {
	return (
		<div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
			<div className="flex size-20 items-center justify-center rounded-xl bg-lavender-soft text-lavender-text">
				<Layers aria-hidden className="size-8" />
			</div>
			<h1 className="type-h1 text-balance">{title}</h1>
			{children}
		</div>
	);
}
