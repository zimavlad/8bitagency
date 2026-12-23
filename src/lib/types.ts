/** Спільні типи сервера й інтерфейсу. */

export type Role = 'strategist' | 'copywriter' | 'designer';
export const ROLES: Role[] = ['strategist', 'copywriter', 'designer'];

export const ROLE_NAME: Record<Role, string> = {
	strategist: 'Стратегиня',
	copywriter: 'Копірайтер',
	designer: 'Дизайнер'
};

/** Хто говорить у баблі: троє команди, Джіпітенко або клієнт. */
export type Speaker = Role | 'gpt' | 'client';

/** Основа — до клієнта; канали — після «так» від клієнта. */
export type CoreElement = 'positioning' | 'idea' | 'name' | 'slogan' | 'logo';
export type ContentElement = 'threads' | 'instagram' | 'reels' | 'youtube';
export type ElementId = CoreElement | ContentElement;

export const CORE: CoreElement[] = ['positioning', 'idea', 'name', 'slogan', 'logo'];
export const CONTENT: ContentElement[] = ['threads', 'instagram', 'reels', 'youtube'];

export const ELEMENT_TITLE: Record<ElementId, string> = {
	positioning: 'Позиціонування',
	idea: 'Креативна ідея',
	name: 'Назва',
	slogan: 'Слоган',
	logo: 'Лого',
	threads: 'Threads: пости',
	instagram: 'Instagram: банер',
	reels: 'Reels: ідеї',
	youtube: 'Рекламний ролик'
};

export const ELEMENT_OWNER: Record<ElementId, Role> = {
	positioning: 'strategist',
	idea: 'copywriter',
	name: 'copywriter',
	slogan: 'copywriter',
	logo: 'designer',
	threads: 'copywriter',
	instagram: 'designer',
	reels: 'copywriter',
	youtube: 'copywriter'
};

/** Знак описують фігури з числами, SVG з них будує наш код (src/lib/logo.ts). */
export type LogoShape =
	| { type: 'rect'; x: number; y: number; w: number; h: number; r?: number; fill: 'a' | 'b' }
	| { type: 'circle'; cx: number; cy: number; r: number; fill: 'a' | 'b' }
	| { type: 'ellipse'; cx: number; cy: number; rx: number; ry: number; fill: 'a' | 'b' }
	| { type: 'polygon'; points: number[]; fill: 'a' | 'b' }
	| { type: 'path'; d: string; fill: 'a' | 'b' };

export interface LogoSpec {
	/** a — головна форма, b — друга, bg — тло плитки знака. */
	palette: { a: string; b: string; bg?: string };
	shapes: LogoShape[];
}

/** Як виглядає клієнт: стать і стиль визначають спрайт і палітру. */
export type ClientLook = 'leather' | 'suit' | 'casual' | 'creative' | 'farmer' | 'sport';

export interface Client {
	/** Лише імʼя, без по батькові. */
	name: string;
	/** Посада або статус: власниця, директор з продажу… */
	role?: string;
	business: string;
	/** Характер: від нього залежить, чого він хоче й як сварить. */
	archetype: string;
	gender: 'm' | 'f';
	look: ClientLook;
	/** Як говорить: 2–4 слова-маркери манери. */
	voice?: string;
}

export interface BriefForm {
	business: string;
	goals: string;
	wishes: string;
	competitors: string;
	usp: string;
}

export interface Brief {
	id: string;
	client: Client;
	text: string;
	/** Чек у гривнях: 20% передплата на старті, 80% — коли клієнт прийме все. */
	fee: number;
	/** Передплата в гривнях (20% чеку), приходить, щойно береш бриф. */
	prepay: number;
	/** Рівень клієнта: 1 — дрібний бізнес, 2 — середній, 3 — великий. */
	tier: number;
	/** Рекламний бюджет клієнта в гривнях (з середнього бізнесу): команда шукає дешеві віральні ходи, клієнт хоче телевізор. */
	budget?: number;
	custom?: boolean;
	/** Рівень 2: хто радить клієнтові (з тексту брифу: «онук», «племінниця», «сусід») — у називному відмінку. */
	adviser?: string;
	/** Рівень 3: другий, хто вирішує. Його правки суперечать правкам клієнта. */
	second?: Maker;
}

/** Другий у «комітеті»: у кадр не заходить, говорить через клієнта по гучному звʼязку. */
export interface Maker {
	name: string;
	role: string;
	gender: 'm' | 'f';
}

