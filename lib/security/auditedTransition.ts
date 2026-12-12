export type AuditedTransitionResult =
  | { ok: true }
  | { ok: false; reason: "persist_failed" }
  | { ok: false; reason: "audit_failed"; rollbackSucceeded: boolean };

type AuditedTransitionInput = {
  persist: () => Promise<boolean>;
  writeAudit: () => Promise<boolean>;
  rollback: () => Promise<boolean>;
};

/**
 * Run a state transition only when its audit event can also be recorded.
 * When the audit write fails, attempt to restore a non-success state and
 * return a failure result regardless of whether compensation succeeds.
 */
export async function runAuditedTransition(
  input: AuditedTransitionInput,
): Promise<AuditedTransitionResult> {
  let persisted = false;
  try {
    persisted = await input.persist();
  } catch {
    persisted = false;
  }

  if (!persisted) {
    return { ok: false, reason: "persist_failed" };
  }

  let audited = false;
  try {
    audited = await input.writeAudit();
  } catch {
    audited = false;
  }

  if (audited) {
    return { ok: true };
  }

  let rollbackSucceeded = false;
  try {
    rollbackSucceeded = await input.rollback();
  } catch {
    rollbackSucceeded = false;
  }

  return { ok: false, reason: "audit_failed", rollbackSucceeded };
}
