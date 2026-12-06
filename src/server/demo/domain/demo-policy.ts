/**
 * The public demo (ADR-0019). Every visitor signs in with the same published account, so a
 * demo instance only reads the one seeded connection: nothing a visitor does may change
 * stored state, reach another host, open a provider key or outlive the next reset.
 */

/** Reads `DBVISION_DEMO_MODE`. Any value other than `true`, `false` or unset stops startup. */
export function demoModeFrom(value: string | undefined): boolean {
	if (value === undefined || value === "false") return false;
	if (value === "true") return true;
	// A typo must not start a full instance where the operator expected a demo.
	throw new Error("DBVISION_DEMO_MODE must be true or false.");
}

/**
 * Every API route a demo answers. Anything else under `/api` is refused, so a route added
 * later stays closed on a demo until it is listed here.
 */
const demoRoutes = [
	"GET /api/health",
	"GET /api/capabilities",
	"GET /api/sign-up",
	"POST /api/auth/sign-in/email",
	"GET /api/auth/get-session",
	"POST /api/auth/sign-out",
	"GET /api/engines",
	"GET /api/connections",
	"GET /api/connections/:id",
	"GET /api/connections/:id/structure",
	"GET /api/connections/:id/tables/:schema/:table",
	"GET /api/connections/:id/diagram",
	"GET /api/connections/:id/completions",
	"POST /api/connections/:id/rows",
	"POST /api/connections/:id/query",
].map((route) => {
	const [method, path = ""] = route.split(" ");
	// A parameter is one path segment, as the router matches it.
	return { method, path: new RegExp(`^${path.replace(/:\w+/g, "[^/]+")}$`) };
});

/** `path` is the request path as the router sees it, without the query string. */
export function isDemoRoute(method: string, path: string): boolean {
	return demoRoutes.some(
		(route) => route.method === method && route.path.test(path),
	);
}

/** The Better Auth endpoints behind the three auth routes above, as Better Auth names them. */
export const demoAuthPaths: ReadonlySet<string> = new Set([
	"/sign-in/email",
	"/get-session",
	"/sign-out",
]);

export const demoLimits = {
	/** Rows of one SQL result or one page of a table. */
	maxRows: 100,
	queryTimeoutMs: 2000,
	/** SQL statements running at once, for all visitors together. */
	concurrentQueries: 4,
	/** Bytes of any request body, which bounds a SQL statement and a sign-in alike. */
	maxBodyBytes: 32 * 1024,
} as const;

/** What a demo turns off. */
export type RestrictedFeature =
	| "connection-changes"
	| "connection-tests"
	| "structure-refresh"
	| "ai"
	| "mcp"
	| "sql-history";

/**
 * A use case that a demo turns off ran on a demo. The route allowlist refuses these requests
 * first, so this is a defect in the allowlist, not an outcome a caller handles: it is thrown.
 */
export class UnavailableInDemoError extends Error {
	override readonly name = "UnavailableInDemoError";
	readonly feature: RestrictedFeature;

	constructor(feature: RestrictedFeature) {
		super(`${feature} is unavailable in demo mode.`);
		this.feature = feature;
	}
}

/**
 * Called first by every use case a demo turns off, before the use case reads or writes
 * anything, opens a secret, or reaches a database or a provider. It returns on a regular
 * instance and throws `UnavailableInDemoError` on a demo.
 */
export type RequireFeature = (feature: RestrictedFeature) => void;

export const everyFeature: RequireFeature = () => {};

export const demoFeatures: RequireFeature = (feature) => {
	throw new UnavailableInDemoError(feature);
};

/** What the metadata database of a demo holds when the instance starts. */
export interface DemoSeed {
	readonly accounts: number;
	readonly hasEmailPasswordAccount: boolean;
	readonly connections: readonly {
		readonly engine: string;
		readonly host: string | null;
		readonly port: number | null;
		readonly database: string | null;
		readonly user: string | null;
	}[];
}

/** The only target a demo reaches: the sample database of its own stack, as a read-only role. */
const seededConnection = {
	engine: "postgres",
	host: "postgres",
	port: 5432,
	database: "shop",
	user: "dbvision_reader",
} as const;

/**
 * What stops a demo from starting, or undefined. Visitors cannot create an account or a
 * connection, so a database that is not the prepared seed is a deployment mistake.
 */
export function demoStartupProblem(
	seed: DemoSeed,
	allowSignUp: boolean,
): string | undefined {
	if (allowSignUp)
		return "DBVISION_ALLOW_SIGNUP cannot be true in demo mode: the demo has one seeded account.";
	if (seed.accounts !== 1)
		return `Demo mode needs exactly one seeded account, found ${seed.accounts}.`;
	if (!seed.hasEmailPasswordAccount)
		return "Demo mode needs a seeded email and password account.";
	const [connection, ...others] = seed.connections;
	if (!connection || others.length > 0)
		return `Demo mode needs exactly one seeded connection, found ${seed.connections.length}.`;
	const { engine, host, port, database, user } = seededConnection;
	if (
		connection.engine !== engine ||
		connection.host !== host ||
		connection.port !== port ||
		connection.database !== database ||
		connection.user !== user
	)
		return `Demo mode needs the seeded connection to reach ${engine}://${user}@${host}:${port}/${database}.`;
}