/** Передплата — частка чеку на старті; решта — коли клієнт прийме і платформу, і комунікацію. */
export const PREPAY_SHARE = 0.2;

/** Свій бриф дешевший за найдешевший вхідний свого рівня: ніхто не відмовляє й не калічить, тож і платять менше. */
export const CUSTOM_FEE: Record<number, number> = { 1: 1500, 2: 5000, 3: 12000 };

export const TIER_NAME: Record<number, string> = { 1: 'дрібний бізнес', 2: 'середній бізнес', 3: 'великі гроші' };

/** Рівень агенції за репутацією: від нього залежать клієнти, чеки й витрати. */
export function tierOf(reputation: number): number {
	return reputation >= 70 ? 3 : reputation >= 40 ? 2 : 1;
}

/** Оренда за день за рівнем агенції. */
export const RENT: Record<number, number> = { 1: 600, 2: 1600, 3: 3600 };
/** Зарплата джуна за день за рівнем; мідл отримує вдвічі більше. */
export const SALARY: Record<number, number> = { 1: 300, 2: 800, 3: 1800 };

export type Grade = 'junior' | 'middle';
export const GRADE_NAME: Record<Grade, string> = { junior: 'junior', middle: 'middle' };
/** Скільки прийнятих проєктів — і людина приходить просити підвищення. */
export const PROMO_AFTER = 5;

export interface Staff {
	grade: Grade;
	/** Прийняті клієнтом проєкти. */
	done: number;
	/** Образився після відмови в підвищенні: мораль нижча й тон у баблах, до вихідного. Робота гіршою не стає. */
	sulk: boolean;
}

/** Щоденні витрати: оренда + зарплати з урахуванням грейдів. */
export function dailyCost(reputation: number, team: Record<Role, Staff>): number {
	const t = tierOf(reputation);
	return RENT[t] + ROLES.reduce((n, r) => n + SALARY[t] * (team[r].grade === 'middle' ? 2 : 1), 0);
}

/** Інвестор дав тиждень: на ранок цього дня гроші мають бути більші за стартові. */
export const DEADLINE_DAY = 8;
export const START_MONEY = 12000;

export interface Burnout {
	strategist: number;
	copywriter: number;
	designer: number;
}

/** Що можна зробити для команди раз на день. */
export interface Perks {
	day: number;
	pizza: boolean;
	praised: Role[];
	/** Кота сьогодні вже гладили. */
	cat?: boolean;
	/** Скільки кав сьогодні зварено: з кращою кавоваркою перша — без стресу. */
	coffees?: number;
}

export const PIZZA_COST = 400;

/* ─────────── настрій команди: скільки правок клієнта обовʼязкові ─────────── */

/** Якою клієнт бачить команду, коли заходить: від цього залежить, скільки правок він вимагає обовʼязково. */
export type Vibe = 'fresh' | 'normal' | 'tired';
/** Підпис на плашці в офісі. */
export const VIBE_NAME: Record<Vibe, string> = { fresh: 'бадьорі', normal: 'у нормі', tired: 'сонні' };
/** Пороги енергії (0..100); міняти лише разом із симуляцією балансу. */
export const VIBE_FRESH_MIN = 65;
export const VIBE_TIRED_BELOW = 45;
/** Хоч один зі стресом від цього порога — команда «сонна» за будь-якої енергії. */
export const VIBE_BURNOUT_EDGE = 85;

/* ─────────── стан ідеї замість «якості» ─────────── */

/** Що лишилось від ідеї команди після правок клієнта до платформи. У своєму брифі не рахується. */
export type IdeaState = 'alive' | 'crippled' | 'dead';
export const IDEA_STATE_NAME: Record<IdeaState, string> = { alive: 'Ідея вціліла', crippled: 'Ідею покалічено', dead: 'Ідею не впізнати' };
/** Репутація за прийнятий проєкт — за станом ідеї; гроші клієнт платить повністю за будь-якого. */
export const REP_BY_IDEA: Record<IdeaState, number> = { alive: 8, crippled: 3, dead: -2 };
/** Свій бриф: репутації майже не дає, щоб не перебивав вхідні. */
export const REP_OWN = 2;
/** Сам кинув клієнта посеред правок / закрив бриф посеред роботи. Технічний збій репутації не коштує. */
export const REP_GIVEUP = -2;
export const REP_DROPPED = -3;

