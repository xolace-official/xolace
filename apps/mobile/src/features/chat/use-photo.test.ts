/** A chat photo that wouldn't load, on the real connection model: when it gets another try. */
import { act, createElement } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import {
	CONNECTION_GRACE_MS,
	createConnectionModel,
} from "@/lib/connection/connection-model";
import { ConnectionContext } from "@/lib/connection/use-connection";
import { renderTree } from "@/lib/test/mount-hook";
import { usePhoto } from "./use-photo";

const PHOTO = "https://example.com/river.png";

function open() {
	const connection = createConnectionModel({
		foreground: true,
		internet: "online",
		socketConnected: true,
	});
	let photo: ReturnType<typeof usePhoto> | undefined;
	const Probe = () => {
		photo = usePhoto(PHOTO);
		return null;
	};
	renderTree(
		createElement(
			ConnectionContext,
			{ value: connection },
			createElement(Probe)
		)
	);
	return {
		connect: (connected: boolean) =>
			act(() => connection.send({ connected, type: "socket" })),
		fails: () => act(() => photo?.onError()),
		loads: () => act(() => photo?.onLoad()),
		shown: () => photo?.shown,
	};
}
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
	vi.useFakeTimers();
	return () => vi.useRealTimers();
});

it.each([
	["a short", CONNECTION_GRACE_MS - 1000],
	["a long", CONNECTION_GRACE_MS + 1000],
])("tries again after %s loss of the connection", (_, ms) => {
	const photo = open();
	photo.connect(false);
	pass(ms);
	photo.fails();
	expect(photo.shown()).toBeUndefined();
	photo.connect(true);
	expect(photo.shown()).toBe(PHOTO);
});

it("keeps one that loaded on a second try when the connection goes again", () => {
	const photo = open();
	photo.connect(false);
	pass(CONNECTION_GRACE_MS);
	photo.fails();
	photo.connect(true);
	photo.loads();
	photo.connect(false);
	pass(CONNECTION_GRACE_MS);
	expect(photo.shown()).toBe(PHOTO);
});

it("leaves a broken one alone while the connection holds", () => {
	const photo = open();
	photo.fails();
	pass(60_000);
	expect(photo.shown()).toBeUndefined();
});
