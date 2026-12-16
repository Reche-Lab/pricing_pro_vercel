import { createHash } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { createCompanyLookup } from "./company-lookup";

export const lookupCommerceCompany = createCompanyLookup({
  async reservePrimary() {
    // The store and administration share one durable provider quota.
    const result = await getPool().query(`
      insert into public_request_limits(key_hash,action,window_started_at,request_count,expires_at)
      values($1,'commerce.company.provider',to_timestamp(0),1,now()+interval '21 seconds')
      on conflict(key_hash,action,window_started_at) do update set expires_at=excluded.expires_at
      where public_request_limits.expires_at<=now() returning request_count
    `, [createHash("sha256").update("commerce-public-cnpj-ws").digest("hex")]);
    return Boolean(result.rowCount);
  },
});