/** Платформа, як її вперше понесли клієнтові (ліва колонка «Принесли»), або як вона виглядала до чергових правок. */
export interface CoreCard {
	positioning: string;
	idea: string;
	/** Як ідея живе — один рядок. */
	how: string;
	name: string;
	slogan: string;
	logo?: LogoSpec;
	/** Знак словами. */
	logoText?: string;
}

/** Після переробки платформи під клієнта: картка команди, на яку лягає його репліка-штамп. */
export interface Stamp {
	round: number;
	/** Репліка клієнта дослівно: взята правка, від якої змінились ідея, назва чи слоган; не змінились — перша з узятих. */
	line: string;
	before: CoreCard;
	after: CoreCard;
	/** Змінились ідея, назва чи слоган — сцену граємо повністю; інакше коротке зведення. */
	full: boolean;
}

/* ─────────── офіс: покращення, події, здоровʼя ─────────── */

export type UpgradeId = 'sofa' | 'coffee' | 'plants' | 'generator';
export const UPGRADES: UpgradeId[] = ['plants', 'coffee', 'sofa', 'generator'];
export const UPGRADE_NAME: Record<UpgradeId, string> = { sofa: 'Диван', coffee: 'Кавоварка', plants: 'Рослини й лампа', generator: 'Генератор' };
/** Що дає — коротко, для рядка в магазині. */
export const UPGRADE_EFFECT: Record<UpgradeId, string> = {
	sofa: 'вихідний знімає більше стресу',
	coffee: 'перша кава дня без стресу',
	plants: 'мораль +1 щоранку',
	generator: 'без світла працюємо як завжди'
};
/** Ціни мають змагатися з ціллю інвестора (12 000 ₴ на ранок восьмого дня). */
export const UPGRADE_COST: Record<UpgradeId, number> = { plants: 1500, coffee: 2500, sofa: 4000, generator: 3000 };

/**
 * Вихідний: скільки знімає стресу, додає моралі й здоровʼя; з диваном — більше.
 * Бриф дає найзавантаженішому близько сорока стресу: вихідний має знімати більше, інакше дбати про команду нема сенсу.
 */
export const REST = { stress: 45, morale: 10, hp: 20 };
export const REST_SOFA = { stress: 60, morale: 15, hp: 30 };
/** Кіт: раз на день, усім. */
export const CAT_MORALE = 2;
export const PLANTS_MORALE = 1;

/** Здоровʼя: щоранку мінус одиниця за стрес від 50 і значно більше від 85 (на межі вигорання); від цього порога й нижче — лікарняний до вихідного. */
export const HP_LOSS = { mid: 1, high: 8 };
export const HP_SICK = 25;

/** Рідкісна подія під час брифу (з третього дня; вимикається в меню «Без тривог»). Без жартів, простими словами. */
export type OfficeEvent = 'alert' | 'blackout';
export const EVENT_FROM_DAY = 3;
/** Шанс кожної події на бриф; за один бриф — не більше однієї. */
export const EVENT_CHANCE: Record<OfficeEvent, number> = { alert: 0.12, blackout: 0.12 };
/** Тривога: стрес кожному й година часу. Без світла (і без генератора) кожен крок довший. */
export const ALERT_STRESS = 4;
export const BLACKOUT_STEPS = 3;
/** Без генератора кожен такий крок — ще й трохи стресу кожному: працюють довше. */
export const BLACKOUT_STRESS = 1;

/** Слоган гри й адреса — на картинці кейсу. */
export const GAME_SLOGAN = 'Ідея була геніальна. До першого кола правок.';
export const GAME_ADDRESS = '8bitagency.duckdns.org';

/** Кейс для борду: що вийшло в підсумку. */
export interface CaseData {
	positioning: string;
	idea?: string;
	/** Як ідея живе — один рядок. */
	how?: string;
	name: string;
	slogan: string;
	logo?: LogoSpec;
	instagram?: { text: string; image?: string };
	youtube?: { text: string; image?: string; scenes: string[] };
	threads?: string[];
}

export interface HistoryEntry {
	case?: CaseData;
	/** «Принесли»: перша версія платформи. У старих сейвах нема — борд показує лише фінал. */
	first?: CoreCard;
	ideaState?: IdeaState;
	/** Репліка чи правка клієнта, що вдарила по ідеї найсильніше, дослівно. */
	killer?: string;
	custom?: boolean;
	day: number;
	client: string;
	business: string;
	name: string;
	verdict: 'ok' | 'reject' | 'dropped';
	paid: number;
	repDelta: number;
}

