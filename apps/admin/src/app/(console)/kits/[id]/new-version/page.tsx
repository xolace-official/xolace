import type { Metadata } from "next";

import { NewVersionScreen } from "@/features/kits/entry/new-version-screen";

export const metadata: Metadata = { title: "New version · Xolace Admin" };

export default async function NewVersionPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return <NewVersionScreen id={id} />;
}
