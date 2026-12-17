// Signs a Clerk test address in with Clerk's fixed code and returns the new session's
// id. The address signs up on first use: the dev instance requires a password at sign-up,
// so the caller passes a random one that is never stored or used again (every later
// sign-in is by code). Takes the slices of Clerk's SignInFuture / SignUpFuture it needs,
// so tests run it on fakes.

import { CLERK_TEST_CODE } from "./e2e-access";

type Attempt = Promise<{ error: unknown }>;

export interface EmailCodeSignIn {
	readonly createdSessionId: string | null;
	emailCode: {
		sendCode: (params: { emailAddress: string }) => Attempt;
		verifyCode: (params: { code: string }) => Attempt;
	};
	readonly status: string | null;
}

export interface EmailCodeSignUp {
	readonly createdSessionId: string | null;
	password: (params: { emailAddress: string; password: string }) => Attempt;
	readonly status: string | null;
	verifications: {
		sendEmailCode: () => Attempt;
		verifyEmailCode: (params: { code: string }) => Attempt;
	};
}

export interface EmailCodeDeps {
	/** Called only when the address has no Clerk user yet. */
	newPassword: () => string;
	signIn: EmailCodeSignIn;
	signUp: EmailCodeSignUp;
}

const NOT_FOUND = "form_identifier_not_found";

/** Clerk error codes from either error shape (`errors[].code` or `code`). */
function errorCodes(error: unknown): string[] {
	if (typeof error !== "object" || error === null) {
		return [];
	}
	const codes: string[] = [];
	if ("code" in error && typeof error.code === "string") {
		codes.push(error.code);
	}
	if ("errors" in error && Array.isArray(error.errors)) {
		for (const item of error.errors) {
			if (typeof item === "object" && item && typeof item.code === "string") {
				codes.push(item.code);
			}
		}
	}
	return codes;
}

function asError(step: string, error: unknown): Error {
	if (error instanceof Error) {
		return new Error(`${step}: ${error.message}`, { cause: error });
	}
	return new Error(`${step}: ${String(error)}`);
}

function sessionOf(
	who: "Sign-in" | "Sign-up",
	flow: { createdSessionId: string | null; status: string | null }
): string {
	if (flow.status !== "complete" || !flow.createdSessionId) {
		throw new Error(`${who} stopped at "${flow.status ?? "none"}"`);
	}
	return flow.createdSessionId;
}

async function signUpSession(
	email: string,
	{ signUp, newPassword }: EmailCodeDeps
): Promise<string> {
	const created = await signUp.password({
		emailAddress: email,
		password: newPassword(),
	});
	if (created.error) {
		throw asError("Sign-up", created.error);
	}
	const sent = await signUp.verifications.sendEmailCode();
	if (sent.error) {
		throw asError("Sending the sign-up code", sent.error);
	}
	const verified = await signUp.verifications.verifyEmailCode({
		code: CLERK_TEST_CODE,
	});
	if (verified.error) {
		throw asError("Verifying the sign-up code", verified.error);
	}
	return sessionOf("Sign-up", signUp);
}

export async function emailCodeSession(
	email: string,
	deps: EmailCodeDeps
): Promise<string> {
	const { signIn } = deps;
	const sent = await signIn.emailCode.sendCode({ emailAddress: email });
	if (sent.error) {
		if (errorCodes(sent.error).includes(NOT_FOUND)) {
			return signUpSession(email, deps);
		}
		throw asError("Sending the sign-in code", sent.error);
	}
	const verified = await signIn.emailCode.verifyCode({ code: CLERK_TEST_CODE });
	if (verified.error) {
		throw asError("Verifying the sign-in code", verified.error);
	}
	return sessionOf("Sign-in", signIn);
}
