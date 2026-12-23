# Деплой і перевірка

Секретів тут нема: значення — у Coolify, у локальному `.env` (не в git) або в змінних середовища сесії.

## Де живе гра

- Адреса: https://8bitagency.91.99.8.73.sslip.io (HTTPS від Let's Encrypt через Traefik). Вхід вільний: пароль вимкнено, доки не задано `GAME_PASSWORD`.
- Coolify: проєкт `myvjs2gabizimsezjwrxwdzu`, застосунок `8bitagency`, uuid `6nhhj4epymmejq04xjg2kymr`.
  Public repository https://github.com/zimavlad/8bitagency, гілка за останнім записом `claude/8bit-agency-simulation-VlcSI`
  (нова робота лежить в іншій, `claude/sweet-shannon-i2sfu7`),
  build pack `dockerfile`, порт 3000 (на хост не пробрасується).
- Том `6nhhj4epymmejq04xjg2kymr-data` → `/data`: сейви `players/`, журнали `journal/`, архів `runs/`, картинки `images/`, база знань `knowledge/<роль>/`.
  На хості: `/var/lib/docker/volumes/6nhhj4epymmejq04xjg2kymr-data/_data`.

## Змінні (лише назви)

`ANTHROPIC_API_KEY`, `GAME_PASSWORD`, `DATA_DIR=/data`, `PORT=3000`, `HOST=0.0.0.0`,
`PROTOCOL_HEADER=x-forwarded-proto`, `HOST_HEADER=x-forwarded-host`, `ADDRESS_HEADER=x-forwarded-for`, `XFF_DEPTH=1`.
Необовʼязкові: `GEMINI_API_KEY` (картинки), `AGENCY_MODEL`, `CREATIVE_MODEL`, `REVIEW_MODEL`, `CLIENT_MODEL`, `GPT_MODEL`.

Гроші й доступ (усі необовʼязкові, після зміни потрібен перезапуск):

| Змінна | Що робить | Якщо не задано |
|---|---|---|
| `OWNER_KEY` | Ключ для сторінки `/owner`, від 8 знаків (краще 20+) | береться `ADMIN_TOKEN`; нема й його — баланс у грі не змінити |
| `ADMIN_TOKEN` | Логи, архів і база знань через `/api/admin/*`, від 16 знаків | адмінка закрита |
| `DAILY_USD_CAP` | Скільки доларів на добу сервер витрачає на моделі й картинки, на всіх | 10 |
| `PLAYER_BRIEFS_PER_DAY` | Скільки брифів на добу бере один гравець | 5 |
| `MAX_ACTIVE_RUNS` | Скільки брифів іде одночасно на всьому сервері | 6 |

`0` в останніх трьох — зовсім не можна; порожнє чи не число — значення з таблиці.

### Режим власника

Відкрити `/owner`, ввести ключ. Режим діє 30 днів у цьому браузері: можна міняти баланс API, ліміт брифів
на гравця не діє (денна сума сервера діє). «Вийти» прибирає режим лише в цьому браузері; щоб закрити всюди —
змінити `OWNER_KEY`. Після 10 помилок з однієї адреси вхід закрито на 15 хвилин.

### Як рахується денна сума

Файл `/data/limits.json`: витрачено за добу, скільки брифів узято. Обнуляється опівночі за Києвом, перезапуск
переживає. Новий бриф не дають, якщо витрачене плюс по $1 на кожен бриф, що йде, перевищить межу (кожен старт рахується
щонайменше за $0.10). Запит, обірваний посеред відповіді, теж платний, а ціни вже не скаже: за нього в денну суму
йде оцінка від $0.03 до $0.30, і лічильник балансу в грі її не показує. Бриф, що вже
йде, при досягненні межі чекає до завтра. Без ключа Claude (демо) діє лише `MAX_ACTIVE_RUNS`.
Щоб відкрити гру раніше — підняти `DAILY_USD_CAP`. Це запобіжник гри, а не провайдера: місячний ліміт у консолях
Anthropic і Google варто поставити окремо.

## Демо-копія

Окремий застосунок Coolify `8bitagency-demo`, uuid `eeroosvbeh6ctgookrhpxpyd`, https://8bitagency-demo.91.99.8.73.sslip.io.
Гілка `claude/sweet-shannon-i2sfu7`, свій том `/data`, памʼять до 512 МБ. Ключів ШІ в ньому нема й не має бути: грає
підставна модель, грошей не коштує. Піднято 23.12.2026 з дозволу Влада. Оновити: той самий виклик `deploy` з цим uuid.
Основної гри копія не торкається.

## Деплой

Автодеплою нема, і Coolify збирає лише ту гілку, що стоїть у його налаштуваннях. Перед деплоєм звір її:
`GET …/applications/6nhhj4epymmejq04xjg2kymr` → `git_branch`. Якщо там не гілка з новою роботою, деплой викладе стару гру.
Два шляхи, обирає Влад: перемкнути Coolify (`PATCH …/applications/6nhhj4epymmejq04xjg2kymr {"git_branch":"claude/sweet-shannon-i2sfu7"}`)
або влити нову роботу в ту гілку, яку він збирає. Далі, після push:

    curl -X POST -H "Authorization: Bearer $COOLIFY_TOKEN" "$COOLIFY_API_URL/api/v1/deploy?uuid=6nhhj4epymmejq04xjg2kymr"
    # далі GET $COOLIFY_API_URL/api/v1/deployments/<deployment_uuid> до status=finished

Збірка ~30 с, простій 15–20 с. Бриф, що йде, після редеплою продовжується з того самого місця (журнал `/data/journal/`);
якщо журнал від іншої версії гри або його ще нема (перший деплой із журналами) — повертається у вхідні без втрат. Том `/data` має бути постійним.
Перенос у `main`: спершу `PATCH …/applications/6nhhj4epymmejq04xjg2kymr {"git_branch":"main"}`, потім деплой.

API Coolify — https://coolify.91.99.8.73.sslip.io (домен Coolify увімкнено 04.10.2026). Через `http://…:8000`
хмарна сесія Claude Code деплоїти не може: її проксі не передає заголовок `Authorization` незахищеним зʼєднанням.
Вхід за паролем у гру зараз вимкнено (змінну `GAME_PASSWORD` прибрано на прохання Влада).

## База знань

    scp файл.pdf root@91.99.8.73:/var/lib/docker/volumes/6nhhj4epymmejq04xjg2kymr-data/_data/knowledge/strategist/

Ролі: `strategist`, `copywriter`, `designer`. Підхоплюється без перезапуску.

## Живі перевірки на справжньому Claude

    LIVE_CLAUDE=1 ANTHROPIC_API_KEY=… npx vitest run src/lib/server/game/live-full.test.ts  # повний бриф, ~$0.4, ~2 хв

## Граблі

- Описи полів (`description`) у JSON-схемі на моделях 5.5 дають `stop_reason: refusal` з порожньою
  відповіддю. Схема йде в API без описів (`bare()`), підказка про поля — текстом у запиті (`guide()`).
- Поле `drafts` першим у JSON-схемі — теж `refusal` на обох моделях (16.10, ідея й назви). Чорнові ходи — у полі `variants`.
  Якщо найсильніша модель все ж відмовить, рушій повторює хід на основній (`refusal_fallback` у логах).
