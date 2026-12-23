import { LifeBuoy } from "lucide-react";
import type { ReactNode } from "react";

import { KIT_WEB } from "./copy";

/** IASP's worldwide directory of crisis centres, which the app falls back to as well. */
const CRISIS_DIRECTORY = "https://www.iasp.info/crisis-centres-helplines/";
/** The published address for asking Xolace to take a kit down. */
const TAKEDOWN_EMAIL = "support@xolaceinc.com";
const TAKEDOWN_LINK = `mailto:${TAKEDOWN_EMAIL}?subject=${encodeURIComponent(KIT_WEB.footer.reportSubject)}`;

/**
 * On every kit page: how to report it, then the fixed safety footer. The form
 * (#1247) needs a kit to report, so a closed page has only the address.
 */
export function KitFooter({ report }: { report?: ReactNode }) {
	return (
		<footer className="type-small flex flex-col gap-4 text-ink-muted">
			{report}
			<p>
				{report ? KIT_WEB.footer.reportForm : KIT_WEB.footer.report}{" "}
				<a className="text-lavender-text underline" href={TAKEDOWN_LINK}>
					{TAKEDOWN_EMAIL}
				</a>
			</p>
			<div className="flex flex-col gap-2 border-line border-t-2 pt-4">
				<p>{KIT_WEB.footer.disclaimer}</p>
				<a
					className="flex w-fit items-center gap-1.5 font-semibold text-coral-text"
					href={CRISIS_DIRECTORY}
				>
					<LifeBuoy aria-hidden className="size-4" />
					{KIT_WEB.footer.crisis}
				</a>
			</div>
		</footer>
	);
}
