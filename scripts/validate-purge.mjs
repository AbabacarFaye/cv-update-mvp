import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

const db = postgres("postgres://postgres:postgres@127.0.0.1:54322/postgres", {
  max: 1,
  connect_timeout: 5,
  onnotice: () => {},
});
const rollback = new Error("purge_validation_rollback");

async function as(tx, role, run) {
  await tx.unsafe(`set local role ${role}`);
  const result = await run();
  await tx`set local role postgres`;
  return result;
}

try {
  await db.begin(async (tx) => {
    const owner = randomUUID();
    const other = randomUUID();
    for (const id of [owner, other]) {
      await tx`insert into auth.users(id,email,email_confirmed_at)
        values(${id},${`purge-${id}@example.invalid`},now())`;
      await tx`select set_config('request.jwt.claim.sub',${id},true)`;
      await as(
        tx,
        "authenticated",
        () => tx`select public.ensure_account('fr',${randomUUID()})`,
      );
    }
    await tx`select set_config('request.jwt.claim.sub',${owner},true)`;
    const createKey = randomUUID();
    const [created] = await as(
      tx,
      "authenticated",
      () =>
        tx`select public.create_document('Purge test','fr',${createKey}) as result`,
    );
    const documentId = created.result.documentId;
    const serviceId = randomUUID();
    const revisionId = randomUUID();
    await tx`insert into public.services(id,code) values(${serviceId},'ats')`;
    await tx`insert into public.service_revisions(id,service_id,number,cost_credits,max_attempts,
      deadline_seconds,attempt_timeout_seconds,lease_seconds,input_contract,result_contract)
      values(${revisionId},${serviceId},1,1,3,300,20,60,'validation_cv_v1','validation_ats_v1')`;
    const activeJob = randomUUID();
    await tx`insert into public.jobs(id,owner_id,document_id,service_revision_id,request_key,
      request_fingerprint,deadline_at) values(${activeJob},${owner},${documentId},${revisionId},
      ${randomUUID()},'validation',now()+interval '5 minutes')`;
    await assert.rejects(
      () =>
        tx.savepoint((sp) =>
          as(
            sp,
            "authenticated",
            () =>
              sp`select public.request_document_deletion(${documentId},${randomUUID()})`,
          ),
        ),
      /active_jobs/,
    );
    await tx`delete from public.jobs where id=${activeJob}`;
    const fileId = randomUUID();
    const objectKey = `purge-validation/${fileId}`;
    await tx`insert into public.files(id,owner_id,document_id,role,object_key,media_type,size_bytes,state)
      values(${fileId},${owner},${documentId},'original',${objectKey},'text/plain',1,'available')`;
    const pendingFile = randomUUID();
    const pendingKey = `purge-validation/${pendingFile}`;
    await tx`insert into public.files(id,owner_id,document_id,role,object_key,media_type,
      size_bytes,state,upload_expires_at)
      values(${pendingFile},${owner},${documentId},'original',${pendingKey},
      'text/plain',1,'pending',now()+interval '1 minute')`;
    const [requested] = await as(
      tx,
      "authenticated",
      () =>
        tx`select public.request_document_deletion(${documentId},${randomUUID()}) as result`,
    );
    const purgeId = requested.result.purgeId;
    const [visible] = await as(
      tx,
      "authenticated",
      () =>
        tx`select count(*)::int as count from public.documents where id=${documentId}`,
    );
    assert.equal(visible.count, 0);
    await assert.rejects(
      () =>
        tx.savepoint((sp) =>
          as(
            sp,
            "model_purge",
            () => sp`select model_private.next_purge_object(${purgeId})`,
          ),
        ),
      /uploads_pending/,
    );
    await tx`update public.files set upload_expires_at=now()-interval '1 second'
      where id=${pendingFile}`;
    const [object] = await as(
      tx,
      "model_purge",
      () => tx`select model_private.next_purge_object(${purgeId}) as item`,
    );
    assert.ok([objectKey, pendingKey].includes(object.item.objectKey));
    await assert.rejects(
      () =>
        tx.savepoint((sp) =>
          as(
            sp,
            "model_purge",
            () => sp`select model_private.run_purge(${purgeId})`,
          ),
        ),
      /objects_pending/,
    );
    await as(
      tx,
      "model_purge",
      () =>
        tx`select model_private.mark_purge_object(${purgeId},${object.item.fileId})`,
    );
    const [resumed] = await as(
      tx,
      "model_purge",
      () => tx`select model_private.next_purge_object(${purgeId}) as item`,
    );
    assert.notEqual(resumed.item.fileId, object.item.fileId);
    await as(
      tx,
      "model_purge",
      () =>
        tx`select model_private.mark_purge_object(${purgeId},${resumed.item.fileId})`,
    );
    assert.equal(
      (
        await as(
          tx,
          "model_purge",
          () => tx`select model_private.next_purge_object(${purgeId}) as item`,
        )
      )[0].item,
      null,
    );
    await as(
      tx,
      "model_purge",
      () => tx`select model_private.mark_purge_inventory_complete(${purgeId})`,
    );
    await as(
      tx,
      "model_purge",
      () => tx`select model_private.run_purge(${purgeId})`,
    );
    assert.equal(
      (
        await tx`select count(*)::int as count from public.documents where id=${documentId}`
      )[0].count,
      0,
    );
    await assert.rejects(
      () =>
        tx.savepoint((sp) =>
          as(
            sp,
            "authenticated",
            () =>
              sp`select public.create_document('Purge test','fr',${createKey})`,
          ),
        ),
      /resource_deleted/,
    );
    console.log(
      "OK 1: retrait immédiat, objet confirmé, purge et clé de création protégée",
    );

    const accountDoc = await as(
      tx,
      "authenticated",
      () =>
        tx`select public.create_document('Compte','fr',${randomUUID()}) as result`,
    );
    const pack = randomUUID();
    const packRevision = randomUUID();
    const purchase = randomUUID();
    const provider = "purge_validation";
    const providerAccount = randomUUID();
    await tx`insert into public.packs(id,code,name_fr,name_en) values(${pack},${`purge-${pack}`},'Test','Test')`;
    await tx`insert into public.pack_revisions(id,pack_id,number,credits,amount_minor,currency,currency_exponent)
      values(${packRevision},${pack},1,7,1000,'XOF',0)`;
    await tx`insert into public.purchases(id,wallet_id,pack_revision_id,request_key,request_fingerprint,
      credits,amount_minor,currency,currency_exponent)
      values(${purchase},(select id from public.wallets where user_id=${owner}),${packRevision},
      ${randomUUID()},'validation',7,1000,'XOF',0)`;
    await tx`insert into model_private.payment_adapter_accounts(provider,provider_account,actor_ref,enabled)
      values(${provider},${providerAccount},${randomUUID()},true)`;
    await as(
      tx,
      "model_payment_adapter",
      () =>
        tx`select model_private.register_payment_attempt(${purchase},${provider},${providerAccount},
        'payment-1',${randomUUID()})`,
    );
    const deletionKey = randomUUID();
    const [accountRequest] = await as(
      tx,
      "authenticated",
      () =>
        tx`select public.request_account_deletion(${deletionKey}) as result`,
    );
    const [repeatedRequest] = await as(
      tx,
      "authenticated",
      () =>
        tx`select public.request_account_deletion(${deletionKey}) as result`,
    );
    assert.deepEqual(repeatedRequest.result, accountRequest.result);
    const wallet = (
      await tx`select id,state from public.wallets where user_id=${owner}`
    )[0];
    assert.equal(wallet.state, "closed");
    await as(
      tx,
      "model_purge",
      () =>
        tx`select model_private.mark_purge_inventory_complete(${accountRequest.result.purgeId})`,
    );
    await as(
      tx,
      "model_purge",
      () =>
        tx`select model_private.run_purge(${accountRequest.result.purgeId})`,
    );
    assert.equal(
      (
        await tx`select count(*)::int as count from auth.users where id=${owner}`
      )[0].count,
      0,
    );
    assert.equal(
      (await tx`select user_id from public.wallets where id=${wallet.id}`)[0]
        .user_id,
      null,
    );
    assert.equal(
      (
        await tx`select count(*)::int as count from public.documents where id=${accountDoc[0].result.documentId}`
      )[0].count,
      0,
    );
    assert.equal(
      (
        await tx`select count(*)::int as count from auth.users where id=${other}`
      )[0].count,
      1,
    );
    const lateEvent = () =>
      as(
        tx,
        "model_payment_adapter",
        () =>
          tx`select model_private.apply_payment_event(${provider},${providerAccount},'event-1',
        'payment-1',${purchase}::text,'confirmed',1000,'XOF') as result`,
      );
    assert.equal((await lateEvent())[0].result.state, "applied");
    assert.equal((await lateEvent())[0].result.state, "applied");
    assert.equal(
      (
        await tx`select count(*)::int as count from public.credit_lots where purchase_id=${purchase}`
      )[0].count,
      1,
    );
    assert.equal(
      (
        await tx`select count(*)::int as count from public.financial_incidents
      where wallet_id=${wallet.id} and kind='late_payment'`
      )[0].count,
      1,
    );
    console.log(
      "OK 2: compte effacé, paiement tardif conservé une fois, portefeuille clos",
    );
    throw rollback;
  });
} catch (error) {
  if (error !== rollback) throw error;
} finally {
  await db.end({ timeout: 5 });
}
