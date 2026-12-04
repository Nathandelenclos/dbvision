/** A failed request. The status distinguishes refusals from failures worth retrying. */
export class RequestError extends Error {
	readonly status: number;

	constructor(message: string, status: number) {
		super(message);
		this.status = status;
	}
}
