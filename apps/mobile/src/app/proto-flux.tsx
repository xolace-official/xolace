// DEV ONLY: xolace://proto-flux, the Flux bench. Registered under __DEV__ in _layout.tsx.
// The bench is required only under __DEV__, so release bundles drop it and its imports.
import type { ComponentType } from "react";

const Bench: ComponentType | null = __DEV__
	? (
			require("@/components/xolace-face/volume/proto-bench") as typeof import("@/components/xolace-face/volume/proto-bench")
		).ProtoBench
	: null;

export default function ProtoFlux() {
	return Bench ? <Bench /> : null;
}
