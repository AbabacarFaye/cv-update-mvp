import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import {
  processModelMessage,
  reconcileModelJobs,
  validationResult,
} from "../apps/worker/src/model.ts";
import { isCvContentV1 } from "../packages/contracts/src/cv.ts";

// Isolated local fixtures only. Never loads remote credentials or resets the database.
const db = postgres("postgres://postgres:postgres@127.0.0.1:54322/postgres", {
  max: 4,
  connect_timeout: 5,
  onnotice: () => {},
  connection: {
    application_name: "model_local_validation",
    statement_timeout: 10000,
  },
});
const owners = [randomUUID(), randomUUID(), randomUUID()];
const template = randomUUID(),
  revision = randomUUID(),
  service = randomUUID(),
  tariff = randomUUID(),
  importService = randomUUID(),
  importTariff = randomUUID();
const content = {
  schemaVersion: 1,
  contact: {
    fullName: null,
    email: null,
    phone: null,
    location: null,
    links: [],
  },
  headline: "Validation",
  summary: "",
  sections: [],
};
const user = (owner, run) =>
  db.begin(async (tx) => {
    await tx`set local role authenticated`;
    await tx`select set_config('request.jwt.claim.sub',${owner},true)`;
    return run(tx);
  });
const worker = (run) =>
  db.begin(async (tx) => {
    await tx`set local role foundation_worker`;
    return run(tx);
  });
const fails = async (run, code) =>
  assert.rejects(run, (error) => error.message === code, code);
