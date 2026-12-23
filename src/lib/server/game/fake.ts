import type { Brief, ContentElement, ElementValue, LogoShape, LogoSpec, Vibe } from '$lib/types';
import { chance, pickSome } from './chance';
import { advice, DEMO_CORE, type Tip } from './adviser';
import { DEMO, PALETTES, SIGNS, type DemoIdea } from './demo';
import { CLASSIC, type Mix, type Returned } from './steps';
import { countWord } from './vibe';

/**
 * Відповіді підставної моделі за схемами кроків — для розробки, тестів і демо без ключа.
 * Демо має показувати ту саму гру: сильна ідея з предметом, клієнт чіпляє на неї своє, предмет лишається.
 * Тому переробка читає взяті правки за ключовими словами, а не віддає заготовку.
 */

let n = 0;
const pick = <T>(a: T[]): T => a[n++ % a.length];
const biz = (b: Brief) => b.client.business.split(/[,«]/)[0].trim();
/** Предмет ідеї: усе до двокрапки. */
const head = (idea: string) => idea.split(':')[0];
/** Предмет у лапках: лапки всередині — інші, щоб не злипались. */
const quoted = (x: string) => x.replace(/«/gu, '„').replace(/»/gu, '“');
/** Ідею в демо впізнаємо за назвою: клієнтські правки її не міняють. */
const demoOf = (o: { name?: string; idea?: string }): DemoIdea =>
	DEMO.find((d) => d.name === o.name) ?? DEMO.find((d) => o.idea?.startsWith(d.idea.split(' ')[0])) ?? DEMO[0];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const has = (notes: string[], re: RegExp) => notes.some((x) => re.test(x));

/** Демо-набір трьох ідей: який саме — від брифу, «ще три» дає наступний. */
export const demoSet = (seed: string, reroll: number) => {
	const k = (Math.floor(chance(`${seed}:demo`) * 3) + reroll) % 3;
	return DEMO.slice(k * 3, k * 3 + 3);
};

const POSITIONING = [
	[
		{ text: 'Тим, хто звик шукати підступ: місце, де про недоліки розкажуть раніше, ніж ви спитаєте.', role: 'чесний свій', enemy: 'дрібний шрифт', insight: 'Недовіра — це втома перевіряти все самому.', direction: 'Показати, що чесність — це коли перевіряти вже не треба.', why: 'після такого лишається тільки видихнути' },
		{ text: 'Люди вертаються сюди роками, бо тут памʼятають не чек, а те, що ви просили минулого разу.', role: 'памʼять', enemy: 'безликий сервіс', insight: 'Постійний клієнт — це людина, якій не треба пояснювати двічі.', direction: 'Показати, що увага — це коли вас уже знають.', why: 'приємно, коли тебе памʼятають' },
		{ text: 'Поки інші вмовляють, тут дають спокійно подумати, і саме тому купують.', role: 'спокій', enemy: 'нахабний продаж', insight: 'Тиск на покупця — це страх, що він піде.', direction: 'Показати, що впевненість — це коли нікого не тримають.', why: 'усі тікали від консультанта' }
	],
	[
		{ text: 'Для людей, які пишаються, що не купили зайвого: тут за це поважають.', role: 'спільник', enemy: 'зайві покупки', insight: 'Розумна покупка — це історія, якою хочеться похвалитись.', direction: 'Показати, що стриматись — це теж задоволення.', why: 'кожен має шафу з доказами' },
		{ text: 'Усе, що пообіцяли, видно з порога, тож віра на слово тут без роботи.', role: 'доказ', enemy: 'порожні обіцянки', insight: 'Обіцянка — це борг, який усі бачать.', direction: 'Показати, що слово — це річ, яку можна помацати.', why: 'очам віриш швидше' },
		{ text: 'Хто боїться виглядати дурнем із простим питанням, тут почує: ми самі це гуглили.', role: 'однокласник', enemy: 'сором питати', insight: 'Просте питання — це те, що всі бояться сказати першими.', direction: 'Показати, що не знати — це нормально.', why: 'соромно було кожному' }
	]
];