/** Баланс рахунку: Влад вводить суму з консолі, гра віднімає власні витрати від цієї дати. */
export interface Balance {
	usd: number;
	at: string;
	spent: number;
}

export interface Ledger {
	claude: Balance;
	gemini: Balance;
}

export interface GameState {
	day: number;
	money: number;
	reputation: number;
	/** Стрес (колишнє вигорання): росте від роботи й правок. */
	burnout: Burnout;
	/** Мораль: падає, коли клієнт незадоволений; росте від перемог, похвали, піци. */
	morale: Burnout;
	/** Здоровʼя: падає щоранку від стресу, росте від вихідного; низьке — лікарняний. */
	hp: Burnout;
	/** Хто на лікарняному: поки не дати вихідний, новий бриф не взяти. */
	sick?: Role[];
	/** Куплені покращення офісу. */
	upgrades?: UpgradeId[];
	/** «Без тривог»: тривоги й відключення світла вимкнено. */
	calm?: boolean;
	/** Зерно гри: від нього перші брифи у вхідних. У старих сейвах нема — тоді як раніше, лише від дня. */
	seed?: number;
	perks: Perks;
	team: Record<Role, Staff>;
	/** Хто прийшов просити підвищення (лист чекає відповіді). */
	ask: Role | null;
	/** Годинник у грі: новий день починається о 9:00, бриф просуває час. */
	clock: number;
	/** Чим закінчилась гра, якщо закінчилась. */
	over: 'bankrupt' | 'investor' | null;
	/** Інвестор задоволений: тиждень пройдено в плюс. */
	investorOk: boolean;
	inbox: Brief[];
	/** Брифи, які вже брали (зробили чи кинули): у вхідні не повертаються, поки є нові. */
	taken?: string[];
	history: HistoryEntry[];
	activeRun: string | null;
	/** Бриф у роботі, яким його взяли: якщо все зірветься технічно, він повертається у вхідні. */
	activeBrief?: Brief;
	bankrupt: boolean;
	ledger: Ledger;
}

export interface NamingOption {
	name: string;
	slogan: string;
	why: string;
}

/** Погодження 2 з 3: ідея разом зі своєю назвою і слоганом. */
export interface IdeaBundle {
	idea: string;
	/** Як ідея живе: що людина бачить чи отримує. */
	how: string;
	name: string;
	slogan: string;
	why: string;
	/** По одній короткій репліці колег про цю ідею; якщо рецензія не вдалась — порожньо. */
	remarks?: Partial<Record<'strategist' | 'designer', string>>;
}

/** Значення елемента, яке показується гравцю й клієнту. */
export interface ElementValue {
	id: ElementId;
	text: string;
	details: string[];
	logo?: LogoSpec;
	/** Картинка від Gemini (банер, розкадровка). */
	image?: string;
	rejected?: { text: string; reason: string }[];
	/** Чому так — коротко, для зведення перед клієнтом. */
	why?: string;
	/** Скільки разів переробляли (правки гравця й клієнта). */
	reworks: number;
}

export type RunPhase =
	| 'read'
	| 'huddle'
	| 'position'
	| 'naming'
	| 'pick_position'
	| 'pick_name'
	| 'pick_logo'
	| 'logo'
	| 'player_core'
	| 'rework_core'
	| 'client_core'
	| 'client_decision_core'
	| 'content'
	| 'images'
	| 'player_content'
	| 'rework_content'
	| 'client_content'
	| 'client_decision_content'
	| 'done'
	/** Крок не вдався: бриф чекає «Спробувати ще раз» або «Кинути». Попередня фаза — в RunState.stuck.phase. */
	| 'stuck'
	/** Лишилась для старих архівів: нові брифи сюди не потрапляють. */
	| 'failed';

export type Spot = 'desk' | 'table' | 'board' | 'coffee' | 'away' | 'armchair';

export interface AgentView {
	status: 'idle' | 'thinking' | 'gpt' | 'done' | 'tired';
	spot: Spot;
	burnout: number;
	morale: number;
	hp: number;
	/** Що робить зараз — коротко, для панелі команди. */
	doing: string;
}

