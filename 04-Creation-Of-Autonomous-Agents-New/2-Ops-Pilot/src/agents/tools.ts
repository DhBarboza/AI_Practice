import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  MemoryFactSchema,
  MemoryUserIdSchema,
} from "../memory/memory-store.js";
import type { MemoryStore } from "../memory/memory-store.js";
import {
  ApprovalContextSchema,
  ApprovalIntentOutcomeSchema,
} from "./types.js";
import type { ApprovalContext, ApprovalIntentProposal } from "./types.js";
import { defaultOpsStore } from "./store.js";
import { fetchProviderStatus, ProviderSchema } from "./provider-status.js";
import {
  AlertSchema,
  AlertFilterStatusSchema,
  IncidentFilterSchema,
  IncidentSeveritySchema,
  IncidentSchema,
  RunbookSchema,
} from "./types.js";
import type { OpsStore } from "./store.js";

export type ToolCallLimiter = (
  name: string,
  args: Record<string, unknown>,
) => boolean;

export interface ChatMemoryContext {
  memoryStore: MemoryStore;
  userId: string;
}

const listAlertsInputSchema = z
  .object({
    status: AlertFilterStatusSchema.optional().describe(
      "Filter alerts by firing, resolved, or all; omitted means all alert statuses.",
    ),
  })
  .strict();
const openIncidentInputSchema = z
  .object({
    title: z.string().trim().min(1).describe("Short, factual incident title."),
    service: z
      .string()
      .trim()
      .min(1)
      .describe("Exact name of a known service, such as Checkout or Payments."),
    severity: IncidentSeveritySchema.describe(
      "Incident severity: critical, high, medium, or low.",
    ),
  })
  .strict();
const resolveIncidentInputSchema = z
  .object({
    id: z.string().trim().min(1).describe("ID of an existing open incident."),
  })
  .strict();
const listIncidentsInputSchema = z
  .object({
    status: IncidentFilterSchema.optional().describe(
      "Incident status to list: open, resolved, or all; defaults to open.",
    ),
  })
  .strict();
const consultRunbookInputSchema = z
  .object({
    service: z
      .string()
      .trim()
      .min(1)
      .describe("Name of the service whose operational runbook is needed."),
  })
  .strict();
const checkProviderStatusInputSchema = z
  .object({
    provider: ProviderSchema.default("github").describe(
      "Provedor cuja página pública consultar: github ou cloudflare. Se omitido, usa github.",
    ),
  })
  .strict();
const forgetPreferenceInputSchema = z
  .object({
    fact: MemoryFactSchema.describe(
      "The exact saved preference or fact to forget.",
    ),
  })
  .strict();

export function createForgetPreferenceTool(
  memoryContext: ChatMemoryContext,
  allowToolCall?: ToolCallLimiter,
) {
  const userId = MemoryUserIdSchema.parse(memoryContext.userId);
  return tool(
    async ({ fact }) => {
      if (allowToolCall && !allowToolCall("forget_preference", { fact })) {
        return "Iteration limit reached; this tool call was not executed.";
      }
      const forgotten = await memoryContext.memoryStore.forget(userId, fact);
      return JSON.stringify(
        z.object({ forgotten: z.boolean() }).parse({ forgotten }),
      );
    },
    {
      name: "forget_preference",
      description:
        "Esquece uma preferência salva exata do usuário atual. Use quando ele pedir para remover uma preferência ou fato memorizado. Informe somente o texto exato a esquecer; retorna forgotten=true somente se o fato foi removido.",
      schema: forgetPreferenceInputSchema,
    },
  );
}