/** Дрібниці клієнта: text — вимога, say — як він її каже. */
type Demand = { text: string; say: string };
const AIR_CORE: Demand[] = [
	{ text: 'Знак зсуньте на один піксель ліворуч', say: 'Знак ніби падає. На піксель лівіше, і встоїть.' },
	{ text: 'Лого більше, щоб видно з маршрутки', say: 'Лого більше! З маршрутки взагалі нічого не розібрати.' },
	{ text: 'Головний колір знака замініть на такий самий, тільки інший', say: 'Колір хороший. Дайте такий самий, тільки інший.' },
	{ text: 'Закругліть кути в знака, бо гостро', say: 'Гостре воно. Закругліть, бо хтось вколеться.' },
	{ text: 'Додайте знаку тінь, щоб обʼємно', say: 'Пласке. Тінь дайте, щоб аж випирало.' },
	{ text: 'Фон знака зробіть теплішим, але не жовтим', say: 'Фон холодний. Теплішим його. Тільки не жовтим. І не помаранчевим.' },
	{ text: 'Шрифт у назві зробіть нормальний', say: 'Шрифт якийсь не такий. Не знаю який, але не такий.' },
	{ text: 'Знаку додайте трохи руху, але хай стоїть на місці', say: 'Більше руху в знаку. Але щоб не ворушився.' }
];
const AIR_CONTENT: Demand[] = [
	{ text: 'На банері менше порожнього місця вгорі', say: 'Угорі пусто. За пусте я теж плачу?' },
	{ text: 'Людину на банері зробіть веселішою, але серйозною', say: 'Хай людина усміхнеться. Тільки серйозно.' },
	{ text: 'У постах більше повітря між рядками', say: 'Пости задихаються. Повітря дайте. Туди, між рядки.' },
	{ text: 'Фон банера на пів тону тепліший', say: 'Фон на пів тону тепліше. На пів, не на цілий.' }
];
const DUMB = {
	core: (h: string): Demand[] => [
		{ text: `Поясніть прямо, що таке «${h}» і чи воно продається`, say: `«${h}» — це що таке? Воно продається?` },
		{ text: 'Поясніть, кому ми все це кажемо', say: 'А кому ми це кажемо? Їм? А вони чують?' },
		{ text: 'Поясніть, де тут видно, що ми відкриті', say: 'І де тут видно, що в нас відчинено?' },
		{ text: 'Поясніть, нащо нам назва, якщо вже є вивіска', say: 'А назва нащо? В нас же вивіска є.' }
	],
	content: (): Demand[] => [
		{ text: 'Поясніть, хто ця людина в ролику', say: 'А хто це в ролику? Ми його знаємо?' },
		{ text: 'Поясніть, чому пости з маленької літери', say: 'Чого все з маленької? Кнопка зламалась?' }
	]
};
const FEAR_CORE = (d: DemoIdea, h: string): Demand[] => [
	{ text: `На ідею «${h}» додайте золоту рамку й моє фото, для солідності`, say: 'Золоту рамку туди. І моє фото. Щоб видно було, хто головний.' },
	{ text: `Приберіть «${d.scary}», люди не так зрозуміють. Хай буде «${d.calm}»`, say: `«${d.scary}» — страшно. Напишіть «${d.calm}», і всі спатимуть спокійно.` },
	{ text: 'Слоган замініть на «Найкращі з 1998 року»', say: 'Слоган занадто розумний. «Найкращі з 1998 року», от і все.' },
	{ text: 'Додайте на саму ідею номер телефону великими цифрами', say: 'А дзвонити куди? Телефон туди, і щоб цифри великі.' },
	{ text: 'Поставте на знак герб міста, бо інакше несерйозно', say: 'Герба не бачу. Без герба подумають, що ми несерйозні.' },
	{ text: 'Допишіть до ідеї слово «преміум»', say: '«Преміум» допишіть. Воно нічого не коштує, а звучить.' }
];
/** Двоє вирішують: пара правок про те саме, перша — клієнта, друга — того, хто на гучному звʼязку. */
const CLASH_CORE = (h: string): [Demand, Demand][] => [
	[
		{ text: `На ідею «${h}» додайте золоту рамку й моє фото, для солідності`, say: 'Золоту рамку туди. І моє фото. Щоб видно було, хто головний.' },
		{ text: `На ідеї «${h}» жодних рамок і портретів, лише слово «преміум»`, say: 'Без портретів, будь ласка. Просто «преміум». Скромно й дорого.' }
	],
	[
		{ text: 'Слоган замініть на «Найкращі з 1998 року»', say: 'Слоган занадто розумний. «Найкращі з 1998 року», от і все.' },
		{ text: 'Слоган замініть на «Щодня молодші», роки не згадуйте', say: 'Про роки ані слова. «Щодня молодші», і крапка.' }
	],
	[
		{ text: 'Додайте на саму ідею номер телефону великими цифрами', say: 'А дзвонити куди? Телефон туди, і щоб цифри великі.' },
		{ text: 'На саму ідею поставте лише QR-код, без жодних цифр', say: 'Цифр не треба, хто їх набирає. QR-код, і хай наводять.' }
	]
];
const CLASH_CONTENT: [Demand, Demand][] = [
	[
		{ text: 'Увесь рекламний бюджет віддайте на ролик перед новинами', say: 'Увесь бюджет на телевізор. Перед новинами, там солідно.' },
		{ text: 'Увесь рекламний бюджет віддайте на білборди вздовж траси', say: 'Який телевізор. Білборди вздовж траси, я щоранку їду й дивлюсь.' }
	],
	[
		{ text: 'На банер «ми в Instagram» і більше нічого', say: 'На банер «ми в Instagram», і більше нічого. Чистенько.' },
		{ text: 'На банер одразу все: адресу, схему проїзду і Viber', say: 'Навпаки, усе на банер: адреса, схема проїзду, Viber. Місця повно.' }
	]
];
const FEAR_CONTENT: Demand[] = [...CLASSIC, { text: 'Моє фото в кутку кожного кадру ролика', say: 'І мене в кут кожного кадру. Я просто посміхнусь.' }];