export interface Speech {
	seq: number;
	who: Speaker;
	to?: Role;
	text: string;
	kind: 'thought' | 'gpt' | 'client' | 'system';
}

export interface LogEntry {
	seq: number;
	who: Speaker | 'system';
	text: string;
	/** Розгорнуто: що саме видав агент (для ланцюжка думок). */
	more?: string[];
	/** Підсумок вердикту: бічна панель не показує його, поки клієнт не договорив. */
	spoiler?: boolean;
}

export interface ClientVerdict {
	stage: 'core' | 'content';
	round: number;
	reaction: string;
	/** Короткі репліки-доїбки над головою, до 60 знаків. */
	lines: string[];
	demands: string[];
	/** Які з вимог «кринжові» (вбивають ідею) — гравцю не показуємо, рахує настрій. */
	cringe?: number[];
	/** Тип кожної вимоги: air — смакова дрібниця, question — тупе питання, fear — страх. */
	kinds?: string[];
	/** Які вимоги гравець узяв у роботу. */
	picked?: number[];
	verdict: 'ok' | 'rework' | 'reject';
	mood: number;
	/** Якою клієнт побачив команду (знімок перед його відповіддю). Нема — рахуємо як 'normal'. */
	vibe?: Vibe;
	energy?: number;
	/** Скільки правок обовʼязкові цього кола (рахує код, не модель). */
	need?: number;
	/** Чи мусить серед узятих бути кринжова. */
	needCringe?: boolean;
	/** Клієнт своїми словами: скільки бере й чому («ви такі позитивні…» / «ви ще й сонні мухи…»). Остання з lines. */
	vibeLine?: string;
	/** Котре це коло з скількох: рахує й те, що клієнт додав, коли його не почули. */
	rounds?: number;
	/** Зайве коло на цьому етапі вже використано: ще одного не буде, бракує обовʼязкових — він допише їх сам. */
	extra?: boolean;
	/** Після вибору гравця: які правки він дописав у список сам, бо вдруге його не почули. Вони вже в picked. */
	forced?: number[];
	/** Після вибору гравця: клієнта почули. Так — відкинуті правки зникають назавжди; ні — ще коло, і вони повертаються зліші. */
	satisfied?: boolean;
	/** Що змінилось у переробці після цього кола — для штампа й пошуку правки-вбивці. */
	hit?: ElementId[];
	/** Рівень 2: порадник після вибору гравця додав або переписав одну правку (вона вже в demands і picked). */
	adviser?: { who: string; line: string; index: number; mode: 'add' | 'change' };
	/** Рівень 3: чия кожна вимога — 0 клієнт, 1 другий (brief.second). */
	by?: (0 | 1)[];
	/** Рівень 3: пара вимог, що суперечать одна одній, — узяти можна лише одну з них. */
	clash?: [number, number];
}

export interface RunResult {
	verdict: 'ok' | 'reject' | 'dropped';
	paid: number;
	/** Розшифровка оплати: за що саме гроші. */
	pay: { label: string; amount: number }[];
	repDelta: number;
	/** Застаріле: число якості більше не показуємо, лишилось у старих архівах. */
	quality?: number;
	ideaState?: IdeaState;
	killer?: string;
	/** «Принесли»: перша версія платформи. */
	first?: CoreCard;
	/** Технічний збій: день не минув, бриф повернувся у вхідні, передплату забрано назад. */
	technical?: boolean;
	notes: string[];
	burnoutDelta: Burnout;
	moraleDelta: Burnout;
}

/** Розбір брифу стратегинею (Four Points). */
export interface Strategy {
	problem: string;
	insight: string;
	advantage: string;
	direction: string;
}

export interface Task {
	stage: 'platform' | 'comms';
	label: string;
	done: number;
	total: number;
	/** Коли почався поточний крок (мс) і скільки він приблизно триває. */
	at: number;
	pace: number;
}

export type StepKey = 'strategy' | 'name' | 'logo' | 'you_core' | 'client_core' | 'content' | 'you_content' | 'client_content' | 'done';

/** Що сталося на етапі — щоб можна було повернутись і переглянути. */
export interface StepRecord {
	key: StepKey;
	lines: string[];
	logos?: LogoSpec[];
}

