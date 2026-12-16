import type { Metadata } from "next";

import { UserMemoryScreen } from "@/features/memory/user-memory-screen";

export const metadata: Metadata = { title: "User memory · Xolace Admin" };

export default function UserMemoryPage() {
	return <UserMemoryScreen />;
}
