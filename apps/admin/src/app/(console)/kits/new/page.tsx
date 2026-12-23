import type { Metadata } from "next";

import { NewKitScreen } from "@/features/kits/entry/new-kit-screen";

export const metadata: Metadata = { title: "New kit · Xolace Admin" };

export default function NewKitPage() {
	return <NewKitScreen />;
}
