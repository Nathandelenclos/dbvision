const numbers = new Intl.NumberFormat();
const seconds = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export function formatDateTime(value: string | number | Date): string {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "Invalid date";
	const pad = (part: number) => String(part).padStart(2, "0");
	const day = [
		String(date.getFullYear()).padStart(4, "0"),
		pad(date.getMonth() + 1),
		pad(date.getDate()),
	].join("-");
	const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
		.map(pad)
		.join(":");
	return `${day} ${time}`;
}

export function formatNumber(value: number): string {
	return numbers.format(value);
}

export function formatDuration(milliseconds: number): string {
	return milliseconds < 1_000
		? `${formatNumber(milliseconds)} ms`
		: `${seconds.format(milliseconds / 1_000)} s`;
}
