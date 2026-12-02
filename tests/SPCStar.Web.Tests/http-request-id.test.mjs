import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const start = source.indexOf('function newRequestId(');
const helper = source.slice(start, source.indexOf('\nfunction ', start + 1));
for (const mode of ['secure', 'http', 'legacy']) {
  test(`request IDs remain valid UUIDs in ${mode} browser contexts`, () => {
    const crypto = mode === 'secure' ? {randomUUID:()=> '00000000-0000-4000-8000-000000000001'} :
      mode === 'http' ? {getRandomValues:array=>webcrypto.getRandomValues(array)} : undefined;
    const context = vm.createContext({window:{crypto}});
    vm.runInContext(helper, context);
    for(let index=0;index<20;index++) assert.match(context.newRequestId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });
}
test('setup save and note replies do not require secure-context-only randomUUID', () => {
  assert.doesNotMatch(source, /state\.setupChangeGroup = crypto\.randomUUID\(/);
  assert.doesNotMatch(source, /form\.dataset\.requestId = crypto\.randomUUID\(/);
  assert.ok(source.indexOf('const changeGroup = newRequestId();') < source.indexOf('state.setupSaving = true;'));
});

test('note response posts successfully without crypto.randomUUID on HTTP', async () => {
  const replyStart=source.indexOf('async function saveAdminNoteReply(');
  const reply=source.slice(replyStart,source.indexOf('\nasync function ',replyStart+1));
  const input={value:'Checked the machine.'};
  const message={};
  const button={};
  const replies={outerHTML:''};
  const form={dataset:{noteId:'test-note'},isConnected:true,
    querySelector:selector=>selector==='textarea'?input:selector==='.message'?message:button,
    closest:()=>({querySelector:()=>replies})};
  const requests=[];
  const context=vm.createContext({window:{crypto:{getRandomValues:array=>webcrypto.getRandomValues(array)}},
    canViewAdminNotes:()=>true,renderNoteReplies:()=>'<div>Saved reply</div>',readableError:e=>e.message,
    api:async(url,options)=>{requests.push({url,body:JSON.parse(options.body)});return {replies:[]};}});
  vm.runInContext(helper+'\n'+reply,context);
  await context.saveAdminNoteReply({target:{closest:()=>form},preventDefault(){}});
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,'/admin/job-notes/test-note/replies');
  assert.equal(requests[0].body.replyText,'Checked the machine.');
  assert.match(requests[0].body.clientRequestId,/^[0-9a-f-]{36}$/i);
  assert.equal(message.textContent,'Response saved.');
  assert.equal(input.value,'');
  assert.equal(button.disabled,false);
});
