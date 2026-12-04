import * as React from "react";
import type { TraceEvent } from "../api/schemas.js";

export interface TraceDisclosureProps {
  trace: readonly TraceEvent[];
}

function displayValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null) return "null";
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value, null, 2) ?? String(value);
}

export default function TraceDisclosure({
  trace,
}: TraceDisclosureProps) {
  return (
    <React.Fragment>
      <details className="trace-disclosure">
        <summary>Ver raciocínio</summary>
        {trace.length === 0 ? (
          <p className="trace-empty" role="status">
            Nenhum evento de raciocínio disponível.
          </p>
        ) : (
          <ol className="trace-list">
            {trace.map((event, index) => {
              const fields = Object.entries(event).filter(
                ([key]) => key !== "node" && key !== "type",
              );
              return (
                <li
                  className="trace-event"
                  data-trace-type={event.type}
                  key={`${index}:${event.node}:${event.type}`}
                >
                  <h3>{event.type}</h3>
                  <p className="trace-node">Etapa: {event.node}</p>
                  {fields.length > 0 ? (
                    <dl className="trace-fields">
                      {fields.map(([name, value]) => (
                        <div className="trace-field" key={name}>
                          <dt>{name}</dt>
                          <dd>{displayValue(value)}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </details>
    </React.Fragment>
  );
}
