import type { ReactNode } from "react";

/** A titled region of the credits view, named by its heading. */
export function Section({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	const id = `credits-${title.toLowerCase().replaceAll(" ", "-")}`;
	return (
		<section aria-labelledby={id} className="flex flex-col gap-3">
			<h2 className="type-h3 text-ink" id={id}>
				{title}
			</h2>
			{children}
		</section>
	);
}
