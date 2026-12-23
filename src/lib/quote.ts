/** Знімає лапки, якщо в них узято все речення; «Дрібним шрифтом» посеред репліки лишається як було. */
export function bare(t: string): string {
	const s = t.trim();
	const m = /^[«"“](.*)[»"”]([.!?…]*)$/s.exec(s);
	return m && !/[«»"“”]/.test(m[1]) ? (m[1] + m[2]).trim() : s;
}
