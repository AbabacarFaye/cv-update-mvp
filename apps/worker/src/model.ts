import type { Sql } from "postgres";
import { isCvContentV1 } from "@cv/contracts/cv";
import { UUID_PATTERN } from "@cv/contracts/foundation";

export const validationResult = {
  methodVersion: "validation_v1",
  score: 0,
  criteria: [],
  findings: [],
  limitations: ["Synthetic persistence validation only"],
};

/** Only the synthetic contract is supported until a real service is specified. */
export async function processModelMessage(db: Sql, appEnv: string) {
  if (appEnv === "production") return false;
  const [message] = await db<
    { message: { version?: unknown; jobId?: unknown } }[]
  >`
    select message from model_private.read_message()`;
  if (!message) return false;
  const { jobId, version } = message.message;
  if (version !== 1 || typeof jobId !== "string" || !UUID_PATTERN.test(jobId)) {
    throw new Error("invalid_message");
  }
  const [{ claim }] = await db<
    {
      claim: {
        status: string;
        leaseToken?: string;
        content?: unknown;
        inputContract?: string;
        resultContract?: string;
        attemptTimeoutSeconds?: number;
      };
    }[]
  >`select model_private.claim_job(${jobId}::uuid) as claim`;
  if (claim.status !== "claimed" || !claim.leaseToken) return true;
  const started = Date.now();
  try {
    if (
      claim.inputContract !== "validation_cv_v1" ||
      claim.resultContract !== "validation_ats_v1" ||
      !isCvContentV1(claim.content)
    ) {
      throw new Error("unsupported_contract");
    }
    if (
      !claim.attemptTimeoutSeconds ||
      Date.now() - started >= claim.attemptTimeoutSeconds * 1000
    )
      throw new Error("attempt_timeout");
    const timeout = AbortSignal.timeout(claim.attemptTimeoutSeconds * 1000);
    const confirmation = db`select model_private.complete_job(${jobId}::uuid,${claim.leaseToken}::uuid,${db.json(validationResult)}::jsonb)`;
    const cancel = () => {
      void confirmation.cancel().catch(() => {});
    };
    timeout.addEventListener("abort", cancel, { once: true });
    try {
      await confirmation;
    } finally {
      timeout.removeEventListener("abort", cancel);
    }
  } catch {
    await db`select model_private.fail_attempt(${jobId}::uuid,${claim.leaseToken}::uuid)`;
  }
  return true;
}

export async function reconcileModelJobs(db: Sql) {
  let cursor: string | null = null;
  do {
    const rows: { result: { cursor: string | null } }[] = await db`
      select model_private.reconcile_jobs(${cursor}::uuid,20) as result`;
    cursor = rows[0].result.cursor;
  } while (cursor);
}
