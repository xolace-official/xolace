import { expect, it } from "vitest";
import { logOutBody } from "./account-model";

it("says that everything stays only when nothing is lost", () => {
	expect(logOutBody({ otherWords: false, unsent: 0 })).toBe(
		"Everything stays in your account. Reminders stop on this phone until you sign back in."
	);
	expect(logOutBody({ otherWords: true, unsent: 0 })).toBe(
		"Some of what you wrote in chat is only on this phone. Signing out deletes it. Reminders stop on this phone until you sign back in."
	);
});

it("counts the messages that haven't sent", () => {
	expect(logOutBody({ otherWords: false, unsent: 1 })).toBe(
		"1 message hasn't sent yet. Signing out deletes it. Reminders stop on this phone until you sign back in."
	);
	expect(logOutBody({ otherWords: true, unsent: 2 })).toBe(
		"2 messages haven't sent yet. Signing out deletes them. Reminders stop on this phone until you sign back in."
	);
});
