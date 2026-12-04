import {
	type DatabaseDriver,
	DriverError,
	driverErrorMessages,
} from "../../target-databases/domain/port.ts";

/** Bound the full connection probe, including negotiation and the query. */
export async function probeDriver(driver: DatabaseDriver): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([
			driver.test(),
			new Promise<never>((_, reject) => {
				timer = setTimeout(
					() => reject(new DriverError("timeout", driverErrorMessages.timeout)),
					15_000,
				);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}
