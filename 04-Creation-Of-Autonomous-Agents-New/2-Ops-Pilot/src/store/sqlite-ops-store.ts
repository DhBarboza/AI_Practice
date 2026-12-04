import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { StatementSync } from "node:sqlite";
import { z } from "zod";
import { seedAlerts, seedRunbooks, seedServices } from "../agents/seed-data.js";
import {
    IncidentAlreadyResolvedError,
    UnknownIncidentError,
    UnknownRunbookError,
    UnknownServiceError,
} from "../agents/store.js";
import type { OpsStore } from "../agents/store.js";
import {
    AlertFilterStatusSchema,
    AlertSchema,
    IncidentFilterSchema,
    IncidentSchema,
    OpenIncidentInputSchema,
    ResolveIncidentInputSchema,
    RunbookSchema,
    ServiceSchema,
} from "../agents/types.js";
import type {
    Alert,
    AlertFilterStatus,
    Incident,
    IncidentFilter,
    IncidentSeverity,
    Runbook,
    Service,
} from "../agents/types.js";
import {
    ApprovalDecisionSchema,
    ApprovalIntentCreateSchema,
    ApprovalIntentRecordSchema,
    ApprovalIntentSchema,
    ApprovalStoreDecisionSchema,
} from "./approval-store.js";
import type {
    ApprovalDecision,
    ApprovalIntentCreate,
    ApprovalIntentRecord,
    ApprovalStore,
    ApprovalStoreDecision,
} from "./approval-store.js";

const AuthServiceSchema = ServiceSchema;
const authService = AuthServiceSchema.parse({
    id: "svc-auth",
    name: "Auth",
    team: "platform",
    environment: "production",
    tier: "tier-1",
});
const persistentServices = [...seedServices, authService];

const ServiceRowSchema = z.object({
    id: z.string(),
    name: z.string(),
    team: z.string(),
    environment: z.string(),
    tier: z.string(),
});
const AlertRowSchema = z.object({
    id: z.string(),
    service: z.string(),
    title: z.string(),
    severity: z.string(),
    status: z.string(),
});
const IncidentRowSchema = z.object({
    id: z.string(),
    title: z.string(),
    service: z.string(),
    severity: z.string(),
    status: z.string(),
    resolved_at: z.nullable(z.string()),
    summary: z.nullable(z.string()),
});
const RunbookRowSchema = z.object({
    service: z.string(),
    title: z.string(),
    content: z.string(),
});

const ApprovalRowSchema = z
    .object({
        approval_id: z.string(),
        request_id: z.string(),
        conversation_id: z.string(),
        operation: z.string(),
        arguments_json: z.string(),
        summary: z.string(),
        status: z.string(),
        created_at: z.string(),
        decided_at: z.string().nullable(),
        result_json: z.string().nullable(),
    })
    .strict();

export function initializeSqliteOpsSchema(db: DatabaseSync): void {
    db.exec(`
    CREATE TABLE IF NOT EXISTS services (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL UNIQUE,
      team TEXT NOT NULL,
      environment TEXT NOT NULL,
      tier TEXT NOT NULL CHECK (tier IN ('tier-1', 'tier-2', 'tier-3'))
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY NOT NULL,
      service_id TEXT NOT NULL REFERENCES services(id),
      title TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('critical', 'warning', 'info')),
      status TEXT NOT NULL CHECK (status IN ('firing', 'resolved'))
    );

    CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      service_id TEXT NOT NULL REFERENCES services(id),
      severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
      status TEXT NOT NULL CHECK (status IN ('open', 'resolved')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      resolved_at TEXT,
      summary TEXT,
      CHECK (
        (status = 'open' AND resolved_at IS NULL)
        OR (status = 'resolved' AND resolved_at IS NOT NULL)
      )
    );

    CREATE TABLE IF NOT EXISTS runbooks (
      service_id TEXT PRIMARY KEY NOT NULL REFERENCES services(id),
      title TEXT NOT NULL,
      content TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS approvals (
      approval_id TEXT PRIMARY KEY NOT NULL,
      request_id TEXT NOT NULL UNIQUE,
      conversation_id TEXT NOT NULL,
      operation TEXT NOT NULL CHECK (operation IN ('open_incident', 'resolve_incident')),
      arguments_json TEXT NOT NULL,
      summary TEXT NOT NULL CHECK (length(trim(summary)) > 0),
      status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied')),
      created_at TEXT NOT NULL,
      decided_at TEXT,
      result_json TEXT,
      CHECK (
        (status = 'pending' AND decided_at IS NULL AND result_json IS NULL)
        OR
        (status = 'approved' AND decided_at IS NOT NULL AND result_json IS NOT NULL)
        OR
        (status = 'denied' AND decided_at IS NOT NULL AND result_json IS NULL)
      )
    );

    CREATE INDEX IF NOT EXISTS idx_approvals_status_created_at
      ON approvals (status, created_at);
  `);
}

