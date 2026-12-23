import type { Metadata } from "next";

import { RulesScreen } from "@/features/kits/rules/rules-screen";
import rules from "../../../../../../../docs/support-kits/review-rules.md";

export const metadata: Metadata = { title: "Kit review rules · Xolace Admin" };

export default async function KitRulesPage({
	searchParams,
}: PageProps<"/kits/rules">) {
	const { version } = await searchParams;
	return (
		<RulesScreen
			asked={typeof version === "string" ? version : undefined}
			markdown={rules}
		/>
	);
}
