import type { Metadata } from "next";

import { MakeScreen } from "@/features/make/make-screen";

export const metadata: Metadata = { title: "Make · Xolace Admin" };

export default function MakePage() {
	return <MakeScreen />;
}