let installed = false;
let passed = 0;
function pass(label) {
  passed++;
  console.log(`OK ${passed}: ${label}`);
}
try {
  const existing = await db`select id from public.services where code='ats'`;
  assert.equal(
    existing.length,
    0,
    "Le service ATS existe déjà : refus de modifier un catalogue existant.",
  );
  assert.equal(
    (await db`select id from public.services where code='import'`).length,
    0,
  );
  const pending =
    await db`select id from public.jobs where status in ('queued','running')`;
  assert.equal(
    pending.length,
    0,
    "Des tâches existent : la validation ne doit pas les traiter.",
  );
  await db.begin(async (tx) => {
    for (let i = 0; i < owners.length; i++) {
      await tx`insert into auth.users(id,email,email_confirmed_at) values(${owners[i]},${`validation-${owners[i]}@example.invalid`},${i === 2 ? null : new Date()})`;
    }
    await tx`insert into public.templates(id,code,name_fr,name_en,enabled) values(${template},${`validation-${template}`},'Validation','Validation',true)`;
    await tx`insert into public.template_revisions(id,template_id,number,renderer_key,renderer_version,settings_schema,default_settings,state)
      values(${revision},${template},1,'validation','1','{"type":"object","additionalProperties":false}','{}','published')`;
    await tx`insert into public.services(id,code,enabled) values(${service},'ats',true)`;
    await tx`insert into public.service_revisions(id,service_id,number,cost_credits,max_attempts,deadline_seconds,attempt_timeout_seconds,lease_seconds,input_contract,result_contract)
      values(${tariff},${service},1,1,3,300,20,60,'validation_cv_v1','validation_ats_v1')`;
    await tx`update public.services set current_revision_id=${tariff} where id=${service}`;
    await tx`insert into public.services(id,code,enabled) values(${importService},'import',true)`;
    await tx`insert into public.service_revisions(id,service_id,number,cost_credits,max_attempts,deadline_seconds,attempt_timeout_seconds,lease_seconds,input_contract,result_contract)
      values(${importTariff},${importService},1,0,3,300,20,60,'validation_file_v1','validation_import_v1')`;
    await tx`update public.services set current_revision_id=${importTariff} where id=${importService}`;
  });
  installed = true;
  const ensure = (owner, key = randomUUID()) =>
    user(
      owner,
      async (tx) =>
        (await tx`select public.ensure_account('fr',${key}) as result`)[0]
          .result,
    );
  const [account] = await Promise.all([ensure(owners[0]), ensure(owners[0])]);
  await ensure(owners[1]);
  await ensure(owners[2]);
  let [{ count, balance }] =
    await db`select count(distinct l.id)::int as count,sum(m.delta)::text as balance from public.credit_lots l join public.credit_movements m on m.lot_id=l.id where l.wallet_id=${account.walletId}`;
  assert.equal(count, 1);
  assert.equal(balance, "20");
  const [{ unverified }] =
    await db`select count(*)::int as unverified from public.credit_lots l join public.wallets w on w.id=l.wallet_id where w.user_id=${owners[2]}`;
  assert.equal(unverified, 0);
  await db`update auth.users set email_confirmed_at=now() where id=${owners[2]}`;
  await ensure(owners[2]);
  await ensure(owners[2]);
  pass("bonus après email vérifié, concurrent et unique (AC-5, AC-7)");
  const key = randomUUID();
  const create = () =>
    user(
      owners[0],
      async (tx) =>
        (
          await tx`select public.create_document('CV de validation','fr',${key}) as result`
        )[0].result,
    );
  const document = await create();
  assert.deepEqual(await create(), document);
  await fails(
    () =>
      user(
        owners[0],
        (tx) => tx`select public.create_document('Autre nom','fr',${key})`,
      ),
    "idempotency_conflict",
  );
  const readOther = await user(
    owners[1],
    (tx) => tx`select id from public.documents where id=${document.documentId}`,
  );
  assert.equal(readOther.length, 0);
  await fails(
    () =>
      user(
        owners[1],
        (tx) =>
          tx`select public.save_draft(${document.variantId},${tx.json(content)},${revision},'{}',0,${randomUUID()})`,
      ),
    "not_found",
  );
  pass("création répétée et isolation des propriétaires (AC-1, AC-7)");
  assert.ok(isCvContentV1(content));
  assert.equal(isCvContentV1({ ...content, surprise: true }), false);
  const invalid = {
    ...content,
    sections: [{ id: randomUUID(), kind: "unknown", title: "", items: [] }],
  };
  assert.equal(isCvContentV1(invalid), false);
  for (const kind of [null, "unknown"]) {
    const malformed = {
      ...content,
      sections: [{ id: randomUUID(), kind, title: "", items: [] }],
    };
    const [{ valid }] =
      await db`select model_private.valid_content(${db.json(malformed)}) as valid`;
    assert.equal(valid, false);
  }
  await fails(
    () =>
      user(
        owners[0],
        (tx) =>
          tx`select public.save_draft(${document.variantId},${tx.json(invalid)},${revision},'{}',0,${randomUUID()})`,
      ),
    "invalid_content",
  );
  await user(
    owners[0],
    (tx) =>
      tx`select public.save_draft(${document.variantId},${tx.json(content)},${revision},'{}',0,${randomUUID()})`,
  );
  await fails(
    () =>
      user(
        owners[0],
        (tx) =>
          tx`select public.save_draft(${document.variantId},${tx.json(content)},${revision},'{}',0,${randomUUID()})`,
      ),
    "draft_conflict",
  );
  const [{ result: published }] = await user(
    owners[0],
    (tx) =>
      tx`select public.publish_draft(${document.variantId},1,null,${randomUUID()}) as result`,
  );
  assert.equal(published.revision, "2");
  await assert.rejects(
    () => db`insert into public.versions(owner_id,document_id,variant_id,number,origin,content,template_revision_id,settings)
      values(${owners[1]},${document.documentId},${document.variantId},2,'manual',${db.json(content)},${revision},'{}')`,
    (error) => error.code === "23503",
  );
  await fails(
    () =>
      db`update public.versions set content=${db.json(content)} where id=${published.versionId}`,
    "immutable_record",
  );
  pass("contenu structuré, sauvegarde et publication atomique");
  const variantKey = randomUUID();
  const [{ result: translated }] = await user(
    owners[0],
    (tx) =>
      tx`select public.create_variant(${document.documentId},'English','translation','en',${published.versionId},null,${variantKey}) as result`,
  );
  const [{ result: repeatedVariant }] = await user(
    owners[0],
    (tx) =>
      tx`select public.create_variant(${document.documentId},'English','translation','en',${published.versionId},null,${variantKey}) as result`,
  );
  assert.deepEqual(repeatedVariant, translated);
  const [{ base_version_id: translationBase }] =
    await db`select base_version_id from public.drafts where variant_id=${translated.variantId}`;
  assert.equal(translationBase, published.versionId);
  await fails(
    () =>
      user(
        owners[1],
        (tx) =>
          tx`select public.create_variant(${document.documentId},'Forge','translation','en',${published.versionId},null,${randomUUID()})`,
      ),
    "not_found",
  );
  const [{ result: adapted }] = await user(
    owners[0],
    (tx) =>
      tx`select public.create_variant(${document.documentId},'Target','adaptation','fr',${published.versionId},${tx.json({ text: "Synthetic offer", jobTitle: "Engineer" })},${randomUUID()}) as result`,
  );
  const [{ text: offer }] =
    await db`select text from public.target_offers where variant_id=${adapted.variantId}`;
  assert.equal(offer, "Synthetic offer");
  await fails(
    () =>
      user(
        owners[0],
        (tx) =>
          tx`select public.create_variant(${document.documentId},'Invalid','adaptation','fr',null,null,${randomUUID()})`,
      ),
    "invalid_offer",
  );
  const [{ result: restored }] = await user(
    owners[0],
    (tx) =>
      tx`select public.restore_version(${published.versionId},${translated.variantId},0,null,${randomUUID()}) as result`,
  );
  const [{ source_version_id: restoreSource, origin: restoreOrigin }] =
    await db`select source_version_id,origin from public.versions where id=${restored.versionId}`;
  assert.equal(restoreSource, published.versionId);
  assert.equal(restoreOrigin, "restore");
  const proposed = randomUUID();
  await db`insert into public.versions(id,owner_id,document_id,variant_id,number,source_version_id,origin,content,template_revision_id,settings)
    values(${proposed},${owners[0]},${document.documentId},${translated.variantId},2,${restored.versionId},'ai',${db.json(content)},${revision},'{}')`;
  const [{ result: rejected }] = await user(
    owners[0],
    (tx) =>
      tx`select public.decide_proposal(${proposed},'rejected',1,${restored.versionId},${randomUUID()}) as result`,
  );
  assert.equal(rejected.decision, "rejected");
  await fails(
    () =>
      user(
        owners[0],
        (tx) =>
          tx`select public.decide_proposal(${proposed},'accepted',1,${restored.versionId},${randomUUID()})`,
      ),
    "already_decided",
  );
  const [{ result: restoredProposal }] = await user(
    owners[0],
    (tx) =>
      tx`select public.restore_version(${proposed},${translated.variantId},1,${restored.versionId},${randomUUID()}) as result`,
  );
  assert.equal(restoredProposal.number, "3");
  const proposedLate = randomUUID();
  await db`insert into public.versions(id,owner_id,document_id,variant_id,number,source_version_id,origin,content,template_revision_id,settings)
    values(${proposedLate},${owners[0]},${document.documentId},${translated.variantId},4,${restoredProposal.versionId},'ai',${db.json(content)},${revision},'{}')`;
  await fails(
    () =>
      user(
        owners[0],
        (tx) =>
          tx`select public.decide_proposal(${proposedLate},'accepted',1,${restoredProposal.versionId},${randomUUID()})`,
      ),
    "draft_conflict",
  );
  const [{ result: accepted }] = await user(
    owners[0],
    (tx) =>
      tx`select public.decide_proposal(${proposedLate},'accepted',2,${restoredProposal.versionId},${randomUUID()}) as result`,
  );
  assert.equal(accepted.currentVersionId, proposedLate);
  await fails(
    () =>
      user(
        owners[0],
        (tx) =>
          tx`select public.restore_version(${published.versionId},${translated.variantId},0,null,${randomUUID()})`,
      ),
    "draft_conflict",
  );
  const [{ file: original }] = await user(
    owners[0],
    (tx) =>
      tx`select public.register_file(${document.documentId},'application/pdf',123,null,${randomUUID()}) as file`,
  );
  assert.match(original.objectKey, /^model\//);
  const [{ result: availableFile }] = await worker(
    (tx) =>
      tx`select model_private.complete_file(${original.fileId},'application/pdf',123,null) as result`,
  );
  assert.equal(availableFile.state, "available");
  await fails(
    () =>
      worker(
        (tx) =>
          tx`select model_private.complete_file(${original.fileId},'application/pdf',124,null)`,
      ),
    "invalid_file",
  );
  const importStart = (
    variantId,
    draftRevision,
    currentVersionId,
    key = randomUUID(),
  ) =>
    user(
      owners[0],
      async (tx) =>
        (
          await tx`select public.start_job('import',${importTariff},0,${original.fileId},${variantId},${revision},'{}',${draftRevision},${currentVersionId},${key}) as result`
        )[0].result.jobId,
    );
  const autoImport = await importStart(translated.variantId, 3, proposedLate);
  const [{ claim: autoClaim }] = await worker(
    (tx) => tx`select model_private.claim_job(${autoImport}) as claim`,
  );
  assert.equal(autoClaim.file.id, original.fileId);
  const [{ result: autoComplete }] = await worker(
    (tx) =>
      tx`select model_private.complete_job(${autoImport},${autoClaim.leaseToken},${tx.json({ content })}) as result`,
  );
  assert.equal(autoComplete.adopted, true);
  const [{ current_version_id: afterAuto }] =
    await db`select current_version_id from public.variants where id=${translated.variantId}`;
  assert.equal(afterAuto, autoComplete.importedVersionId);
  const staleImport = await importStart(
    document.variantId,
    2,
    published.versionId,
  );
  const [{ claim: staleClaim }] = await worker(
    (tx) => tx`select model_private.claim_job(${staleImport}) as claim`,
  );
  await user(
    owners[0],
    (tx) =>
      tx`select public.save_draft(${document.variantId},${tx.json(content)},${revision},'{}',2,${randomUUID()})`,
  );
  const [{ result: staleComplete }] = await worker(
    (tx) =>
      tx`select model_private.complete_job(${staleImport},${staleClaim.leaseToken},${tx.json({ content })}) as result`,
  );
  assert.equal(staleComplete.adopted, false);
  const [{ current_version_id: afterStale }] =
    await db`select current_version_id from public.variants where id=${document.variantId}`;
  assert.equal(afterStale, published.versionId);
  await fails(
    () =>
      user(
        owners[0],
        (tx) =>
          tx`select public.adopt_import(${staleImport},2,${published.versionId},${randomUUID()})`,
      ),
    "draft_conflict",
  );
  const adoptKey = randomUUID();
  const [{ result: adoptedImport }] = await user(
    owners[0],
    (tx) =>
      tx`select public.adopt_import(${staleImport},3,${published.versionId},${adoptKey}) as result`,
  );
  assert.equal(adoptedImport.versionId, staleComplete.importedVersionId);
  await user(
    owners[0],
    (tx) =>
      tx`select public.save_draft(${document.variantId},${tx.json(content)},${revision},'{}',4,${randomUUID()})`,
  );
  const [{ result: adoptionReplay }] = await user(
    owners[0],
    (tx) =>
      tx`select public.adopt_import(${staleImport},3,${published.versionId},${adoptKey}) as result`,
  );
  assert.deepEqual(adoptionReplay, adoptedImport);
  const [{ revision: afterReplay }] =
    await db`select revision from public.drafts where variant_id=${document.variantId}`;
  assert.equal(afterReplay, "5");
  pass(
    "variantes, offre, provenance, décisions et original (AC-2, AC-3, AC-4)",
  );
  pass(
    "import figé, adoption différée et répétition sans écrasement (AC-2, AC-3, AC-7)",
  );
  const start = (key = randomUUID()) =>
    user(
      owners[0],
      async (tx) =>
        (
          await tx`select public.start_job('ats',${tariff},1,${published.versionId},${key}) as result`
        )[0].result.jobId,
    );
  const request = randomUUID();
  const job = await start(request);
  assert.equal(await start(request), job);
  await fails(
    () =>
      user(
        owners[0],
        (tx) =>
          tx`select public.start_job('ats',${tariff},2,${published.versionId},${randomUUID()})`,
      ),
    "price_changed",
  );
  await fails(
    () => user(owners[1], (tx) => tx`select public.read_job(${job})`),
    "not_found",
  );
  const [{ reserved }] =
    await db`select sum(quantity)::text as reserved from public.credit_reservations where job_id=${job} and state='held'`;
  assert.equal(reserved, "1");
  await worker(async (tx) => {
    await reconcileModelJobs(tx);
    assert.equal(await processModelMessage(tx, "local"), true);
  });
  const [{ result: view }] = await user(
    owners[0],
    (tx) => tx`select public.read_job(${job}) as result`,
  );
  assert.equal(view.status, "succeeded");
  assert.equal(view.content, undefined);
  await worker(
    (tx) =>
      tx`select model_private.complete_job(${job},${randomUUID()},${tx.json(validationResult)})`,
  );
  const [{ charges }] =
    await db`select count(*)::int as charges from public.credit_movements where job_id=${job}`;
  assert.equal(charges, 1);
  const analyses = await user(
    owners[0],
    (tx) =>
      tx`select score,input_version_id from public.analyses where job_id=${job}`,
  );
  assert.equal(analyses.length, 1);
  assert.equal(analyses[0].input_version_id, published.versionId);
  pass(
    "file et code du worker réel, résultat et débit uniques (AC-6, AC-7, AC-12)",
  );

  const stale = await start();
  const [{ claim: first }] = await worker(
    (tx) => tx`select model_private.claim_job(${stale}) as claim`,
  );
  await fails(
    () =>
      worker(
        (tx) =>
          tx`select model_private.complete_job(${stale},${randomUUID()},${tx.json(validationResult)})`,
      ),
    "stale_lease",
  );
  await db`update public.jobs set lease_until=clock_timestamp()-interval '1 second' where id=${stale}`;
  const [{ claim: second }] = await worker(
    (tx) => tx`select model_private.claim_job(${stale}) as claim`,
  );
  assert.notEqual(first.leaseToken, second.leaseToken);
  await fails(
    () =>
      worker(
        (tx) =>
          tx`select model_private.complete_job(${stale},${first.leaseToken},${tx.json(validationResult)})`,
      ),
    "stale_lease",
  );
  await worker(
    (tx) =>
      tx`select model_private.fail_attempt(${stale},${second.leaseToken})`,
  );
  const [{ claim: third }] = await worker(
    (tx) => tx`select model_private.claim_job(${stale}) as claim`,
  );
  await worker(
    (tx) => tx`select model_private.fail_attempt(${stale},${third.leaseToken})`,
  );
  const [{ status: failedStatus, attempt_count }] =
    await db`select status,attempt_count from public.jobs where id=${stale}`;
  assert.equal(failedStatus, "failed");
  assert.equal(attempt_count, 3);
  const [{ state: released }] =
    await db`select state from public.credit_reservations where job_id=${stale}`;
  assert.equal(released, "released");
  pass("ancien bail refusé, essais bornés et crédits libérés (AC-6, AC-8)");

  const expired = await start();
  await db`delete from pgmq.q_cv_jobs where message->>'jobId'=${expired}`;
  await worker((tx) => reconcileModelJobs(tx));
  const [{ repaired }] =
    await db`select count(*)::int as repaired from pgmq.q_cv_jobs where message->>'jobId'=${expired}`;
  assert.equal(repaired, 1);
  await db`update public.jobs set deadline_at=clock_timestamp()-interval '1 second' where id=${expired}`;
  await worker((tx) => reconcileModelJobs(tx));
  await worker(
    (tx) =>
      tx`select model_private.complete_job(${expired},${randomUUID()},${tx.json(validationResult)})`,
  );
  const [{ status: expiredStatus }] =
    await db`select status from public.jobs where id=${expired}`;
  assert.equal(expiredStatus, "failed");
  pass(
    "message perdu réparé, échéance absolue et résultat tardif ignoré (AC-8)",
  );

  // Nineteen remaining credits: twenty concurrent starts must admit exactly nineteen.
  const races = await Promise.allSettled(
    Array.from({ length: 20 }, () => start()),
  );
  assert.equal(races.filter((r) => r.status === "fulfilled").length, 19);
  const refused = races.filter((r) => r.status === "rejected");
  assert.equal(refused.length, 1);
  assert.equal(refused[0].reason.message, "insufficient_credits");
  const [{ available }] =
    await db`select sum(model_private.lot_available(id))::text as available from public.credit_lots where wallet_id=${account.walletId}`;
  assert.equal(available, "0");
  pass("lancements concurrents sans disponible négatif (AC-6)");

  const privileges =
    await db`select role_name,table_name,has_table_privilege(role_name,table_name,'INSERT,UPDATE,DELETE,TRUNCATE') as writable
    from (values('anon'),('authenticated'),('foundation_worker')) roles(role_name)
    cross join (values('public.documents'),('public.versions'),('public.wallets'),('public.credit_movements'),('public.jobs'),('pgmq.q_cv_jobs')) tables(table_name)`;
  assert.ok(privileges.every((p) => !p.writable));
  await db`insert into model_private.admin_roles(user_id,role) values(${owners[1]},'support')`;
  const hidden = await user(
    owners[1],
    (tx) => tx`select id from public.analyses where job_id=${job}`,
  );
  assert.equal(hidden.length, 0);
  const [{ access }] =
    await db`select has_function_privilege('authenticated','model_private.complete_job(uuid,uuid,jsonb)','EXECUTE') as access`;
  assert.equal(access, false);
  await db`update public.profiles set state='suspended' where user_id=${owners[0]}`;
  const afterSuspension = await user(
    owners[0],
    (tx) => tx`select id from public.versions where id=${published.versionId}`,
  );
  assert.equal(afterSuspension.length, 0);
  await fails(() => start(), "account_inactive");
  await worker(async (tx) => {
    assert.equal(await processModelMessage(tx, "local"), true);
  });
  pass(
    "droits directs refusés, administrateur sans contenu, profil suspendu (AC-1)",
  );
  console.log(
    `${passed} groupes de validations PostgreSQL réussis. Données synthétiques uniquement.`,
  );
} finally {
  if (installed)
    await db.begin(async (tx) => {
      // Only rows owned by the UUIDs created by this run are removed.
      await tx`delete from pgmq.q_cv_jobs where message->>'jobId' in (select id::text from public.jobs where owner_id in ${tx(owners)})`;
      await tx`delete from pgmq.a_cv_jobs where message->>'jobId' in (select id::text from public.jobs where owner_id in ${tx(owners)})`;
      await tx`delete from public.credit_allocations where wallet_id in (select id from public.wallets where user_id in ${tx(owners)})`;
      await tx`delete from public.credit_movements where wallet_id in (select id from public.wallets where user_id in ${tx(owners)})`;
      await tx`delete from public.credit_reservations where wallet_id in (select id from public.wallets where user_id in ${tx(owners)})`;
      await tx`delete from public.credit_lots where wallet_id in (select id from public.wallets where user_id in ${tx(owners)})`;
      await tx`delete from public.job_results where job_id in (select id from public.jobs where owner_id in ${tx(owners)})`;
      await tx`delete from public.analyses where owner_id in ${tx(owners)}`;
      await tx`delete from public.jobs where owner_id in ${tx(owners)}`;
      await tx`delete from public.files where owner_id in ${tx(owners)}`;
      await tx`delete from public.proposal_decisions where owner_id in ${tx(owners)}`;
      await tx`delete from public.target_offers where owner_id in ${tx(owners)}`;
      await tx`delete from public.drafts where owner_id in ${tx(owners)}`;
      await tx`update public.variants set current_version_id=null where owner_id in ${tx(owners)}`;
      await tx`delete from public.versions where owner_id in ${tx(owners)}`;
      await tx`delete from model_private.mutation_receipts where owner_id in ${tx(owners)}`;
      await tx`delete from public.variants where owner_id in ${tx(owners)}`;
      await tx`delete from public.documents where owner_id in ${tx(owners)}`;
      await tx`delete from public.wallets where user_id in ${tx(owners)}`;
      await tx`delete from model_private.admin_roles where user_id in ${tx(owners)}`;
      await tx`delete from public.profiles where user_id in ${tx(owners)}`;
      await tx`delete from auth.users where id in ${tx(owners)}`;
      await tx`update public.services set current_revision_id=null where id=${service}`;
      await tx`update public.services set current_revision_id=null where id=${importService}`;
      await tx`delete from public.service_revisions where id=${tariff}`;
      await tx`delete from public.service_revisions where id=${importTariff}`;
      await tx`delete from public.services where id=${service}`;
      await tx`delete from public.services where id=${importService}`;
      await tx`delete from public.template_revisions where id=${revision}`;
      await tx`delete from public.templates where id=${template}`;
    });
  await db.end({ timeout: 5 });
}