function seedDatabase(db: DatabaseSync): void {
    const insertService = db.prepare(
        "INSERT OR IGNORE INTO services (id, name, team, environment, tier) VALUES (?, ?, ?, ?, ?)",
    );
    const insertAlert = db.prepare(
        `INSERT OR IGNORE INTO alerts (id, service_id, title, severity, status)
     VALUES (?, (SELECT id FROM services WHERE name = ?), ?, ?, ?)`,
    );
    const insertRunbook = db.prepare(
        `INSERT OR IGNORE INTO runbooks (service_id, title, content)
     VALUES ((SELECT id FROM services WHERE name = ?), ?, ?)`,
    );

    db.exec("BEGIN");
    try {
        for (const service of persistentServices) {
            insertService.run(
                service.id,
                service.name,
                service.team,
                service.environment,
                service.tier,
            );
        }

        for (const alert of seedAlerts) {
            insertAlert.run(
                alert.id,
                alert.service,
                alert.title,
                alert.severity,
                alert.status,
            );
        }

        for (const runbook of seedRunbooks) {
            insertRunbook.run(runbook.service, runbook.title, runbook.content);
        }
        db.exec("COMMIT");
    } catch (error) {
        db.exec("ROLLBACK");
        throw error;
    }
}

function parseService(row: unknown): Service {
    const value = ServiceRowSchema.parse(row);
    return ServiceSchema.parse(value);
}

function parseAlert(row: unknown): Alert {
    const value = AlertRowSchema.parse(row);
    return AlertSchema.parse(value);
}

function parseIncident(row: unknown): Incident {
    const value = IncidentRowSchema.parse(row);
    return IncidentSchema.parse({
        id: value.id,
        title: value.title,
        service: value.service,
        severity: value.severity,
        status: value.status,
        resolvedAt: value.resolved_at,
        summary: value.summary,
    });
}

function parseRunbook(row: unknown): Runbook {
    return RunbookSchema.parse(RunbookRowSchema.parse(row));
}

function parseApprovalRow(row: unknown): ApprovalIntentRecord {
    const parsed = ApprovalRowSchema.parse(row);
    return ApprovalIntentRecordSchema.parse({
        approvalId: parsed.approval_id,
        requestId: parsed.request_id,
        conversationId: parsed.conversation_id,
        operation: parsed.operation,
        arguments: JSON.parse(parsed.arguments_json) as unknown,
        summary: parsed.summary,
        status: parsed.status,
        createdAt: parsed.created_at,
        decidedAt: parsed.decided_at,
        result:
            parsed.result_json === null
                ? null
                : JSON.parse(parsed.result_json) as unknown,
    });
}

interface SqliteStatements {
    listServices: StatementSync;
    listAlerts: StatementSync;
    listAlertsByStatus: StatementSync;
    listIncidents: StatementSync;
    listOpenIncidents: StatementSync;
    listResolvedIncidents: StatementSync;
    findService: StatementSync;
    insertIncident: StatementSync;
    findIncident: StatementSync;
    resolveIncident: StatementSync;
    findRunbook: StatementSync;
    insertApproval: StatementSync;
    findApproval: StatementSync;
    decideApproval: StatementSync;
}

export const DEFAULT_OPSPILOT_DB_PATH = "./data/opspilot.db";

export class SqliteOpsStore implements OpsStore, ApprovalStore {
    private readonly db: DatabaseSync;
    private readonly statements: SqliteStatements;
    private closed = false;

