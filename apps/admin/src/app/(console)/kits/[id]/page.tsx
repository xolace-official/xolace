import type { Metadata } from "next";

import { KitScreen } from "@/features/kits/all/kit-screen";

export const metadata: Metadata = { title: "Kit · Xolace Admin" };

export default async function KitPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	return <KitScreen id={id} />;
}
