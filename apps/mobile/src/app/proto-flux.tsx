// PROTOTYPE (proto/flux-volume): xolace://proto-flux, dev clients only. ?bench=1 for the bench.
import { useLocalSearchParams } from "expo-router";
import { ProtoBench } from "@/components/xolace-face/volume/proto-bench";
import { ProtoFluxScreen } from "@/components/xolace-face/volume/proto-screen";

export default function ProtoFlux() {
	const { bench } = useLocalSearchParams<{ bench?: string }>();
	return bench ? <ProtoBench /> : <ProtoFluxScreen />;
}