    constructor(path = process.env.OPSPILOT_DB ?? DEFAULT_OPSPILOT_DB_PATH) {
        const databasePath = z.string().trim().min(1).parse(path);
        if (databasePath !== ":memory:") {
            mkdirSync(dirname(resolve(databasePath)), { recursive: true });
        }

        this.db = new DatabaseSync(databasePath, {
            enableForeignKeyConstraints: true,
        });

        try {
            initializeSqliteOpsSchema(this.db);
            seedDatabase(this.db);
        } catch (error) {
            this.db.close();
            throw error;
        }

        this.statements = {
            listServices: this.db.prepare(
                "SELECT * FROM services ORDER BY rowid",
            ),
            listAlerts: this.db.prepare(
                `SELECT alerts.id, services.name AS service, alerts.title, alerts.severity, alerts.status
         FROM alerts JOIN services ON services.id = alerts.service_id
         ORDER BY alerts.rowid`,
            ),
            listAlertsByStatus: this.db.prepare(
                `SELECT alerts.id, services.name AS service, alerts.title, alerts.severity, alerts.status
         FROM alerts JOIN services ON services.id = alerts.service_id
         WHERE alerts.status = ? ORDER BY alerts.rowid`,
            ),
            listIncidents: this.db.prepare(
                `SELECT incidents.id, incidents.title, services.name AS service,
                incidents.severity, incidents.status, incidents.resolved_at, incidents.summary
         FROM incidents JOIN services ON services.id = incidents.service_id
         ORDER BY incidents.created_at, incidents.rowid`,
            ),
            listOpenIncidents: this.db.prepare(
                `SELECT incidents.id, incidents.title, services.name AS service,
                incidents.severity, incidents.status, incidents.resolved_at, incidents.summary
         FROM incidents JOIN services ON services.id = incidents.service_id
         WHERE incidents.status = 'open'
         ORDER BY incidents.created_at, incidents.rowid`,
            ),
            listResolvedIncidents: this.db.prepare(
                `SELECT incidents.id, incidents.title, services.name AS service,
                incidents.severity, incidents.status, incidents.resolved_at, incidents.summary
         FROM incidents JOIN services ON services.id = incidents.service_id
         WHERE incidents.status = 'resolved'
         ORDER BY incidents.created_at, incidents.rowid`,
            ),
            findService: this.db.prepare(
                "SELECT id FROM services WHERE name = ?",
            ),
            insertIncident: this.db.prepare(
                "INSERT INTO incidents (id, title, service_id, severity, status) VALUES (?, ?, ?, ?, 'open')",
            ),
            findIncident: this.db.prepare(
                `SELECT incidents.id, incidents.title, services.name AS service,
                incidents.severity, incidents.status, incidents.resolved_at, incidents.summary
         FROM incidents JOIN services ON services.id = incidents.service_id
         WHERE incidents.id = ?`,
            ),
            resolveIncident: this.db.prepare(
                "UPDATE incidents SET status = 'resolved', resolved_at = ? WHERE id = ? AND status = 'open'",
            ),
            findRunbook: this.db.prepare(
                `SELECT services.name AS service, runbooks.title, runbooks.content
         FROM runbooks JOIN services ON services.id = runbooks.service_id
         WHERE services.name = ? COLLATE NOCASE`,
            ),
            insertApproval: this.db.prepare(
                `INSERT INTO approvals (
                   approval_id, request_id, conversation_id, operation,
                   arguments_json, summary, status, created_at, decided_at, result_json
                 ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, NULL, NULL)`,
            ),
            findApproval: this.db.prepare(
                `SELECT approval_id, request_id, conversation_id, operation,
                        arguments_json, summary, status, created_at, decided_at, result_json
                 FROM approvals WHERE approval_id = ?`,
            ),
            decideApproval: this.db.prepare(
                `UPDATE approvals
                 SET status = ?, decided_at = ?, result_json = ?
                 WHERE approval_id = ? AND status = 'pending'`,
            ),
        };
    }

    listServices(): Service[] {
        return this.statements.listServices.all().map(parseService);
    }

    listAlerts(status?: AlertFilterStatus): Alert[] {
        const filter =
            status === undefined
                ? undefined
                : AlertFilterStatusSchema.parse(status);
        const rows =
            filter === undefined || filter === "all"
                ? this.statements.listAlerts.all()
                : this.statements.listAlertsByStatus.all(filter);
        return rows.map(parseAlert);
    }

    openIncident(
        title: string,
        service: string,
        severity: IncidentSeverity,
    ): Incident {
        const input = OpenIncidentInputSchema.parse({
            title,
            service,
            severity,
        });
        const serviceRow = this.statements.findService.get(input.service);
        if (!serviceRow)
            throw new UnknownServiceError(`Unknown service: ${input.service}`);

        const serviceId = z.object({ id: z.string() }).parse(serviceRow).id;
        const id = `inc-${randomUUID()}`;
        this.statements.insertIncident.run(
            id,
            input.title,
            serviceId,
            input.severity,
        );
        return parseIncident(this.statements.findIncident.get(id));
    }

