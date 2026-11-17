import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

const db = postgres("postgres://postgres:postgres@127.0.0.1:54322/postgres", {
  max: 1,
  connect_timeout: 5,
  onnotice: () => {},
});
const rollback = new Error("commerce_validation_rollback");
const owner = randomUUID();
const finance = randomUUID();
const catalog = randomUUID();
const pack = randomUUID();
const revision = randomUUID();
const adapter = randomUUID();
const key = randomUUID();
const paymentKey = randomUUID();
const provider = "local_validation";
const account = randomUUID();

async function as(tx, role, run) {
  await tx.unsafe(`set local role ${role}`);
  const result = await run();
  await tx`set local role postgres`;
  return result;
}

try {
  await db.begin(async (tx) => {
    await tx`insert into auth.users(id,email,email_confirmed_at)
      values(${owner},${`validation-${owner}@example.invalid`},now())`;
    await tx`insert into auth.users(id,email,email_confirmed_at)
      values(${finance},${`validation-${finance}@example.invalid`},now())`;
    await tx`insert into auth.users(id,email,email_confirmed_at)
      values(${catalog},${`validation-${catalog}@example.invalid`},now())`;
    await tx`insert into model_private.admin_roles(user_id,role) values(${finance},'finance')`;
    await tx`insert into model_private.admin_roles(user_id,role) values(${catalog},'catalog')`;
    await tx`insert into public.packs(id,code,name_fr,name_en,enabled)
      values(${pack},${`validation-${pack}`},'Validation','Validation',true)`;
    await tx`insert into public.pack_revisions(id,pack_id,number,credits,amount_minor,currency,currency_exponent)
      values(${revision},${pack},1,7,1000,'XOF',0)`;
    await tx`update public.packs set current_revision_id=${revision} where id=${pack}`;
    await tx`insert into model_private.payment_adapter_accounts(provider,provider_account,actor_ref,enabled)
      values(${provider},${account},${adapter},true)`;
    await tx`select set_config('request.jwt.claim.sub',${catalog},true)`;
    const catalogKey = randomUUID();
    const publish = () =>
      as(
        tx,
        "authenticated",
        async () =>
          (
            await tx`select public.publish_pack_revision('validation_pack','Pack de validation','Validation pack',4,700,'XOF',0,'validation catalogue',${catalogKey}) as result`
          )[0].result,
      );
    const published = await publish();
    assert.deepEqual(await publish(), published);
    await as(
      tx,
      "authenticated",
      () =>
        tx`select public.set_pack_enabled(${published.packId},false,'validation retrait',${randomUUID()})`,
    );
    assert.equal(
      (
        await tx`select enabled from public.packs where id=${published.packId}`
      )[0].enabled,
      false,
    );
    console.log(
      "OK 1: publication et désactivation du pack par le rôle catalogue",
    );
    await tx`select set_config('request.jwt.claim.sub',${owner},true)`;
    await as(
      tx,
      "authenticated",
      () => tx`select public.ensure_account('fr',${randomUUID()})`,
    );
    await assert.rejects(
      () =>
        tx.savepoint((sp) =>
          as(
            sp,
            "authenticated",
            () =>
              sp`select public.create_purchase(${published.revisionId},700,'XOF',4,${randomUUID()})`,
          ),
        ),
      /pack_disabled/,
    );
    await assert.rejects(
      () =>
        tx.savepoint((sp) =>
          as(
            sp,
            "authenticated",
            () =>
              sp`select public.create_purchase(${revision},999,'XOF',7,${randomUUID()})`,
          ),
        ),
      /pack_changed/,
    );
    const purchase = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.create_purchase(${revision},1000,'XOF',7,${key}) as result`
        )[0].result,
    );
    assert.deepEqual(
      await as(
        tx,
        "authenticated",
        async () =>
          (
            await tx`select public.create_purchase(${revision},1000,'XOF',7,${key}) as result`
          )[0].result,
      ),
      purchase,
    );
    assert.equal(
      (
        await tx`select count(*)::int as count from public.purchases where id=${purchase.purchaseId}`
      )[0].count,
      1,
    );
    console.log("OK 2: achat figé et clé de requête unique");

    const event = (id, external, amount = 1000, type = "confirmed") =>
      as(
        tx,
        "model_payment_adapter",
        async () =>
          (
            await tx`select model_private.apply_payment_event(${provider},${account},${id},${external},${purchase.purchaseId},${type},${amount},'XOF') as result`
          )[0].result,
      );
    assert.equal((await event("event-1", "payment-1")).state, "review");
    const registration = () =>
      as(
        tx,
        "model_payment_adapter",
        async () =>
          (
            await tx`select model_private.register_payment_attempt(${purchase.purchaseId},${provider},${account},'payment-1',${paymentKey}) as result`
          )[0].result,
      );
    const payment = await registration();
    assert.equal(payment.status, "confirmed");
    assert.deepEqual(await registration(), payment);
    assert.equal((await event("event-1", "payment-1")).state, "applied");
    assert.equal(
      (
        await tx`select sum(delta)::text as balance from public.credit_movements where lot_id in
        (select id from public.credit_lots where purchase_id=${purchase.purchaseId})`
      )[0].balance,
      "7",
    );
    console.log(
      "OK 3: événement avant tentative, rapprochement et crédit unique",
    );

    assert.equal(
      (await event("event-2", "payment-1", 999)).reason,
      "payment_mismatch",
    );
    assert.equal(
      (await event("event-3", "payment-1", 1000, "failed")).state,
      "applied",
    );
    assert.equal(
      (
        await tx`select status from public.payments where id=${payment.paymentId}`
      )[0].status,
      "confirmed",
    );
    const second = await as(
      tx,
      "model_payment_adapter",
      async () =>
        (
          await tx`select model_private.register_payment_attempt(${purchase.purchaseId},${provider},${account},'payment-2',${randomUUID()}) as result`
        )[0].result,
    );
    assert.equal(
      (await event("event-4", "payment-2")).reason,
      "excess_payment",
    );
    assert.notEqual(second.paymentId, payment.paymentId);
    assert.equal(
      (
        await tx`select count(*)::int as count from public.credit_lots where purchase_id=${purchase.purchaseId}`
      )[0].count,
      1,
    );
    assert.equal(
      (
        await tx`select count(*)::int as count from public.financial_incidents where excess_payment_id=${second.paymentId}`
      )[0].count,
      1,
    );
    console.log(
      "OK 4: montant faux, échec tardif et second paiement sans double lot",
    );

    await tx`select set_config('request.jwt.claim.sub',${finance},true)`;
    const refundKey = randomUUID();
    const refund = () =>
      as(
        tx,
        "authenticated",
        async () =>
          (
            await tx`select public.apply_refund_admin(${payment.paymentId},'refund-1',1000,'validation financière',${refundKey}) as result`
          )[0].result,
      );
    const firstRefund = await refund();
    assert.equal(firstRefund.state, "applied");
    assert.deepEqual(await refund(), firstRefund);
    assert.equal(
      (
        await tx`select sum(delta)::text as balance from public.credit_movements where lot_id in
        (select id from public.credit_lots where purchase_id=${purchase.purchaseId})`
      )[0].balance,
      "0",
    );
    assert.equal(
      (
        await tx`select count(*)::int as count from model_private.admin_audit where target_id=${payment.paymentId}`
      )[0].count,
      1,
    );
    console.log("OK 5: remboursement intégral, reprise et audit uniques");

    const [{ id: walletId }] =
      await tx`select id from public.wallets where user_id=${owner}`;
    const plusKey = randomUUID();
    const plus = () =>
      as(
        tx,
        "authenticated",
        async () =>
          (
            await tx`select public.adjust_credits(${walletId},3,'validation ajustement',${plusKey}) as result`
          )[0].result,
      );
    assert.deepEqual(await plus(), await plus());
    await as(
      tx,
      "authenticated",
      () =>
        tx`select public.adjust_credits(${walletId},-3,'validation retrait',${randomUUID()})`,
    );
    const [{ id: incidentId }] =
      await tx`select id from public.financial_incidents
      where excess_payment_id=${second.paymentId}`;
    assert.equal(
      (
        await as(
          tx,
          "authenticated",
          async () =>
            (
              await tx`select public.resolve_incident(${incidentId},'loss_accepted','validation résolution',${randomUUID()}) as result`
            )[0].result,
        )
      ).state,
      "resolved",
    );
    console.log("OK 6: ajustements et résolution audités");

    await tx`select set_config('request.jwt.claim.sub',${owner},true)`;
    assert.equal(
      (await event("event-refund-2", "payment-2", 1000, "refunded")).state,
      "applied",
    );
    const [{ id: refundEvent }] = await tx`select id from public.payment_events
      where external_event_id='event-refund-2' and provider=${provider}`;
    const excessRefund = await as(
      tx,
      "model_payment_adapter",
      async () =>
        (
          await tx`select model_private.apply_refund_adapter(${second.paymentId},'refund-excess',1000,'',${refundEvent},${randomUUID()}) as result`
        )[0].result,
    );
    assert.equal(excessRefund.state, "applied");
    assert.equal(
      (
        await tx`select credits_to_revoke from public.refunds where id=${excessRefund.refundId}`
      )[0].credits_to_revoke,
      "0",
    );
    assert.equal(
      (
        await tx`select state from public.purchases where id=${purchase.purchaseId}`
      )[0].state,
      "refunded",
    );
    console.log(
      "OK 7: remboursement du paiement excédentaire sans reprise de crédits",
    );

    const pendingPurchase = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.create_purchase(${revision},1000,'XOF',7,${randomUUID()}) as result`
        )[0].result,
    );
    const pendingPayment = await as(
      tx,
      "model_payment_adapter",
      async () =>
        (
          await tx`select model_private.register_payment_attempt(${pendingPurchase.purchaseId},${provider},${account},'payment-partial',${randomUUID()}) as result`
        )[0].result,
    );
    await as(
      tx,
      "model_payment_adapter",
      () =>
        tx`select model_private.apply_payment_event(${provider},${account},'event-partial','payment-partial',${pendingPurchase.purchaseId},'confirmed',1000,'XOF')`,
    );
    await tx`select set_config('request.jwt.claim.sub',${finance},true)`;
    const partial = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.apply_refund_admin(${pendingPayment.paymentId},'refund-partial',400,'politique à définir',${randomUUID()}) as result`
        )[0].result,
    );
    assert.equal(partial.state, "review");
    assert.equal(
      (
        await tx`select credits_to_revoke from public.refunds where id=${partial.refundId}`
      )[0].credits_to_revoke,
      "0",
    );
    assert.equal(
      (
        await tx`select state from public.purchases where id=${pendingPurchase.purchaseId}`
      )[0].state,
      "paid",
    );
    console.log(
      "OK 8: remboursement partiel conservé en revue sans retrait automatique",
    );

    await tx`select set_config('request.jwt.claim.sub',${owner},true)`;
    const heldPurchase = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.create_purchase(${revision},1000,'XOF',7,${randomUUID()}) as result`
        )[0].result,
    );
    const heldPayment = await as(
      tx,
      "model_payment_adapter",
      async () =>
        (
          await tx`select model_private.register_payment_attempt(${heldPurchase.purchaseId},${provider},${account},'payment-held',${randomUUID()}) as result`
        )[0].result,
    );
    await as(
      tx,
      "model_payment_adapter",
      () =>
        tx`select model_private.apply_payment_event(${provider},${account},'event-held','payment-held',${heldPurchase.purchaseId},'confirmed',1000,'XOF')`,
    );
    const [{ id: heldLot }] =
      await tx`select id from public.credit_lots where purchase_id=${heldPurchase.purchaseId}`;
    const heldDocument = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.create_document('CV de réservation','fr',${randomUUID()}) as result`
        )[0].result,
    );
    const heldService = randomUUID();
    const heldRevision = randomUUID();
    await tx`insert into public.services(id,code,enabled) values(${heldService},'ats',false)`;
    await tx`insert into public.service_revisions(id,service_id,number,cost_credits,max_attempts,deadline_seconds,attempt_timeout_seconds,lease_seconds,input_contract,result_contract)
      values(${heldRevision},${heldService},1,5,3,300,20,60,'validation_cv_v1','validation_ats_v1')`;
    const [{ id: heldJob }] =
      await tx`insert into public.jobs(owner_id,document_id,service_revision_id,request_key,request_fingerprint,deadline_at)
      values(${owner},${heldDocument.documentId},${heldRevision},${randomUUID()},'validation',now()+interval '5 minutes') returning id`;
    const [{ id: heldReservation }] =
      await tx`insert into public.credit_reservations(wallet_id,job_id,operation_key,quantity)
      values(${walletId},${heldJob},${`validation-held-${randomUUID()}`},5) returning id`;
    await tx`insert into public.credit_allocations(reservation_id,lot_id,wallet_id,quantity)
      values(${heldReservation},${heldLot},${walletId},5)`;
    await tx`select set_config('request.jwt.claim.sub',${finance},true)`;
    const heldRefund = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.apply_refund_admin(${heldPayment.paymentId},'refund-held',1000,'validation réservation',${randomUUID()}) as result`
        )[0].result,
    );
    assert.equal(heldRefund.state, "pending");
    assert.equal(
      (await tx`select state from public.wallets where id=${walletId}`)[0]
        .state,
      "blocked",
    );
    await tx`update public.credit_reservations set state='released',resolved_at=now() where id=${heldReservation}`;
    assert.equal(
      await as(
        tx,
        "model_payment_adapter",
        async () =>
          (await tx`select model_private.reconcile_refunds(20) as count`)[0]
            .count,
      ),
      1,
    );
    assert.equal(
      (
        await tx`select state from public.refunds where id=${heldRefund.refundId}`
      )[0].state,
      "applied",
    );
    assert.equal(
      (await tx`select state from public.wallets where id=${walletId}`)[0]
        .state,
      "active",
    );
    console.log(
      "OK 9: réservation, libération puis réconciliation du remboursement",
    );

    await tx`select set_config('request.jwt.claim.sub',${owner},true)`;
    const capturedPurchase = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.create_purchase(${revision},1000,'XOF',7,${randomUUID()}) as result`
        )[0].result,
    );
    const capturedPayment = await as(
      tx,
      "model_payment_adapter",
      async () =>
        (
          await tx`select model_private.register_payment_attempt(${capturedPurchase.purchaseId},${provider},${account},'payment-captured',${randomUUID()}) as result`
        )[0].result,
    );
    await as(
      tx,
      "model_payment_adapter",
      () =>
        tx`select model_private.apply_payment_event(${provider},${account},'event-captured','payment-captured',${capturedPurchase.purchaseId},'confirmed',1000,'XOF')`,
    );
    const [{ id: capturedLot }] =
      await tx`select id from public.credit_lots where purchase_id=${capturedPurchase.purchaseId}`;
    const [{ id: capturedJob }] =
      await tx`insert into public.jobs(owner_id,document_id,service_revision_id,request_key,request_fingerprint,deadline_at)
      values(${owner},${heldDocument.documentId},${heldRevision},${randomUUID()},'validation',now()+interval '5 minutes') returning id`;
    const [{ id: capturedReservation }] =
      await tx`insert into public.credit_reservations(wallet_id,job_id,operation_key,quantity)
      values(${walletId},${capturedJob},${`validation-captured-${randomUUID()}`},5) returning id`;
    await tx`insert into public.credit_allocations(reservation_id,lot_id,wallet_id,quantity)
      values(${capturedReservation},${capturedLot},${walletId},5)`;
    await tx`select set_config('request.jwt.claim.sub',${finance},true)`;
    const capturedRefund = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.apply_refund_admin(${capturedPayment.paymentId},'refund-captured',1000,'validation capture',${randomUUID()}) as result`
        )[0].result,
    );
    assert.equal(capturedRefund.state, "pending");
    await tx`insert into public.credit_movements(wallet_id,lot_id,delta,kind,operation_key,job_id,reason_code)
      values(${walletId},${capturedLot},-5,'consume',${`validation-capture-${randomUUID()}`},${capturedJob},'validation_capture')`;
    await tx`update public.credit_reservations set state='captured',resolved_at=now() where id=${capturedReservation}`;
    assert.equal(
      await as(
        tx,
        "model_payment_adapter",
        async () =>
          (await tx`select model_private.reconcile_refunds(20) as count`)[0]
            .count,
      ),
      1,
    );
    const [{ id: captureIncident, unrecovered_credits: missingCaptured }] =
      await tx`select id,unrecovered_credits from public.financial_incidents where refund_id=${capturedRefund.refundId}`;
    assert.equal(missingCaptured, "5");
    assert.equal(
      (await tx`select state from public.wallets where id=${walletId}`)[0]
        .state,
      "blocked",
    );
    await as(
      tx,
      "authenticated",
      () =>
        tx`select public.resolve_incident(${captureIncident},'loss_accepted','validation clôture',${randomUUID()})`,
    );
    assert.equal(
      (await tx`select state from public.wallets where id=${walletId}`)[0]
        .state,
      "active",
    );
    console.log(
      "OK 10: capture pendant attente, perte constatée et résolution",
    );

    await tx`select set_config('request.jwt.claim.sub',${owner},true)`;
    const consumedPurchase = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.create_purchase(${revision},1000,'XOF',7,${randomUUID()}) as result`
        )[0].result,
    );
    const consumedPayment = await as(
      tx,
      "model_payment_adapter",
      async () =>
        (
          await tx`select model_private.register_payment_attempt(${consumedPurchase.purchaseId},${provider},${account},'payment-consumed',${randomUUID()}) as result`
        )[0].result,
    );
    await as(
      tx,
      "model_payment_adapter",
      () =>
        tx`select model_private.apply_payment_event(${provider},${account},'event-consumed','payment-consumed',${consumedPurchase.purchaseId},'confirmed',1000,'XOF')`,
    );
    const [{ id: consumedLot }] = await tx`select id from public.credit_lots
      where purchase_id=${consumedPurchase.purchaseId}`;
    // The fixture simulates three credits already captured from this purchase lot.
    await tx`insert into public.credit_movements(wallet_id,lot_id,delta,kind,operation_key,reason_code)
      values(${walletId},${consumedLot},-3,'consume',${`validation-consumed-${randomUUID()}`},'validation_prior_capture')`;
    await tx`select set_config('request.jwt.claim.sub',${finance},true)`;
    const consumedRefund = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.apply_refund_admin(${consumedPayment.paymentId},'refund-consumed',1000,'validation après dépense',${randomUUID()}) as result`
        )[0].result,
    );
    assert.equal(consumedRefund.state, "applied");
    assert.equal(
      (
        await tx`select unrecovered_credits from public.financial_incidents where refund_id=${consumedRefund.refundId}`
      )[0].unrecovered_credits,
      "3",
    );
    assert.equal(
      (await tx`select state from public.wallets where id=${walletId}`)[0]
        .state,
      "blocked",
    );
    console.log(
      "OK 11: crédits déjà consommés, incident et blocage du portefeuille",
    );

    await tx`select set_config('request.jwt.claim.sub',${owner},true)`;

    await assert.rejects(
      () =>
        tx.savepoint((sp) =>
          as(
            sp,
            "authenticated",
            () => sp`select id from public.payment_events`,
          ),
        ),
      /permission denied/,
    );
    await assert.rejects(
      () =>
        tx.savepoint((sp) =>
          as(
            sp,
            "authenticated",
            () =>
              sp`select model_private.apply_payment_event(${provider},${account},'forged','payment-1',null,'confirmed',1000,'XOF')`,
          ),
        ),
      /permission denied/,
    );
    console.log("OK 12: écritures de paiement réservées à l’adaptateur");
    throw rollback;
  });
} catch (error) {
  if (error !== rollback) {
    await db.end();
    throw error;
  }
}

