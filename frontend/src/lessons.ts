import { tr } from "./i18n";
import { blank, type D } from "./lib";

export const lessons = [
  {
    key: "hello",
    number: "01",
    label: "Первая команда",
    title: "Поздоровайтесь по имени",
    command: "/hello",
    time: "3 минуты",
    intro:
      "Участник вводит команду, а бот подставляет имя автора в ответ. Эту цепочку из двух блоков удобно собрать первой.",
    chain: ["Команда /hello", "Сообщение", "Привет, Sample!"],
    steps: [
      [
        "Найдите начало",
        "В тренажёре уже есть два соединённых блока. «Триггер» отвечает за то, когда запустится сценарий. В «Настройки сценария и триггера» указано имя hello, без косой черты.",
      ],
      [
        "Измените ответ",
        "Нажмите блок «Сообщение». В поле «Текст сообщения» напишите: Рады видеть, {{user.username}}! Текст в двойных скобках заменится именем участника.",
      ],
      [
        "Проверьте результат",
        "Нажмите «Тестовый запуск». В трассировке под холстом ищите «Рады видеть, Sample!». Sample — это тестовый участник, в Discord ничего не отправлено.",
      ],
    ],
  },
  {
    key: "branch",
    number: "02",
    label: "Условие и две ветки",
    title: "Спросите, кто придёт",
    command: "/checkin",
    time: "5 минут",
    intro:
      "Одна команда, два ответа: результат зависит от того, введёт ли участник yes в поле value. Так работают развилки.",
    chain: ["Команда /checkin", "value равно yes?", "Да / Нет"],
    steps: [
      [
        "Проследите за параметром",
        "Откройте настройки триггера. У команды checkin есть обязательная текстовая опция value. В блоке «Условие» слева стоит {{args.value}}, справа — yes, сравнение — EQUALS.",
      ],
      [
        "Проследите обе связи",
        "Верхний выход true ведёт к подтверждению, нижний false — к отказу. Чтобы соединять свои блоки, тяните правую точку одного в левую точку другого. Добавить блок можно кнопкой палитры.",
      ],
      [
        "Проверьте оба ответа",
        "В тренажёре нажмите «Подставить yes», затем «Тестовый запуск». Повторите с no. Трасса должна пройти один ответ, а не оба; это та же логика, что у настоящего сценария.",
      ],
    ],
  },
  {
    key: "tickets",
    number: "03",
    label: "Готовый шаблон",
    title: "Откройте первый тикет",
    command: "/ticket",
    time: "4 минуты",
    intro:
      "Шаблон — это набор связанных сценариев. Например, команда показывает кнопку, а нажатие кнопки запускает другой сценарий.",
    chain: ["Команда /ticket", "Создать тикет", "Закрытый канал"],
    steps: [
      [
        "Выберите тестовый сервер",
        "Галочка «Система тикетов» в мастере только отмечает набор. Пока вы не установили его в конкретном сервере, команда /ticket не появится.",
      ],
      [
        "Свяжите категорию и роль",
        "Откройте «Шаблоны» → «Система тикетов» → «Настроить шаблон». Выберите категорию для личных каналов и роль людей, которые обрабатывают тикеты. Не выбирайте общую роль всех участников.",
      ],
      [
        "Установите и попробуйте",
        "«Установить сценарии» создаёт уже включённые сценарии на выбранном сервере. Делайте это только для теста, который готовы запустить. В Discord введите /ticket, нажмите «Создать тикет». Откроется личный канал; результат выполнения появится в «Журнале».",
      ],
    ],
  },
  {
    key: "buttons",
    number: "04",
    label: "Меню и кнопки с ветками",
    title: "Соберите интерактивное меню",
    command: "/menu",
    time: "6 минут",
    intro:
      "Одна команда показывает кнопки и меню выбора. Каждый выход ведёт к своему ответу; ожидание нажатия не блокирует сценарий.",
    chain: ["Команда /menu", "Кнопки и меню", "Ответ выбранной ветки"],
    steps: [
      [
        "Найдите выходы",
        "На блоке «Сообщение» есть выходы двух кнопок и трёх пунктов меню. Перетащите выход нужного пункта на сообщение. Вариант без собственной связи может идти в «Иначе».",
      ],
      [
        "Попробуйте выбор",
        "Нажмите «Проверить: /menu». Команда только показывает меню. Затем проверьте каждый пункт или кнопку отдельно: трасса начинается с выбранного ответа, не с команды.",
      ],
      [
        "Добавьте пункт",
        "Добавьте пункт в инспекторе и соедините его выход с ответом. Не нужны сравнения one и two и ручной Custom ID. Перед сохранением проверьте все ветки.",
      ],
    ],
  },
  {
    key: "multiflow",
    number: "05",
    label: "Триггеры и вызовы сценариев",
    title: "Переиспользуйте общую логику",
    command: "/reuse · /reuse-again",
    time: "7 минут",
    intro:
      "Две независимые команды используют общий вызываемый сценарий. Он изменяет тестовую переменную, управление возвращается в вызывающую цепочку.",
    chain: ["Две команды", "Выполнить другой сценарий", "Разные ответы"],
    steps: [
      [
        "Выберите точку входа",
        "На холсте два триггера. Нажмите любой из них и настройте имя команды. Каждый вызов стартует только в своей ветке.",
      ],
      [
        "Подключите общий сценарий",
        "В блоке «Выполнить другой сценарий» выбран учебный счётчик. Для теста он существует только в тренажёре; при сохранении будут созданы два выключенных черновика.",
      ],
      [
        "Проверьте возврат",
        "Проверьте /reuse и /reuse-again. Трасса включает шаги общего счётчика и ответ из выбранной ветки. Для реального запуска сначала включите вызываемый сценарий, затем оба входа основного.",
      ],
    ],
  },
] as const;
export type Practice = "hello" | "branch" | "buttons" | "multiflow";
export const practiceMainId = "f0000000-0000-4000-8000-000000000001";
const helperId = "f0000000-0000-4000-8000-000000000002";
export const isPractice = (s: unknown): s is Practice =>
  s === "hello" || s === "branch" || s === "buttons" || s === "multiflow";
