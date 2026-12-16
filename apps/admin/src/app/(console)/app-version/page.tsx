import type { Metadata } from "next";

import { AppVersionScreen } from "@/features/app-version/app-version-screen";

export const metadata: Metadata = { title: "App version · Xolace Admin" };

export default function AppVersionPage() {
	return <AppVersionScreen />;
}
