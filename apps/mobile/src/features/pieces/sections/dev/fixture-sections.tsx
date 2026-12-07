import { type ReactNode, useState } from "react";
import type { Reach } from "@/lib/connection/connection-model";
import type { PlanSections } from "../../words-model";
import { type Sections, SectionsProvider } from "../sections-data";
import {
	addPart,
	type SheetPlan,
	sheetProblem,
	toSheet,
} from "../sections-model";
import { NO_HINT, type ToldStyles } from "../style-model";
import { PLAN_INSTRUMENTAL, PLAN_SUNG } from "./fixtures";

const ignore = () => undefined;

/**
 * The Sections sheet on fixtures: the edits act on the fixture, Draft
 * drafts the fixture plan, and nothing reaches the backend or the composer.
 */
export function FixtureSections({
	plan = null,
	sung = true,
	description,
	notice = null,
	drafting = false,
	reach = "reachable",
	children,
}: {
	plan?: PlanSections | null;
	sung?: boolean;
	description: string;
	notice?: string | null;
	drafting?: boolean;
	reach?: Reach;
	children: ReactNode;
}) {
	const [sheet, setSheet] = useState<SheetPlan | null>(() =>
		plan ? toSheet(plan) : null
	);
	const [added, setAdded] = useState(0);
	const [hint, setHint] = useState(NO_HINT);
	const [told, setTold] = useState<ToldStyles>(new Map());
	const actions: Sections["actions"] = {
		addPart: () => {
			setAdded((n) => n + 1);
			setSheet((s) => s && addPart(s, `added-${added}`));
		},
		clear: () => setSheet(null),
		close: ignore,
		closeCare: ignore,
		closeHint: () => setHint((h) => ({ ...h, open: false })),
		draft: () => {
			setSheet(toSheet(sung ? PLAN_SUNG : PLAN_INSTRUMENTAL));
			return Promise.resolve();
		},
		edit: (change) => setSheet((s) => s && change(s)),
		keep: ignore,
		showHint: (partName) => setHint({ open: true, partName }),
		tellStyle: (key, text) => setTold((t) => new Map(t).set(key, text)),
		typeStyle: ignore,
	};
	return (
		<SectionsProvider
			value={{
				actions,
				state: {
					care: false,
					description,
					drafting,
					hint,
					lengthS: sung ? 120 : 60,
					notice: (sheet && sheetProblem(sheet, sung)) ?? notice,
					reach,
					sheet,
					sung,
					told,
				},
			}}
		>
			{children}
		</SectionsProvider>
	);
}
