// DEV ONLY, PROTOTYPE (#1271): xolace://proto-thread?variant=imessage|signal|calm, the
// Chat v1 thread feel on fake data. Registered under __DEV__ in _layout.tsx and required
// only under __DEV__, so release bundles drop it.
import type { ComponentType } from "react";

const Screen: ComponentType | null = __DEV__
	? (
			require("@/features/connect/thread/proto/proto-thread-screen") as typeof import("@/features/connect/thread/proto/proto-thread-screen")
		).ProtoThreadScreen
	: null;

export default function ProtoThread() {
	return Screen ? <Screen /> : null;
}
