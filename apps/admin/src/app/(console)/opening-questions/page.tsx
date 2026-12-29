import type { Metadata } from "next";

import { OpeningQuestionsScreen } from "@/features/opening-questions/opening-questions-screen";

export const metadata: Metadata = { title: "Opening questions · Xolace Admin" };

export default function OpeningQuestionsPage() {
	return <OpeningQuestionsScreen />;
}
