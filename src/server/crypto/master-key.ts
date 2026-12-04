import { randomBytes, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { readOrCreateSecretFile } from "./secret-file.ts";

const keyLength = 32;

export function loadMasterKeys(
	dataDir: string,
	env: {
		DBVISION_MASTER_KEY?: string;
		DBVISION_PREVIOUS_MASTER_KEY?: string;
	},
) {
	const previous =
		env.DBVISION_PREVIOUS_MASTER_KEY === undefined
			? undefined
			: decodedKey(
					env.DBVISION_PREVIOUS_MASTER_KEY,
					"DBVISION_PREVIOUS_MASTER_KEY",
				);
	const current = loadCurrentKey(dataDir, env.DBVISION_MASTER_KEY);
	if (previous && timingSafeEqual(current, previous)) {
		throw new Error(
			"DBVISION_PREVIOUS_MASTER_KEY must differ from DBVISION_MASTER_KEY.",
		);
	}
	return { current, previous };
}

/**
 * Returns the key that encrypts stored secrets (ADR-0009): `envKey` when set,
 * otherwise `<dataDir>/master-key`, generated (mode 0600) on first start.
 * Losing the key makes every stored secret unreadable.
 */
function loadCurrentKey(dataDir: string, envKey?: string) {
	if (envKey) return decodedKey(envKey, "DBVISION_MASTER_KEY");
	const file = join(dataDir, "master-key");
	const key = decodedKey(
		readOrCreateSecretFile(file, () =>
			randomBytes(keyLength).toString("base64"),
		),
		file,
	);
	console.warn(
		`The master key is stored in ${file}, so a backup of the data directory holds the key next to the secrets it encrypts. Set DBVISION_MASTER_KEY to keep it elsewhere.`,
	);
	return key;
}

function decodedKey(value: string, source: string) {
	const encoded = value.trim();
	const key = Buffer.from(encoded, "base64");
	// The round trip rejects text that is not canonical base64, which Buffer.from would silently skip.
	if (key.length !== keyLength || key.toString("base64") !== encoded) {
		throw new Error(
			`${source} must be the base64 encoding of ${keyLength} bytes. Generate one with \`openssl rand -base64 32\`.`,
		);
	}
	return key;
}
