export type ClientGrantScope = {
	readonly userId: string;
	readonly clientId: string;
};

export type AuthorizedClient = {
	readonly clientId: string;
	readonly name: string | null;
	readonly website: string | null;
	readonly registration: "cimd" | "dcr";
	readonly scopes: readonly string[];
	readonly connections: { readonly id: string; readonly name: string }[];
	readonly authorizedAt: Date;
	readonly lastUsedAt: Date | null;
};

export type ClientNotFound = {
	readonly ok: false;
	readonly error: "client-not-found";
};