/** Що з реклами видно, коли клієнтова річ уже на місці: на банері, у пості, у фіналі ролика. */
const AD: { re: RegExp; banner?: string; post: string; end: string }[] = [
	{ re: /акці/iu, banner: 'велике слово «АКЦІЯ»', post: 'акція! акція! у нас акція. заходьте, поки вона акція', end: 'на весь екран «АКЦІЯ», усі махають' },
	{ re: /сайт/iu, banner: 'адреса сайту великими літерами', post: 'усе є на сайті. сайт у нас є. заходьте на сайт', end: 'адреса сайту на весь екран, диктор читає її двічі' },
	{ re: /qr/iu, banner: 'QR-код на пів банера', post: 'qr-код чекає на банері. він квадратний, ви його впізнаєте', end: 'QR-код на весь екран, усі дістають телефони' },
	{ re: /телефон|номер/iu, banner: 'номер телефону через увесь банер', post: 'телефонуйте. номер на банері, він там через увесь банер', end: 'номер телефону на весь екран, його співають хором' },
	{ re: /зірочк|найкращ/iu, banner: 'пʼять зірочок і «найкращі в місті»', post: 'ми найкращі в місті. пʼять зірочок. зірочки теж найкращі', end: 'пʼять зірочок падають на вивіску одна за одною' },
	{ re: /instagram/iu, banner: 'напис «ми в Instagram»', post: 'ми в instagram. приходьте в instagram, ми там', end: 'усі разом показують на напис «ми в Instagram»' },
	{ re: /білборд/iu, banner: 'напис такий великий, що читається з траси', post: 'ми на білборді біля траси. хто побачив, той проїхав', end: 'камера відʼїжджає: усе це було на білборді' },
	{ re: /схем|viber/iu, banner: 'адреса, схема проїзду і Viber', post: 'від кільця праворуч, потім ще праворуч. якщо побачили нас знов, ви проїхали', end: 'на весь екран схема проїзду зі стрілками' },
	{ re: /танец|танцю/iu, post: 'ми станцювали. відео є. просимо не пересилати, а дивитись', end: 'усі раптом танцюють, директор на пів такту позаду' },
	{ re: /пісн/iu, post: 'у нас тепер є пісня. приспів про знижки. куплет теж', end: 'усі співають про знижки, приспів двічі' },
	{ re: /хештег/iu, banner: 'хештег із назвою міста', post: 'хештег із назвою міста поставили. місто поки не відповіло', end: 'хештег із назвою міста на весь екран' },
	{ re: /фото/iu, banner: 'фото власника бізнесу в кутку', post: 'на фото в кутку наш керівник. він усміхається вам особисто', end: 'у кутку кадру керівник показує великий палець' }
];

/** Клієнтські додатки до ідеї за взятими правками: предмет лишається, на ньому росте клієнтове. */
function cripple(idea: string, how: string, d: DemoIdea, notes: string[], owner: string): { idea: string; how: string } {
	let i = idea, h = how;
	if (has(notes, /Приберіть «/u) && i.includes(d.scary)) i = i.replace(d.scary, d.calm);
	if (has(notes, /золоту рамку/u) && !/золотій рамці/u.test(i)) i = i.replace(head(i), `${head(i)} у золотій рамці з фото ${owner}`);
	if (has(notes, /номер телефону/u) && !/телефон/u.test(h)) h = `${h}. А знизу телефон великими цифрами`;
	if (has(notes, /лише QR-код/u) && !/QR/u.test(h)) h = `${h}. А зверху QR-код`;
	if (has(notes, /преміум/u) && !/преміум/iu.test(i)) i = i.replace(head(i), `Преміум-${head(i).charAt(0).toLowerCase()}${head(i).slice(1)}`);
	return { idea: i, how: h };
}

