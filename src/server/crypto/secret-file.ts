import { readFileSync, writeFileSync } from "node:fs";

/**
 * Returns the content of `file`. On first start, when the file does not exist,
 * writes `generate()` to it, readable by the owner only, and returns that.
 */
export function readOrCreateSecretFile(file: string, generate: () => string) {
	try {
		return readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	const secret = generate();
	writeFileSync(file, secret, { mode: 0o600, flag: "wx" });
	return secret;
}