export interface RunState {
	id: string;
	brief: Brief;
	phase: RunPhase;
	status: string;
	paused: boolean;
	agents: Record<Role, AgentView>;
	clientInOffice: boolean;
	elements: Partial<Record<ElementId, ElementValue>>;
	strategy: Strategy | null;
	steps: StepRecord[];
	/** Годинник у грі (години, можуть перейти за 24 — це вже ніч і наступний ранок). */
	clock: number;
	/** Скільки ще разів можна попросити нові назви. */
	rerolls: number;
	/** Що змінилось у останній переробці — позначка «нове» у зведенні. */
	changed: ElementId[];
	/** Поточна робота між рішеннями гравця: прогрес по кроках для смужки справа. */
	task: Task | null;
	/** Варіанти назви й слогана, з яких обирає гравець. */
	options: NamingOption[];
	/** Три ідеї з назвою і слоганом на вибір керівнику; options дублює їхні назви для старого вікна. */
	bundles?: IdeaBundle[];
	/** Три позиціонування на вибір керівнику; інсайт і напрям обраного стають стратегією. */
	posOptions?: { text: string; role: string; enemy: string; why: string; insight?: string; direction?: string }[];
	/** Три знаки на вибір керівнику. */
	logoOptions?: { concept: string; logo: LogoSpec; why: string }[];
	/** Чи ще можна дати раунд правок на поточному етапі. */
	editAvailable: boolean;
	clientRound: number;
	speech: Speech[];
	log: LogEntry[];
	verdicts: ClientVerdict[];
	result: RunResult | null;
	error: string | null;
	/** Платформа, як її вперше понесли клієнтові. */
	first?: CoreCard;
	/** Стан ідеї: відомий після того, як клієнт прийняв платформу. */
	ideaState?: IdeaState;
	killer?: string;
	/** Остання переробка платформи під клієнта: що було й що стало. */
	stamp?: Stamp;
	/** Крок не вдався (phase 'stuck'): що робили й чому стали. */
	stuck?: { phase: RunPhase; status: string; message: string; code?: 'model' | 'limit' };
	/**
	 * Сервер справді чекає рішення гравця. Після вибору фаза ще мить та сама (пауза, тривога, наступний крок не почався),
	 * і без цієї позначки вікно відкрилось би вдруге.
	 */
	asking?: boolean;
	/** Подія в офісі просто зараз. */
	event?: { kind: OfficeEvent; generator?: boolean };
	/** Сервер перезапустився, і бриф відновлюється з журналу: бабли й звуки мовчать. */
	replaying?: boolean;
	demo: boolean;
	calls: number;
	costUsd: number;
	imagesUsd: number;
}

/** Платформу клієнт приймає на 3-му колі, комунікацію — на 2-му: два кола «доїбок», потім «так». */
/** Скільки ігрових годин займає один крок команди: повний бриф з усіма колами — від ранку до наступного ранку. */
export const STEP_HOURS = 1;
export const DAY_START = 9;

/** Рішення гравця у брифі: тіло POST /api/runs/[id]/act. */
export type PlayerAct =
	| { action: 'pick'; index: number }
	| { action: 'more' }
	| { action: 'submit' }
	| { action: 'edit'; notes: string[] }
	/** Які правки клієнта беремо. Порожньо — лише коли обовʼязкових нуль. Без picks — усі. */
	| { action: 'retry'; picks?: number[] }
	| { action: 'giveup' }
	| { action: 'continue' }
	| { action: 'feedback'; notes: string[] }
	| { action: 'pause'; on: boolean }
	/** Крок не вдався: спробувати ще раз. */
	| { action: 'again' }
	| { action: 'drop' };

/** Дії поза брифом: тіло POST /api/game. */
export type GameAct =
	| { action: 'rest' | 'reset' }
	| { action: 'balance'; provider: 'claude' | 'gemini'; usd: number }
	| { action: 'perk'; kind: 'coffee' | 'pizza' | 'praise' | 'cat'; role?: Role }
	| { action: 'answer'; yes: boolean }
	| { action: 'buy'; item: UpgradeId }
	| { action: 'calm'; on: boolean };

/** Що сторінка отримує разом із грою. */
export interface Access {
	/** Режим власника: можна міняти баланс API, ліміт брифів на день не діє. */
	owner: boolean;
	/** Скільки брифів ще можна взяти сьогодні; null — без ліміту (власник, демо). */
	briefsLeft: number | null;
}

export const MAX_CLIENT_ROUNDS = 3;
export const COMMS_ROUNDS = 2;
export const EDIT_SLOTS = 3;
