import test from "node:test";
import assert from "node:assert/strict";
import {catalog, catalogPrice, planLabel, pricingCurrencies} from "../lib/catalog";
test("Starter catalog preserves legacy Plus and all five fixed currency prices",()=>{
  assert.equal(planLabel("workspace:starter"),"Starter (workspace)");
  assert.equal(planLabel("account:lite"),"Starter (account)");
  assert.equal(planLabel("account:starter"),"Plus (account)");
  assert.equal(catalog.find(p=>p.key==='workspace:starter')?.credits,15);
  assert.equal(catalog.find(p=>p.key==='workspace:starter')?.daily,0);
  const monthly={INR:299,USD:3.49,GBP:2.49,AUD:4.99,CAD:4.99};
  for(const c of pricingCurrencies){
    assert.equal(catalogPrice('workspace:starter','monthly',c),monthly[c]);
    assert.equal(catalogPrice('account:lite','yearly',c),monthly[c]*10);
    assert.equal(catalogPrice('workspace:free','monthly',c),0);
  }
  assert.equal(catalogPrice('account:starter','monthly','INR'),799);
  assert.equal(catalogPrice('workspace:enterprise','monthly','USD'),null);
});