/** Колір, який у правці названо прямо. Жовтого нема навмисне: про нього клієнт каже лише «не жовтим». */
const PAINT: { re: RegExp; says: string; hex: string }[] = [
	{ re: /(?<!\p{L})син(?:ій|я|є|ім|ього|ьому)(?!\p{L})/iu, says: 'синій', hex: '#2f62b5' },
	{ re: /(?<!\p{L})зелен/iu, says: 'зелений', hex: '#3f8f4f' },
	{ re: /(?<!\p{L})червон/iu, says: 'червоний', hex: '#c8402f' }
];

/** Що клієнт (або керівник) просив від знака і як це виглядає словами. */
const SIGN: { re: RegExp; says: string }[] = [
	{ re: /піксель/iu, says: 'на піксель лівіше' },
	{ re: /лого більше|більш/iu, says: 'більший, щоб видно з маршрутки' },
	{ re: /колір/iu, says: 'того самого кольору, тільки іншого' },
	{ re: /кути/iu, says: 'із закругленими кутами' },
	{ re: /тінь/iu, says: 'із тінню' },
	{ re: /фон знака/iu, says: 'на теплішому тлі' },
	{ re: /шрифт/iu, says: 'під нормальний шрифт' },
	{ re: /руху/iu, says: 'у русі, але на місці' },
	{ re: /герб/iu, says: 'з табличкою під герб' },
	{ re: /корон/iu, says: 'із короною' },
	{ re: /золотий|золоте/iu, says: 'золотий' },
	{ re: /зірк/iu, says: 'із зіркою' },
	...PAINT
];

export interface FakeClientAsk {
	stage: 'core' | 'content';
	round: number;
	last: boolean;
	gender: 'm' | 'f';
	name: string;
	idea: string;
	slogan: string;
	seed: string;
	mix: Mix;
	/** Усе, що він уже казав: вдруге тими самими словами не просить. */
	asked: string[];
	back: Returned[];
	banner?: string;
	budget?: number;
	vibe?: { vibe: Vibe; need: number; n: number };
	/** Рівень 3: вирішують двоє. other — рід другого. */
	pair?: boolean;
	other?: 'm' | 'f';
}

