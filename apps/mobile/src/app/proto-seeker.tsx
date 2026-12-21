// DEV ONLY, PROTOTYPE (#1290): xolace://proto-seeker?take=a|b|c, the seeker's side of a
// Xolacer chat (asking, waiting, the answer) on fake data. Registered under __DEV__ in
// _layout.tsx and required only under __DEV__, so release bundles drop it.
import type { ComponentType } from "react";

const Screen: ComponentType | null = __DEV__
	? (
			require("@/features/connect/seeker-proto/proto-seeker-screen") as typeof import("@/features/connect/seeker-proto/proto-seeker-screen")
		).ProtoSeekerScreen
	: null;

export default function ProtoSeeker() {
	return Screen ? <Screen /> : null;
}