    resolveIncident(id: string): Incident {
        const input = ResolveIncidentInputSchema.parse({ id });
        const current = this.statements.findIncident.get(input.id);
        if (!current)
            throw new UnknownIncidentError(`Unknown incident: ${input.id}`);

        const incident = parseIncident(current);
        if (incident.status === "resolved") {
            throw new IncidentAlreadyResolvedError(
                `Incident already resolved: ${input.id}`,
            );
        }

        this.statements.resolveIncident.run(new Date().toISOString(), input.id);
        return parseIncident(this.statements.findIncident.get(input.id));
    }

    listIncidents(filter?: IncidentFilter): Incident[] {
        const status =
            filter === undefined ? "all" : IncidentFilterSchema.parse(filter);
        const statement =
            status === "open"
                ? this.statements.listOpenIncidents
                : status === "resolved"
                  ? this.statements.listResolvedIncidents
                  : this.statements.listIncidents;
        return statement.all().map(parseIncident);
    }

    getRunbook(service: string): Runbook {
        const name = z.string().trim().min(1).parse(service);
        const row = this.statements.findRunbook.get(name);
        if (!row)
            throw new UnknownRunbookError(`No runbook for service: ${name}`);
        return parseRunbook(row);
    }

    createApprovalIntent(input: ApprovalIntentCreate): ApprovalIntentRecord {
        const approval = ApprovalIntentCreateSchema.parse(input);
        const approvalId = `approval-${randomUUID()}`;
        const createdAt = new Date().toISOString();
        this.statements.insertApproval.run(
            approvalId,
            approval.requestId,
            approval.conversationId,
            approval.operation,
            JSON.stringify(approval.arguments),
            approval.summary,
            createdAt,
        );
        const persisted = this.getApproval(approvalId);
        if (!persisted) {
            throw new Error("Approval intent was not persisted.");
        }
        return persisted;
    }

    getApproval(approvalId: string): ApprovalIntentRecord | null {
        const id = z.string().trim().min(1).parse(approvalId);
        const row = this.statements.findApproval.get(id);
        return row === undefined ? null : parseApprovalRow(row);
    }

    decideApproval(
        approvalId: string,
        decision: ApprovalDecision,
    ): ApprovalStoreDecision {
        const id = z.string().trim().min(1).parse(approvalId);
        const parsedDecision = ApprovalDecisionSchema.parse(decision);
        this.db.exec("BEGIN IMMEDIATE");
        try {
            const approval = this.getApproval(id);
            if (!approval) {
                this.db.exec("COMMIT");
                return { kind: "not_found" };
            }

            if (approval.status !== "pending") {
                const requestedStatus =
                    parsedDecision === "approve" ? "approved" : "denied";
                const outcome =
                    approval.status === requestedStatus
                        ? ApprovalStoreDecisionSchema.parse({
                              kind: "decided",
                              approvalId: id,
                              status: approval.status,
                              ...(approval.result ? { result: approval.result } : {}),
                          })
                        : ApprovalStoreDecisionSchema.parse({
                              kind: "conflict",
                              status: approval.status,
                          });
                this.db.exec("COMMIT");
                return outcome;
            }

            let result: Incident | undefined;
            if (parsedDecision === "approve") {
                const intent = ApprovalIntentSchema.parse({
                    operation: approval.operation,
                    arguments: approval.arguments,
                });
                result =
                    intent.operation === "open_incident"
                        ? this.openIncident(
                              intent.arguments.title,
                              intent.arguments.service,
                              intent.arguments.severity,
                          )
                        : this.resolveIncident(intent.arguments.id);
            }

            const status = parsedDecision === "approve" ? "approved" : "denied";
            const update = this.statements.decideApproval.run(
                status,
                new Date().toISOString(),
                result ? JSON.stringify(result) : null,
                id,
            );
            if (Number(update.changes) !== 1) {
                throw new Error("Approval is missing or has already been decided.");
            }
            this.db.exec("COMMIT");
            return ApprovalStoreDecisionSchema.parse({
                kind: "decided",
                approvalId: id,
                status,
                ...(result ? { result } : {}),
            });
        } catch (error) {
            try {
                this.db.exec("ROLLBACK");
            } catch (rollbackError) {
                throw new AggregateError(
                    [error, rollbackError],
                    "Approval decision failed and its transaction could not be rolled back.",
                );
            }
            throw error;
        }
    }

    close(): void {
        if (this.closed) return;
        this.db.close();
        this.closed = true;
    }
}