export const fake = {
	read: (b: Brief, askedGpt: boolean) => ({
		thought: pick([`Ой, ${biz(b)}. Тут не про товар, тут про довіру~`, 'Всі в категорії кажуть те саме. Шукаю, чого вони бояться.']),
		problem: 'Люди заходять уже з підозрою: десь тут має бути підступ.',
		insight: 'Недовіра — це втома перевіряти все самому.',
		advantage: 'Тут не бояться сказати про себе правду вголос.',
		direction: 'Показати, що чесність — це коли перевіряти вже не треба.',
		gpt_take: askedGpt ? 'взяла, яких слів уникати, решта загальники' : ''
	}),
	huddle: (role: 'copywriter' | 'designer') =>
		role === 'copywriter'
			? { thought: 'Підступ, якого нема. Оце вже жарт.', verdict: 'ok', note: 'зачіпка: сказати про себе гірше, ніж про нас думають' }
			: { thought: 'Бачу річ. Не слово.', verdict: 'ok', note: 'потрібен один предмет, який можна взяти в руки' },
	positioning: (_b: Brief, reroll = 0) => ({ thought: reroll ? 'Стерла дошку. Ось три інші кути~' : 'Три кути. Свій улюблений не скажу~', options: POSITIONING[reroll % 2] }),
	ideas: (seed: string, reroll = 0) => {
		const set = demoSet(seed, reroll);
		return { thought: reroll ? 'Ті були для розминки. Ось.' : 'Три в мене. За кожну готовий сваритись.', variants: set.map((d) => head(d.idea)), ideas: set.map((d) => ({ idea: d.idea, how: d.how, why: d.why })) };
	},
	naming: (ideas: string[], askedGpt: boolean) => ({
		thought: pick(['До кожної ідеї своя назва. Не міняйте місцями.', 'Двадцять назв викинув. Ці три лишились самі.']),
		variants: [],
		options: ideas.map((x) => demoOf({ idea: x })).map((d) => ({ name: d.name, slogan: d.slogan, why: d.nameWhy })),
		gpt_take: askedGpt ? 'Джіпітенко назвав затерте. Туди й не пішов.' : ''
	}),
	review: (role: 'strategist' | 'designer', ideas: string[]) => ({ remarks: ideas.map((x) => demoOf({ idea: x }).remarks[role]) }),
	logos: (idea = '', reroll = 0) => {
		const own = DEMO.find((d) => d.idea === idea)?.sign ?? DEMO[0].sign;
		const other = SIGNS.slice((reroll * 2) % SIGNS.length, ((reroll * 2) % SIGNS.length) + 2);
		return {
			thought: reroll ? 'Інші. Той самий олівець.' : 'Три знаки. Один із них той.',
			options: [own, ...other].map((s, k) => ({ concept: s.concept, palette: PALETTES[(k + reroll) % 3], shapes: s.shapes }))
		};
	},
	relogo: (notes: string[], cur?: ElementValue) => {
		const says = SIGN.filter((x) => has(notes, x.re)).map((x) => x.says);
		const logo = cur?.logo;
		if (!says.length || !logo) return { thought: 'Не про знак. Не чіпаю.', changed: false, concept: cur?.text ?? '', palette: logo?.palette ?? PALETTES[0], shapes: logo?.shapes ?? [] };
		return { thought: pick(['Зроблено. Мовчу.', 'Рівно те, що просили.', 'Файл «знак_фінал_4».']), changed: true, concept: `${cur.text.startsWith('Той самий знак') ? cur.text.replace(/\.$/u, '') : 'Той самий знак'}, ${says.filter((x) => !cur.text.includes(x)).join(', ') || 'ще раз'}.`, palette: repaint(logo.palette, notes), shapes: reshape(logo.shapes, notes) };
	},
	reposition: (notes: string[], cur: { positioning: string; role: string; enemy: string }, client: boolean) => {
		const ask = client && has(notes, /^(\([^)]*\) )?Поясніть/u) && !cur.positioning.includes('купити');
		return {
			thought: ask ? 'Пояснюю словами. Дуже простими словами~' : 'Суть лишаю, правка не про неї.',
			changed: ask, role: cur.role, enemy: cur.enemy,
			positioning: ask ? `${cur.positioning.replace(/\.$/u, '')}, а ще тут можна купити.` : cur.positioning,
			why: ask ? 'дописала, що ми продаємо: клієнт перепитав' : 'правки не про позиціонування'
		};
	},
	rename: (notes: string[], cur: { idea: string; how: string; name: string; slogan: string }, client: boolean, gender: 'm' | 'f' = 'm', banned: string[] = []) => {
		const d = demoOf(cur);
		if (!client) {
			// Свій бриф: справжню правку демо не зрозуміє, тож показуємо, що команда хоч щось переробила.
			const other = has(notes, /назв|нейм/iu) ? DEMO.find((x) => x.name !== cur.name && !banned.includes(x.name)) : undefined;
			return { thought: 'Прийняв. Переписав.', changed: true, idea: cur.idea, how: cur.how, name: other?.name ?? cur.name, slogan: other?.slogan ?? (cur.slogan === 'Коротше вже нікуди' ? 'Тепер точно коротше' : 'Коротше вже нікуди'), why: 'за твоєю правкою' };
		}
		const next = cripple(cur.idea, cur.how, d, notes, gender === 'f' ? 'власниці' : 'власника');
		const ordered = notes.map((x) => /Слоган замініть на «([^»]+)»/u.exec(x)?.[1]).find(Boolean);
		const slogan = ordered ?? (has(notes, /слоган у риму/iu) ? 'Хто до нас зайшов, той щастя знайшов' : cur.slogan);
		const changed = next.idea !== cur.idea || next.how !== cur.how || slogan !== cur.slogan;
		return {
			thought: changed ? pick(['Дописав. Дослівно. Дихаю.', 'Ідея ще там, під цим усім.', 'Золота рамка так золота рамка.'].slice(has(notes, /золоту рамку/u) ? 2 : 0, has(notes, /золоту рамку/u) ? 3 : 2)) : 'Не моя правка. Лишаю як є.',
			changed, ...next, name: cur.name, slogan, why: changed ? 'вписав, як просив клієнт' : 'правки не про текст'
		};
	},
	/** Порадник: здебільшого додає своє, інколи перекручує вже взяту дрібницю про знак. */
	adviser: (o: { stage: 'core' | 'content'; who: string; taken: string[]; looks: boolean; seed: string }): Tip => {
		const spoil = o.taken.findIndex((x) => /лого більше|тінь|кути|фон знака/iu.test(x));
		if (o.stage === 'core' && !o.looks && spoil >= 0 && chance(`${o.seed}:mode`) < 0.4) {
			return { mode: 'change', index: spoil, text: `${o.taken[spoil]}, і щоб усе золоте`, line: `${cap(o.who)} каже: так, але щоб усе золоте. Бо інакше для кого стараємось?` };
		}
		return advice(o, DEMO_CORE);
	},
	/** Скільки кіл клієнт діставався самої ідеї: одне коло — калічить, два — добиває. */
	judge: (rounds: number, line: number) => ({ state: rounds >= 2 ? 'gone' : 'altered', line }),
	content: (id: ContentElement, o: { name?: string; idea?: string; notes?: string[]; cur?: ElementValue; lead?: boolean } = {}) => {
		const d = demoOf(o);
		const notes = o.notes ?? [];
		const cur = o.cur;
		// Керівникова правка: порядок інший, суть та сама — видно, що канал чіпали.
		const turn = (a: string[]) => (o.lead ? [...a.slice(1), a[0]] : a);
		const ads = o.lead ? [] : AD.filter((x) => has(notes, x.re));
		const first = ads[0];
		const done = <T extends object>(thought: string, next: T, was: unknown) => ({ thought, changed: !cur || JSON.stringify(Object.values(next)) !== JSON.stringify(was), ...next });
		switch (id) {
			case 'threads': {
				let posts = turn(cur?.details ?? d.threads.posts);
				if (has(notes, /повітря/iu)) posts = posts.map((x) => x.replace(/([.?!]) (?=\S)/u, '$1\n\n'));
				if (has(notes, /маленької літери/iu)) posts = posts.map((x) => x.replace(/^(\P{L}*)(\p{L})/u, (_, a: string, b: string) => a + b.toUpperCase()));
				if (first) posts = [...posts.slice(0, 2), first.post];
				return done(cur ? (first ? 'Вписав. Навіть кома на місці.' : 'Пости поправив. Душу лишив.') : 'Третій пост писав уночі. Він найчесніший.', { voice: cur?.text ?? d.threads.voice, posts }, [cur?.text, cur?.details]);
			}
			case 'instagram': {
				const was = cur?.details[0] ?? d.banner.visual;
				const things = ads.map((x) => x.banner ?? '').filter((x) => x && !was.includes(x));
				const looks = o.lead ? [] : [
					has(notes, /веселіш/iu) ? 'усі усміхаються, але серйозно' : '',
					has(notes, /порожнього місця/iu) ? 'угорі вже не порожньо, там хмара' : '',
					has(notes, /фон банера/iu) ? 'тло на пів тону тепліше' : ''
				].filter((x) => x && !was.includes(x));
				const visual = [was, ...looks, ...(things.length ? [`а поверх ${things.join(', ')}`] : [])].join(', ');
				return done(things.length ? 'Влізло. Дивом.' : cur ? 'Посунув. Дихає.' : 'Одна сцена. Одна думка.', { headline: o.lead ? d.slogan : (cur?.text ?? d.banner.headline), visual }, [cur?.text, was]);
			}
			case 'reels': {
				const hooks = turn(cur?.details ?? d.reels);
				return done(first ? 'Фінал тепер інший. Клієнтів.' : 'Перший хочу зняти сам.', { hooks: first ? [...hooks.slice(0, 2), `${hooks[2].replace(/ У фіналі .*$/u, '')} У фіналі ${first.end}.`] : hooks }, [cur?.details]);
			}
			case 'youtube': {
				let scenes = cur?.details ?? d.video.scenes;
				const end = [...(has(notes, /бюджет/iu) && !o.lead ? ['диктор новин читає все солідним голосом'] : []), ...(first ? [first.end] : [])];
				if (end.length) scenes = [...scenes.slice(0, 3), `Ті самі люди, ${end.join(', ')}`];
				if (has(notes, /хто ця людина/iu)) scenes = [`${scenes[0]}, унизу підпис «Це покупець»`, ...scenes.slice(1)];
				return done(cur ? 'Чотири кадри, і в останньому вся правда.' : 'Без слів. Майже.', { title: cur?.text ?? d.video.title, scenes }, [cur?.text, cur?.details]);
			}
		}
	},
	gpt: (source: string) => ({ answer: pick(['У категорії всі обіцяють «якість», «індивідуальний підхід» і «швидко та зручно». Рекомендую уникати цих формулювань.', 'Найпоширеніші слова ніші: «надійність», «турбота», «професіонали». Їх використовують майже всі.']), source: source || 'загальні знання' }),
	client: (o: FakeClientAsk) => {
		const f = o.gender === 'f';
		const g = (m: string, w: string) => (f ? w : m);
		const h = quoted(head(o.idea));
		if (o.last) {
			const lines = o.stage === 'core'
				? [
						/золотій рамці/u.test(o.idea) ? `«${h}» — і я на фото! Мама плакатиме.` : `«${h}»... Спершу боя${g('вся', 'лась')}, а тепер сам${g('', 'а')} усім розповідаю.`,
						/1998/u.test(o.slogan) ? `«${o.slogan}». Оце слоган, одразу видно серйозних людей.` : `«${o.slogan}» — коротко. Мені вже цитують.`,
						`${o.name} так ${o.name}. Беру, поки не передума${g('в', 'ла')}.`
					]
				: [
						/АКЦІЯ|сайт|QR|телефон|зірочок/iu.test(o.banner ?? '') ? 'О, тепер видно, що це реклама! Аж очі болять, як треба.' : 'Ну, красиво. Сусід питав, хто робив, я не сказа' + g('в', 'ла') + '.',
						'Ролик пересла' + g('в', 'ла') + ' усім. Навіть податковій.',
						'Беру все. Рахунок скиньте, тільки нагадайте завтра.'
					];
			return { lines, reaction: o.stage === 'core' ? 'От тепер це наше. Одразу видно, що старались.' : 'Нарешті воно продає. Беру.', mood: 92 };
		}
		const spouse = g('Дружині показав. Вона мовчала. Це погано.', 'Чоловікові показала. Він мовчав. Це погано.');
		const openings =
			o.stage === 'core'
				? [`«${h}»... Сиджу й думаю, чи це не про мене.`, 'Гарно. Аж підозріло.', spouse, `«${o.name}»? Тричі вголос сказа${g('в', 'ла')}. Звикаю.`]
				: ['Красиво. Я аж злякався, що ми нічого не продаємо.'.replace('злякався', g('злякався', 'злякалась')), 'Пости читали всім офісом. Двоє сміялись, бухгалтерка ні.', 'Банер спокійний. Я від нього засну' + g('в', 'ла') + '.', spouse];
		// Щокола інша перша репліка: за бриф жодна не повторюється.
		const opening = openings[(Math.floor(chance(o.seed.split(':')[0]) * openings.length) + o.round) % openings.length];
		const d = demoOf(o);
		// Предмет ідеї в тексті правки вже міг змінитись, а порадник — дописати своє: порівнюємо без цього.
		const key = (t: string) => t.replace(/«[^»]*»/gu, '').replace(', і щоб усе золоте', '');
		const asked = new Set(o.asked.map(key));
		const again = new Set(o.back.map((b) => key(b.text)));
		const free = (list: Demand[]) => list.filter((x) => !asked.has(key(x.text)) && !again.has(key(x.text)));
		const take = (list: Demand[], k: number, tag: string, kind: string) => pickSome(free(list), k, `${o.seed}:${tag}`).map((x) => ({ ...x, kind, again: 0 }));
		const tv = o.budget && !o.pair ? [{ text: 'Увесь рекламний бюджет віддайте на ролик перед новинами', say: 'Увесь бюджет на телевізор. Перед новинами, там солідно.', kind: 'fear', again: 0 }] : [];
		type Fresh = Demand & { kind: string; again: number; who?: 'me' | 'other'; half?: boolean };
		const duel: Fresh[] = [];
		if (o.pair) {
			const all = o.stage === 'core' ? CLASH_CORE(h) : CLASH_CONTENT.slice(o.budget ? 0 : 1);
			const open = all.filter((p) => p.every((x) => !asked.has(key(x.text)) && !again.has(key(x.text))));
			const start = o.budget ? 0 : Math.floor(chance(`${o.seed}:duel`) * open.length);
			for (const [i, x] of (open[start] ?? all[0]).entries()) {
				duel.push({ ...x, kind: 'fear', again: 0, who: i ? 'other' : 'me', half: true });
				asked.add(key(x.text));
			}
		}
		const fear: Fresh[] = [...tv, ...duel, ...take(o.stage === 'core' ? FEAR_CORE(d, h) : FEAR_CONTENT, o.mix.serious - tv.length - duel.length, 'fear', 'fear')];
		// Кожен із двох має хоч одну дрібницю поза парою: першою її отримує той, у кого такої серед непочутих нема.
		const turn = { safe: o.back.some((b) => b.by && b.kind !== 'fear') ? 0 : 1, fear: 0 };
		const fresh: Fresh[] = [
			...take(o.stage === 'core' ? AIR_CORE : AIR_CONTENT, o.mix.empty, 'air', 'air'),
			...take(o.stage === 'core' ? DUMB.core(h) : DUMB.content(), o.mix.dumb, 'dumb', 'question'),
			...fear
		].map((x: Fresh, i) => ({ x, at: chance(`${o.seed}:order:${i}`) })).sort((a, b) => a.at - b.at).map((x) => (o.pair && !x.x.who ? { ...x.x, who: turn[x.x.kind === 'fear' ? 'fear' : 'safe']++ % 2 ? ('other' as const) : ('me' as const) } : x.x));
		// Другий заперечує першому, тож говорить після нього.
		const [mine, his] = ['me', 'other'].map((w) => fresh.findIndex((x) => x.half && x.who === w));
		if (his >= 0 && his < mine) [fresh[mine], fresh[his]] = [fresh[his], fresh[mine]];
		const angry = (b: Returned) => [`Я вже каза${(b.by ? o.other === 'f' : f) ? 'ла' : 'в'}, але чомусь пошепки. Тепер уголос:`, 'Ви думали, я забуду? Ще раз, по літерах:', 'Другий раз кажу, третього не буде:'];
		const back = o.back.map((b, i) => ({ text: b.text, say: `${angry(b)[i % 3]} ${b.text.charAt(0).toLowerCase()}${b.text.slice(1)}!`, kind: b.kind, again: i + 1, ...(o.pair ? { who: b.by ? 'other' : 'me' } : {}) }));
		return {
			...(o.pair ? { clash: fresh.flatMap((x, i) => (x.half ? [back.length + i + 1] : [])) } : {}),
			opening, demands: [...back, ...fresh.map(({ half: _, ...x }) => x)], vibe_line: o.vibe && !o.pair && (o.stage === 'core') === (o.round % 2 === 0) ? vibeWords(o.vibe, f) : '',
			reaction: o.back.length ? 'Приємно, що ви чуєте. Шкода, що не з першого разу.' : pick(['Ну, видно, що старались. Але до людей із таким ще рано.', 'Загалом непогано. Лишилось зробити, щоб було добре.']),
			mood: o.back.length ? 34 : 45
		};
	},
	persona: () => ({ name: 'Ігор Миколайович', gender: 'm', look: 'leather', archetype: 'хоче швидко й дешево, на все питає «а продаватиме?»', voice: '«ну шо», «короче», «давайте без цього»' })
};

