import { ROLES, type ClientVerdict, type CoreCard, type IdeaState, type Role } from '$lib/types';

/**
 * Що сталося з ідеєю команди. Основний суддя — дешева модель; тут запас на випадок її збою
 * і правила, які модель не вирішує: чи можна було міняти назву й кого правка взагалі стосується.
 */

const words = (s: string) => new Set(s.toLowerCase().match(/\p{L}{4,}/gu) ?? []);

/** Ідею, її життя, назву і слоган не зачепили — питати суддю нема про що. */
export const untouched = (a: CoreCard, b: CoreCard) => a.idea === b.idea && a.how === b.how && a.name === b.name && a.slogan === b.slogan;

/** За словами: предмет ідеї ще впізнається чи вже ні. */
export function guessState(first: CoreCard, now: CoreCard): IdeaState {
	if (untouched(first, now)) return 'alive';
	if (first.idea === now.idea) return 'crippled';
	const was = words(`${first.idea} ${first.how}`);
	const left = words(`${now.idea} ${now.how}`);
	if (!was.size) return 'crippled';
	return [...was].filter((w) => left.has(w)).length / was.size >= 0.4 ? 'crippled' : 'dead';
}

/** Правка-вбивця: перша взята зі страху в найранішому колі, що зачепило ідею; далі — назву чи слоган; далі — просто перша взята. */
export function guessKiller(verdicts: ClientVerdict[]): string | undefined {
	const core = verdicts.filter((v) => v.stage === 'core' && v.picked?.length);
	const fear = (v: ClientVerdict) => [...v.picked!].sort((a, b) => a - b).find((i) => v.kinds?.[i] === 'fear');
	for (const els of [['idea'], ['name', 'slogan']] as const)
		for (const v of core) {
			const i = els.some((e) => v.hit?.includes(e)) ? fear(v) : undefined;
			if (i !== undefined) return v.demands[i];
		}
	return core[0]?.demands[Math.min(...core[0].picked!)];
}

const ABOUT_NAME = /назв|нейм|ім[ʼ’'`]я|перейменув|бренд зветься/iu;
/** «Шрифт у назві», «літеру округліше» — справа дизайнера, назва від цього не міняється. */
const ONLY_LOOK = /шрифт|літер|колір|кольор|відтін|піксел|округл/iu;
export const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const mentions = (note: string, x: string) => note.toLowerCase().includes(x.trim().toLowerCase());

/**
 * Погоджена назва міняється, лише коли правка про неї; назви, які гравець уже відкинув, не повертаються,
 * хіба що він сам її назвав. strict — правки клієнта: згадка назви в правці про шрифт ще не привід.
 */
export function nameAllowed(next: string, cur: string, notes: string[], banned: string[], strict: boolean): boolean {
	if (sameText(next, cur)) return true;
	// Назва «Свої» трапиться в будь-якій правці як звичайне слово, тож у клієнта зважаємо лише на назву в лапках.
	const quoted = (n: string) => ['«', '"', '“', '„'].some((q) => mentions(n, q + cur.trim()));
	const about = notes.some((n) => (ABOUT_NAME.test(n) || (strict ? quoted(n) : mentions(n, cur))) && !(strict && ONLY_LOOK.test(n)));
	if (!about) return false;
	return !banned.some((b) => sameText(b, next)) || notes.some((n) => mentions(n, next));
}

/** Слово починається з одного зі шматків: «ніш» — це «ніша», а не «раніше». */
const starts = (parts: string) => new RegExp(`(?<!\\p{L})(?:${parts})`, 'iu');
const SIGN = starts('лого|знак|знач|емблем|шрифт|літер|колір|кольор|відтін|піксел|контур|фон|тло|тін[ьі]|жовт|син[іяьє]|зелен|червон');
/** Правка саме про логотип, а не про колір чи літери взагалі: лише її страх копірайтера не стосується. */
const LOGO = starts('лого|емблем|шрифт|знак|значок|значк');
/** «Знак якості», «знак оклику» — це слова на ідеї, а не логотип. */
const OTHER_SIGN = /(?<!\p{L})знак\p{L}*\s+(?:якост|оклик|питан|пошан|уваг|зодіак)\p{L}*/giu;
/** Річ, яку можна повісити і на знак, і на саму ідею: у дрібниці це справа дизайнера, у правці зі страху — копірайтера. */
const THING = starts('золот|рамк|фото|герб|корон|кут|округл|закругл|відступ|більш|менш|яскрав');
const WORDS = starts('назв|нейм|ім[ʼ’\'`]я|перейменув|слоган|слов|фраз|напис|напиш|допиш|іде[яїюєй]|текст|жарт|рим|крапк|англійськ|найкращ|рік|рок');
const SENSE = starts('позиціонуван|стратег|аудитор|для кого|кому|ворог|рол[ьі]|ніш|конкурент|інсайт|проблем|переваг|напрям');

/**
 * Кого з команди стосуються правки до платформи: через тінь на знаку стратегиню й копірайтера не смикаємо.
 * Страшну правку про щось інше, ніж логотип, завжди читає копірайтер: саме вона калічить ідею. Не впізнали — читають усі.
 * Без типу — правка керівника у своєму брифі: «більше гумору» — не про розмір знака, тож її читають усі.
 */
export function concerns(notes: { text: string; kind?: string }[]): Set<Role> {
	const out = new Set<Role>();
	for (const { text: raw, kind } of notes) {
		const text = raw.replace(OTHER_SIGN, '');
		const sign = SIGN.test(text), words = WORDS.test(text) && !(kind === 'air' && ONLY_LOOK.test(text));
		const mine: Role[] = [];
		if (SENSE.test(text) || kind === 'question') mine.push('strategist');
		if (words || kind === 'question' || (kind === 'fear' && !LOGO.test(text))) mine.push('copywriter');
		if (sign || (kind === 'air' && THING.test(text))) mine.push('designer');
		for (const r of mine.length ? mine : kind === 'air' ? (['designer'] as const) : ROLES) out.add(r);
	}
	return out;
}

/** Котра зі взятих правок змінила ідею, назву чи слоган: та, чиї слова тепер у картці. Не змінилось нічого — перша взята. */
export function culprit(before: CoreCard, after: CoreCard, taken: { text: string; kind?: string }[]): string {
	if (untouched(before, after)) return taken[0].text;
	// Відмінок не важить: «золоту рамку» в правці стає «у золотій рамці» в ідеї.
	const stems = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\d]{4,}/gu) ?? []).map((w) => w.slice(0, 5)));
	const of = (c: CoreCard) => stems(`${c.idea} ${c.how} ${c.name} ${c.slogan}`);
	const old = of(before), fresh = [...of(after)].filter((w) => !old.has(w));
	const scored = taken.map((t) => ({ t, n: [...stems(t.text)].filter((w) => fresh.includes(w)).length }));
	const best = scored.reduce((a, b) => (b.n > a.n ? b : a));
	return best.n ? best.t.text : (taken.find((t) => concerns([t]).has('copywriter')) ?? taken[0]).text;
}