export function lessonCompanions(kind: Practice): { id: string; flow: D }[] {
  if (kind !== "multiflow") return [];
  return [
    {
      id: helperId,
      flow: {
        ...blank(),
        name: tr("Практика: общий счётчик"),
        enabled: true,
        triggerType: "CALLABLE",
        triggerConfig: { name: tr("Увеличить счётчик") },
        flowGraph: {
          nodes: [
            {
              id: "countEntry",
              type: "TRIGGER",
              data: {},
              position: { x: 50, y: 80 },
            },
            {
              id: "increment",
              type: "MATH_VARIABLE",
              data: {
                scope: "guild",
                key: "practice_counter",
                operation: "+",
                value: "1",
              },
              position: { x: 310, y: 80 },
            },
          ],
          edges: [
            { source: "countEntry", target: "increment", sourceHandle: "next" },
          ],
        },
      },
    },
  ];
}
export function exercise(kind: Practice): D {
  if (kind === "hello")
    return {
      ...blank(),
      name: tr("Практика: приветствие"),
      description: tr("Учебная команда с подстановкой имени."),
      enabled: false,
    };
  const n = (id: string, type: string, x: number, y: number, data: D = {}) => ({
    id,
    type,
    position: { x, y },
    data,
  });
  const edge = (source: string, target: string, sourceHandle = "next") => ({
    source,
    target,
    sourceHandle,
  });
  if (kind === "buttons") {
    const label = (s: string) => tr(s);
    return {
      ...blank(),
      name: tr("Практика: интерактивное меню"),
      enabled: false,
      triggerConfig: { name: "menu", description: tr("Открыть учебное меню") },
      flowGraph: {
        nodes: [
          n("start", "TRIGGER", 10, 150),
          n("menu", "SEND_MESSAGE", 250, 70, {
            mode: "reply",
            text: tr("Выберите действие:"),
            buttons: [
              { customId: "btn-info", label: label("Информация") },
              { customId: "btn-ping", label: label("Проверка") },
            ],
            select: {
              customId: "choose",
              placeholder: label("Выберите…"),
              options: [
                { label: label("Первый"), value: "one" },
                { label: label("Второй"), value: "two" },
                { label: label("Третий"), value: "three" },
              ],
            },
          }),
          n("info", "SEND_MESSAGE", 570, 0, {
            mode: "reply",
            text: tr("Информация о боте"),
          }),
          n("ping", "SEND_MESSAGE", 570, 110, { mode: "reply", text: "Pong!" }),
          n("one", "SEND_MESSAGE", 570, 220, {
            mode: "reply",
            text: tr("Выбран первый пункт"),
          }),
          n("two", "SEND_MESSAGE", 570, 330, {
            mode: "reply",
            text: tr("Выбран второй пункт"),
          }),
          n("three", "SEND_MESSAGE", 570, 440, {
            mode: "reply",
            text: tr("Выбран третий пункт"),
          }),
        ],
        edges: [
          edge("start", "menu"),
          edge("menu", "info", "btn:btn-info"),
          edge("menu", "ping", "btn:btn-ping"),
          edge("menu", "one", "opt:one"),
          edge("menu", "two", "opt:two"),
          edge("menu", "three", "default"),
        ],
      },
    };
  }
  if (kind === "multiflow")
    return {
      ...blank(),
      name: tr("Практика: два входа"),
      enabled: false,
      triggerConfig: { name: "reuse", description: tr("Первая команда") },
      flowGraph: {
        nodes: [
          n("start", "TRIGGER", 10, 60),
          n("again", "TRIGGER", 10, 240, {
            triggerType: "SLASH_COMMAND",
            triggerConfig: {
              name: "reuse-again",
              description: tr("Дополнительная команда"),
            },
          }),
          n("callFirst", "CALL_FLOW", 270, 60, {
            flowId: helperId,
            entryId: "countEntry",
          }),
          n("callAgain", "CALL_FLOW", 270, 240, {
            flowId: helperId,
            entryId: "countEntry",
          }),
          n("replyFirst", "SEND_MESSAGE", 540, 60, {
            mode: "reply",
            text: tr("Первый вход: счётчик {{var.guild.practice_counter}}"),
          }),
          n("replyAgain", "SEND_MESSAGE", 540, 240, {
            mode: "reply",
            text: tr("Второй вход: счётчик {{var.guild.practice_counter}}"),
          }),
        ],
        edges: [
          edge("start", "callFirst"),
          edge("callFirst", "replyFirst"),
          edge("again", "callAgain"),
          edge("callAgain", "replyAgain"),
        ],
      },
    };
  return {
    ...blank(),
    name: tr("Практика: встреча"),
    description: tr("Две ветки ответа на параметр команды."),
    enabled: false,
    triggerConfig: {
      name: "checkin",
      description: tr("Отметиться на встрече"),
      options: [
        {
          name: "value",
          description: tr("Введите yes или no"),
          type: "STRING",
          required: true,
        },
      ],
    },
    flowGraph: {
      nodes: [
        n("start", "TRIGGER", 20, 135),
        n("choice", "CONDITION", 235, 135, {
          operator: "EQUALS",
          left: "{{args.value}}",
          right: "yes",
        }),
        n("yes", "SEND_MESSAGE", 455, 65, {
          mode: "reply",
          text: tr("До встречи, {{user.username}}!"),
        }),
        n("no", "SEND_MESSAGE", 455, 215, {
          mode: "reply",
          text: tr("В другой раз, {{user.username}}."),
        }),
      ],
      edges: [
        edge("start", "choice"),
        edge("choice", "yes", "true"),
        edge("choice", "no", "false"),
      ],
    },
  };
}