/** Репліка про вигляд команди, як її сказала б модель; решту разів гра бере набір із vibe.ts. */
function vibeWords(v: { vibe: Vibe; need: number; n: number }, f: boolean): string {
	const k = countWord(v.need);
	if (v.vibe === 'fresh') return v.need && v.need < v.n ? `Які ви сьогодні веселі, аж незручно щось просити. Ну, ${k}, і живіть далі.` : '';
	if (v.vibe === 'tired') return v.need >= v.n ? `Хтось із вас спить із розплющеними очима. Тоді робимо все, як я ${f ? 'сказала' : 'сказав'}.` : '';
	return v.need < v.n ? `Дивлюсь, ви ще тримаєтесь. Я людина не жадібна: обовʼязково ${k}, решта на вашій совісті.` : '';
}

function repaint(p: LogoSpec['palette'], notes: string[]): LogoSpec['palette'] {
	const shade = (hex: string) => `#${[1, 3, 5].map((i) => Math.max(0, Math.min(255, parseInt(hex.slice(i, i + 2), 16) + 12)).toString(16).padStart(2, '0')).join('')}`;
	return { ...p, ...(has(notes, /колір/iu) ? { a: shade(p.a) } : {}), ...(has(notes, /золоте|золотий/iu) ? { a: '#e0ac2b' } : {}), ...(PAINT.filter((x) => has(notes, x.re)).map((x) => ({ a: x.hex }))[0] ?? {}), ...(has(notes, /фон знака/iu) ? { bg: '#ffe9d2' } : {}) };
}