const concurrentOwner = randomUUID();
const concurrentPack = randomUUID();
const concurrentRevision = randomUUID();
const concurrentAccount = randomUUID();
const concurrentProvider = "local_concurrent_validation";
let concurrentWallet;
try {
  const fixture = await db.begin(async (tx) => {
    await tx`insert into auth.users(id,email,email_confirmed_at)
      values(${concurrentOwner},${`validation-${concurrentOwner}@example.invalid`},now())`;
    await tx`insert into public.packs(id,code,name_fr,name_en,enabled)
      values(${concurrentPack},${`validation-${concurrentPack}`},'Validation','Validation',true)`;
    await tx`insert into public.pack_revisions(id,pack_id,number,credits,amount_minor,currency,currency_exponent)
      values(${concurrentRevision},${concurrentPack},1,7,1000,'XOF',0)`;
    await tx`update public.packs set current_revision_id=${concurrentRevision} where id=${concurrentPack}`;
    await tx`insert into model_private.payment_adapter_accounts(provider,provider_account,actor_ref,enabled)
      values(${concurrentProvider},${concurrentAccount},${randomUUID()},true)`;
    await tx`select set_config('request.jwt.claim.sub',${concurrentOwner},true)`;
    await as(
      tx,
      "authenticated",
      () => tx`select public.ensure_account('fr',${randomUUID()})`,
    );
    concurrentWallet = (
      await tx`select id from public.wallets where user_id=${concurrentOwner}`
    )[0].id;
    const purchase = await as(
      tx,
      "authenticated",
      async () =>
        (
          await tx`select public.create_purchase(${concurrentRevision},1000,'XOF',7,${randomUUID()}) as result`
        )[0].result,
    );
    await as(
      tx,
      "model_payment_adapter",
      () =>
        tx`select model_private.register_payment_attempt(${purchase.purchaseId},${concurrentProvider},${concurrentAccount},'concurrent-payment-1',${randomUUID()})`,
    );
    await as(
      tx,
      "model_payment_adapter",
      () =>
        tx`select model_private.register_payment_attempt(${purchase.purchaseId},${concurrentProvider},${concurrentAccount},'concurrent-payment-2',${randomUUID()})`,
    );
    return purchase;
  });
  await Promise.all(
    [1, 2].map((number) =>
      db.begin(async (tx) => {
        await as(
          tx,
          "model_payment_adapter",
          () =>
            tx`select model_private.apply_payment_event(${concurrentProvider},${concurrentAccount},${`concurrent-event-${number}`},${`concurrent-payment-${number}`},${fixture.purchaseId},'confirmed',1000,'XOF')`,
        );
      }),
    ),
  );
  assert.equal(
    (
      await db`select count(*)::int as count from public.credit_lots where purchase_id=${fixture.purchaseId}`
    )[0].count,
    1,
  );
  assert.equal(
    (
      await db`select count(*)::int as count from public.financial_incidents where wallet_id=${concurrentWallet} and kind='double_payment'`
    )[0].count,
    1,
  );
  console.log(
    "OK 13: deux confirmations simultanées, un seul lot et un incident",
  );
} finally {
  if (concurrentWallet) {
    await db.begin(async (tx) => {
      await tx`delete from public.payment_events where provider=${concurrentProvider} and provider_account=${concurrentAccount}`;
      await tx`delete from public.financial_incidents where wallet_id=${concurrentWallet}`;
      await tx`delete from public.credit_movements where wallet_id=${concurrentWallet}`;
      await tx`delete from public.credit_lots where wallet_id=${concurrentWallet}`;
      await tx`delete from public.payments where purchase_id in
        (select id from public.purchases where wallet_id=${concurrentWallet})`;
      await tx`delete from public.purchases where wallet_id=${concurrentWallet}`;
      await tx`update public.packs set current_revision_id=null where id=${concurrentPack}`;
      await tx`delete from public.pack_revisions where pack_id=${concurrentPack}`;
      await tx`delete from public.packs where id=${concurrentPack}`;
      await tx`delete from model_private.payment_adapter_accounts where provider=${concurrentProvider} and provider_account=${concurrentAccount}`;
      await tx`delete from model_private.mutation_receipts where owner_id=${concurrentOwner}`;
      await tx`delete from public.wallets where id=${concurrentWallet}`;
      await tx`delete from public.profiles where user_id=${concurrentOwner}`;
      await tx`delete from auth.users where id=${concurrentOwner}`;
    });
  }
  await db.end();
}
