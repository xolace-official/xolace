/** Who is signed in, for what outlives the screen that started it. Undefined until known. */
let signedIn: string | null | undefined;

export const noteSignedIn = (userId: string | null) => {
	signedIn = userId;
};

export const signedInNow = () => signedIn;

export const isStillSignedIn = (userId: string | null | undefined): boolean =>
	signedIn === undefined || signedIn === userId;
