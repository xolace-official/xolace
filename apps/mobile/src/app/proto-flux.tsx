// PROTOTYPE (proto/flux-volume): xolace://proto-flux, dev clients only. ?bench=1 for the bench.
// The screens are required only under __DEV__, so release bundles drop them and their imports.
import { useLocalSearchParams } from "expo-router";
import type { ComponentType } from "react";

type Screens = { bench: ComponentType; proto: ComponentType };
const screens: Screens | null = __DEV__
	? {
			bench: (
				require("@/components/xolace-face/volume/proto-bench") as typeof import("@/components/xolace-face/volume/proto-bench")
			).ProtoBench,
			proto: (
				require("@/components/xolace-face/volume/proto-screen") as typeof import("@/components/xolace-face/volume/proto-screen")
			).ProtoFluxScreen,
		}
	: null;

export default function ProtoFlux() {
	const { bench } = useLocalSearchParams<{ bench?: string }>();
	if (!screens) {
		return null;
	}
	const Screen = bench ? screens.bench : screens.proto;
	return <Screen />;
}