function reshape(shapes: LogoShape[], notes: string[]): LogoShape[] {
	let out = structuredClone(shapes);
	const grow = has(notes, /більш/iu) ? 1.08 : 1;
	const dx = has(notes, /піксель/iu) ? -2 : 0;
	const at = (v: number, d = 0) => Math.max(0, Math.min(100, 50 + (v - 50) * grow + d));
	if (grow > 1 || dx) out = out.map((s) => {
		if (s.type === 'rect') return { ...s, x: at(s.x, dx), y: at(s.y), w: s.w * grow, h: s.h * grow };
		if (s.type === 'circle') return { ...s, cx: at(s.cx, dx), cy: at(s.cy), r: s.r * grow };
		if (s.type === 'polygon') return { ...s, points: s.points.map((p, i) => at(p, i % 2 ? 0 : dx)) };
		return s;
	});
	if (has(notes, /кути/iu)) out = out.map((s) => (s.type === 'rect' ? { ...s, r: Math.min(12, (s.r ?? 0) + 6) } : s));
	if (has(notes, /герб/iu)) out.push({ type: 'polygon', points: [40, 74, 60, 74, 60, 88, 50, 96, 40, 88], fill: 'b' });
	if (has(notes, /корон/iu)) out.push({ type: 'polygon', points: [30, 20, 30, 2, 40, 10, 50, 0, 60, 10, 70, 2, 70, 20], fill: 'b' });
	if (has(notes, /зірк/iu)) out.push({ type: 'polygon', points: [84, 4, 88, 14, 98, 14, 90, 20, 93, 30, 84, 24, 75, 30, 78, 20, 70, 14, 80, 14], fill: 'b' });
	if (has(notes, /тінь/iu) && out.length < 8) out.unshift({ type: 'ellipse', cx: 52, cy: 93, rx: 40, ry: 6, fill: 'b' });
	return out;
}
