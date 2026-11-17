import postgres from "postgres";
import {
  databaseConfig,
  storageConfig,
} from "../packages/server/src/config.ts";
import { storage } from "../packages/server/src/storage.ts";
import { log } from "../packages/server/src/log.ts";

async function main() {
  const config = databaseConfig("MIGRATION_DATABASE_URL");
  const files = storage(storageConfig());
  const db = postgres(config.connection, {
    ssl: config.ssl,
    max: 1,
    connect_timeout: 5,
    connection: { statement_timeout: 30_000, application_name: "model_purge" },
    onnotice: () => {},
  });
  const asPurge = <T>(run: (tx: postgres.TransactionSql) => Promise<T>) =>
    db.begin(async (tx) => {
      await tx`set local role model_purge`;
      return run(tx);
    });
  try {
    const requests = await asPurge(
      (tx) =>
        tx<{ id: string }[]>`select id from model_private.pending_purges(20)`,
    );
    for (const request of requests) {
      try {
        const [targetRow] = await asPurge(
          (tx) =>
            tx<
              {
                target: {
                  scope: "document" | "account";
                  ownerId: string;
                  documentId: string | null;
                } | null;
              }[]
            >`select model_private.purge_target(${request.id}::uuid) as target`,
        );
        const target = targetRow.target;
        if (!target) continue;
        for (;;) {
          const [item] = await asPurge(
            (tx) =>
              tx<{ item: { fileId: string; objectKey: string } | null }[]>`
                select model_private.next_purge_object(${request.id}::uuid) as item`,
          );
          if (!item.item) break;
          await files.remove(item.item.objectKey);
          await asPurge(
            (tx) =>
              tx`select model_private.mark_purge_object(${request.id}::uuid,${item.item!.fileId}::uuid)`,
          );
        }
        const prefixes =
          target.scope === "account"
            ? [`model/${target.ownerId}/`, `foundation/${target.ownerId}/`]
            : [`model/${target.ownerId}/${target.documentId}/`];
        for (const prefix of prefixes) {
          for await (const key of files.list(prefix)) await files.remove(key);
        }
        await asPurge(
          (tx) =>
            tx`select model_private.mark_purge_inventory_complete(${request.id}::uuid)`,
        );
        await asPurge(
          (tx) => tx`select model_private.run_purge(${request.id}::uuid)`,
        );
        log("admin", "purge_completed", { requestId: request.id });
      } catch {
        await asPurge(
          (tx) =>
            tx`select model_private.purge_failure(${request.id}::uuid,'purge_failed')`,
        );
        log(
          "admin",
          "purge_failed",
          { requestId: request.id, errorCode: "purge_failed" },
          "error",
        );
        process.exitCode = 1;
      }
    }
  } finally {
    files.close();
    await db.end({ timeout: 5 });
  }
}

main().catch(() => {
  log(
    "admin",
    "purge_startup_failed",
    { errorCode: "purge_startup_failed" },
    "error",
  );
  process.exitCode = 1;
});
