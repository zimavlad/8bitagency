import { pickOne } from './chance';

/**
 * Рівень 2: у кожного середнього клієнта є хтось, хто «теж розбирається». Гравець уже вибрав правки,
 * а порадник додає ще одну. Готові поради — запас на випадок, коли модель промовчала; ними ж грає демо.
 */
export interface Tip {
	mode: 'add' | 'change';
	index: number;
	text: string;
	line: string;
}

/** Хто радить, якщо в брифі (старі сейви) цього не сказано. */
const WHO = ['онук', 'племінниця', 'сусід', 'бухгалтерка', 'син'] as const;
export const someAdviser = (seed: string) => pickOne(WHO, `${seed}:who`);

/** Про вигляд знака: ідеї, назви й слогана не чіпає. */
const LOOKS = ['у логотипі має бути корона', 'знак має бути золотий', 'біля знака поставте зірку, одну'] as const;
const CORE = [...LOOKS, 'назву треба англійською, так солідніше', 'слоган у риму, інакше не запамʼятають', 'додайте слово «преміум»'] as const;
/** Демо назву англійською не перекладе, тож цієї поради не дає. */
export const DEMO_CORE = CORE.filter((x) => !x.startsWith('назву'));
const CONTENT = ['без танцю в TikTok ніхто не подивиться', 'на банер QR-код на весь кут', 'у ролику має бути пісня про знижки', 'поставте хештег з назвою міста'] as const;

/** looks — команда бадьора: порадник теж поступається й чіпляється лише до вигляду знака, інакше вберегти ідею було б неможливо. */
export function advice(o: { stage: 'core' | 'content'; who: string; looks: boolean; seed: string }, core: readonly string[] = CORE): Tip {
	const text = pickOne(o.stage === 'content' ? CONTENT : o.looks ? LOOKS : core, `${o.seed}:tip`);
	return { mode: 'add', index: 0, text, line: `${o.who.charAt(0).toUpperCase()}${o.who.slice(1)} каже: ${text}.` };
}