export function createOpsTools(
  store: OpsStore = defaultOpsStore,
  allowToolCall?: ToolCallLimiter,
  doFetch: typeof fetch = fetch,
  approvalContextInput?: ApprovalContext,
) {
  const isAllowed = (name: string, args: Record<string, unknown>) =>
    allowToolCall?.(name, args) ?? true;
  const approvalContext =
    approvalContextInput === undefined
      ? undefined
      : ApprovalContextSchema.parse(approvalContextInput);

  async function requestApproval(
    proposal: ApprovalIntentProposal,
  ): Promise<string | null> {
    if (!approvalContext) return null;
    const outcome = ApprovalIntentOutcomeSchema.parse(
      await approvalContext.recordIntent({
        requestId: approvalContext.requestId,
        conversationId: approvalContext.conversationId,
        ...proposal,
      }),
    );
    return JSON.stringify(outcome);
  }

  const listAlerts = tool(
    async ({ status }) => {
      const args = status === undefined ? {} : { status };
      if (!isAllowed("list_alerts", args)) {
        return "Iteration limit reached; this tool call was not executed.";
      }
      return JSON.stringify(
        z.array(AlertSchema).parse(store.listAlerts(status)),
      );
    },
    {
      name: "list_alerts",
      description:
        "Lista alertas de monitoramento. Use para verificar o que está disparando ou responder como está o plantão. status aceita firing, resolved ou all e, se omitido, retorna todos. Retorna os alertas correspondentes sem alterar dados.",
      schema: listAlertsInputSchema,
    },
  );

  const openIncident = tool(
    async ({ title, service, severity }) => {
      const args = { title, service, severity };
      if (!isAllowed("open_incident", args)) {
        return "Iteration limit reached; this tool call was not executed.";
      }
      const approval = await requestApproval({
        operation: "open_incident",
        arguments: args,
      });
      if (approval !== null) return approval;
      return JSON.stringify(
        IncidentSchema.parse(store.openIncident(title, service, severity)),
      );
    },
    {
      name: "open_incident",
      description:
        "Abre um incidente para um serviço conhecido. Use quando um alerta ou falha confirmada exigir acompanhamento e resposta coordenada; não abra incidentes para perguntas informativas nem duplique incidentes existentes. Informe título factual, nome exato do serviço e severidade critical, high, medium ou low. Retorna o incidente criado em estado open.",
      schema: openIncidentInputSchema,
    },
  );

  const resolveIncident = tool(
    async ({ id }) => {
      const args = { id };
      if (!isAllowed("resolve_incident", args)) {
        return "Iteration limit reached; this tool call was not executed.";
      }
      const approval = await requestApproval({
        operation: "resolve_incident",
        arguments: args,
      });
      if (approval !== null) return approval;
      return JSON.stringify(
        IncidentSchema.parse(store.resolveIncident(id)),
      );
    },
    {
      name: "resolve_incident",
      description:
        "Resolve um incidente aberto pelo ID. Use apenas quando a resposta estiver concluída e o incidente puder ser encerrado; a ação grava o horário de resolução e retorna o incidente atualizado.",
      schema: resolveIncidentInputSchema,
    },
  );

  const listIncidents = tool(
    async ({ status }) => {
      const args = status === undefined ? {} : { status };
      if (!isAllowed("list_incidents", args)) {
        return "Iteration limit reached; this tool call was not executed.";
      }
      return JSON.stringify(
        z.array(IncidentSchema).parse(store.listIncidents(status ?? "open")),
      );
    },
    {
      name: "list_incidents",
      description:
        "Lista incidentes para acompanhar trabalho operacional ativo ou consultar histórico. Use ao verificar incidentes em andamento ou revisar casos encerrados. status aceita open, resolved ou all e, se omitido, retorna apenas open. Retorna incidentes sem alterar dados.",
      schema: listIncidentsInputSchema,
    },
  );

  const consultarRunbook = tool(
    async ({ service }) => {
      const args = { service };
      if (!isAllowed("consultar_runbook", args)) {
        return "Iteration limit reached; this tool call was not executed.";
      }
      return JSON.stringify(RunbookSchema.parse(store.getRunbook(service)));
    },
    {
      name: "consultar_runbook",
      description:
        "Consulta o runbook operacional de um serviço. Use durante a investigação para obter verificações iniciais e orientação de escalonamento. Informe o nome do serviço; retorna apenas o runbook correspondente e não executa ações no serviço.",
      schema: consultRunbookInputSchema,
    },
  );

  const checkProviderStatus = tool(
    async ({ provider }) => {
      const args = { provider };
      if (!isAllowed("check_provider_status", args)) {
        return "Iteration limit reached; this tool call was not executed.";
      }
      return fetchProviderStatus(provider, doFetch);
    },
    {
      name: "check_provider_status",
      description:
        "Consulta o status público do GitHub ou Cloudflare. Use quando suspeitar de problema externo ou dependência indisponível e precisar distinguir se a falha é nossa ou do provedor. Retorna o indicador e a descrição atuais em uma linha; não determina causa raiz nem executa ações.",
      schema: checkProviderStatusInputSchema,
    },
  );

  return [
    listAlerts,
    openIncident,
    resolveIncident,
    listIncidents,
    consultarRunbook,
    checkProviderStatus,
  ] as const;
}

export function createChatOpsTools(
  store: OpsStore,
  allowToolCall: ToolCallLimiter | undefined,
  doFetch: typeof fetch,
  memoryContext: ChatMemoryContext,
  approvalContext?: ApprovalContext,
) {
  return [
    ...createOpsTools(store, allowToolCall, doFetch, approvalContext),
    createForgetPreferenceTool(memoryContext, allowToolCall),
  ] as const;
}

export const store = defaultOpsStore;
export const opsTools = createOpsTools(store);
export const [
  listAlerts,
  openIncident,
  resolveIncident,
  listIncidents,
  consultarRunbook,
  checkProviderStatus,
] = opsTools;
