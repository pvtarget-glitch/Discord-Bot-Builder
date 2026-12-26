import { Dict, normalizeFlow } from "./model";
import { check, id } from "../security";
export const catalog = [
  {
    id: "tickets",
    name: "Система тикетов",
    fields: ["categoryId", "moderatorRole"],
  },
  { id: "roles", name: "Меню выдачи ролей", fields: ["roleId"] },
  {
    id: "welcome",
    name: "Приветствие и автороль",
    fields: ["channelId", "roleId"],
  },
  {
    id: "applications",
    name: "Заявки и модерация",
    fields: ["categoryId", "moderatorRole"],
  },
  { id: "warns", name: "Предупреждения", fields: ["moderatorRole"] },
];
type Step = [string, Dict];
export const line = (steps: Step[]) => {
  const nodes = [
    { id: "start", type: "TRIGGER", data: {}, position: { x: 50, y: 80 } },
    ...steps.map(([type, data], i) => ({
      id: "s" + (i + 1),
      type,
      data,
      position: { x: 50 + 220 * (i + 1), y: 80 },
    })),
  ];
  return {
    nodes,
    edges: nodes.slice(1).map((n, i) => ({
      source: nodes[i].id,
      target: n.id,
      sourceHandle: "next",
    })),
  };
};
export function presets(which: string, m: Dict, language: "ru" | "en" = "ru") {
  const say = (ru: string, en: string) => (language === "en" ? en : ru);
  const spec = catalog.find((c) => c.id === which);
  check(
    spec &&
      spec.fields.every((k) => id(m[k])) &&
      Object.keys(m).every((k) => spec.fields.includes(k)),
    "Map all preset fields",
  );
  const flow = (
    name: string,
    triggerType: string,
    triggerConfig: Dict,
    steps: Step[],
    roles: string[] = [],
  ) =>
    normalizeFlow({
      name,
      triggerType,
      triggerConfig,
      enabled: true,
      flowGraph: line(steps),
      allowedRoleIds: roles,
    });
  const reply = (text: string, buttons?: any[]): Step => [
    "SEND_MESSAGE",
    { mode: "reply", text, ...(buttons && { buttons }) },
  ];
  const button = (customId: string, label: string) => ({ customId, label });
  const channel = (name: string): Step => [
    "CREATE_CHANNEL",
    { name, categoryId: m.categoryId, moderatorRoleIds: [m.moderatorRole] },
  ];
  const slash = (name: string) => ({
    name,
    description: name + " · Discord Bot Builder",
  });
  if (which === "tickets")
    return [
      flow(
        say("Панель тикетов", "Ticket panel"),
        "SLASH_COMMAND",
        slash("ticket"),
        [
          reply(say("Открыть личный тикет", "Open a private ticket"), [
            button("ticket-open", say("Создать тикет", "Create ticket")),
          ]),
        ],
      ),
      flow(
        say("Создание тикета", "Create ticket"),
        "COMPONENT_BUTTON",
        { customId: "ticket-open" },
        [
          channel("ticket-{{user.username}}"),
          [
            "SEND_MESSAGE",
            {
              mode: "channel",
              channelId: "{{steps.s1.data.id}}",
              text: say(
                "Тикет создан для {{user.username}}",
                "Ticket created for {{user.username}}",
              ),
              buttons: [button("ticket-close", say("Закрыть", "Close"))],
            },
          ],
          [
            "SEND_MESSAGE",
            {
              mode: "ephemeral",
              text: say(
                "Тикет: <#{{steps.s1.data.id}}>",
                "Ticket: <#{{steps.s1.data.id}}>",
              ),
            },
          ],
        ],
      ),
      flow(
        say("Закрытие тикета", "Close ticket"),
        "COMPONENT_BUTTON",
        { customId: "ticket-close" },
        [
          reply(say("Закрываю тикет", "Closing the ticket")),
          ["DELETE_CHANNEL", {}],
        ],
      ),
    ];
  if (which === "roles")
    return [
      flow(say("Меню ролей", "Role panel"), "SLASH_COMMAND", slash("roles"), [
        reply(say("Настройка роли", "Manage your role"), [
          button("role-add", say("Получить роль", "Add role")),
          button("role-remove", say("Снять роль", "Remove role")),
        ]),
      ]),
      ...["add", "remove"].map((k) =>
        flow(
          say(k === "add" ? "Добавление роли" : "Снятие роли", "Role " + k),
          "COMPONENT_BUTTON",
          { customId: "role-" + k },
          [
            [k === "add" ? "ADD_ROLE" : "REMOVE_ROLE", { roleId: m.roleId }],
            [
              "SEND_MESSAGE",
              {
                mode: "ephemeral",
                text: say("Роль обновлена", "Role updated"),
              },
            ],
          ],
        ),
      ),
    ];
  if (which === "welcome")
    return [
      flow(say("Приветствие", "Welcome"), "EVENT_MEMBER_JOIN", {}, [
        ["ADD_ROLE", { roleId: m.roleId }],
        [
          "SEND_MESSAGE",
          {
            mode: "channel",
            channelId: m.channelId,
            text: say(
              "Добро пожаловать, {{user.displayName}}!",
              "Welcome, {{user.displayName}}!",
            ),
          },
        ],
      ]),
    ];
  if (which === "applications")
    return [
      flow(
        say("Новая заявка", "Application"),
        "SLASH_COMMAND",
        slash("apply"),
        [
          [
            "SHOW_MODAL",
            {
              customId: "apply-submit",
              title: say("Заявка", "Application"),
              fields: [
                {
                  id: "reason",
                  label: say(
                    "Почему вы хотите присоединиться?",
                    "Why would you like to join?",
                  ),
                  style: "paragraph",
                },
              ],
            },
          ],
        ],
      ),
      flow(
        say("Рассмотрение заявки", "Review application"),
        "COMPONENT_MODAL",
        { customId: "apply-submit" },
        [
          channel("application-{{user.username}}"),
          [
            "SEND_MESSAGE",
            {
              mode: "channel",
              channelId: "{{steps.s1.data.id}}",
              text: say(
                "Заявка от {{user.username}}: {{modal.reason}}",
                "Application from {{user.username}}: {{modal.reason}}",
              ),
              buttons: [
                button("apply-yes", say("Принять", "Accept")),
                button("apply-no", say("Отклонить", "Decline")),
              ],
            },
          ],
          [
            "SEND_MESSAGE",
            {
              mode: "ephemeral",
              text: say(
                "Заявка передана на рассмотрение",
                "Application submitted for review",
              ),
            },
          ],
        ],
      ),
      ...["yes", "no"].map((k) =>
        flow(
          say(
            k === "yes" ? "Принятие заявки" : "Отклонение заявки",
            "Decision " + k,
          ),
          "COMPONENT_BUTTON",
          { customId: "apply-" + k },
          [
            [
              "EDIT_MESSAGE",
              {
                text:
                  k === "yes"
                    ? say("Заявка принята", "Application accepted")
                    : say("Заявка отклонена", "Application declined"),
              },
            ],
            reply(say("Решение сохранено", "Decision saved")),
          ],
          [m.moderatorRole],
        ),
      ),
    ];
  return [
    flow(
      say("Предупреждение участнику", "Warn member"),
      "SLASH_COMMAND",
      {
        ...slash("warn"),
        options: [
          {
            name: "member",
            description: say("Участник", "Member"),
            type: "USER",
            required: true,
          },
        ],
      },
      [
        [
          "MATH_VARIABLE",
          {
            scope: "user",
            key: "warns",
            userId: "{{args.member}}",
            operation: "+",
            value: "1",
          },
        ],
        reply(
          say(
            "Предупреждений: {{steps.s1.data}}",
            "Warnings: {{steps.s1.data}}",
          ),
        ),
      ],
      [m.moderatorRole],
    ),
  ];
}
