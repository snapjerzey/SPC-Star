import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
const start=source.indexOf('async function saveInspectionSetup(');
const save=source.slice(start,source.indexOf('\nfunction ',start+1));

for(const rejected of [false,true]) test(`configuration save uses one batch and ${rejected?'retains edits on rejection':'refreshes after success'}`,async()=>{
  const phases=['Setup','Startup','In Process'].map(inspectionPhase=>({inspectionPhase,isRequired:true,sampleSize:3}));
  const original={characteristicName:'Dimension',phaseSettings:phases};
  const button={textContent:'Save',disabled:false};
  const form={querySelector:()=>button,inert:false};
  const message={textContent:'',className:''};
  const base={partNum:'A',processCode:'Shared',operationSeq:10};
  const state={loadedSetupDraft:{base,variables:[original],plans:[],jobDataFields:[],materialFields:[]},editingSetup:{processCode:'Shared',operationSeq:10}};
  const requests=[];
  let refreshed=false;
  const c=vm.createContext({state,INSPECTION_PHASES:['Setup','Startup','In Process'],$:id=>id==='inspectionSetupForm'?form:message,
    setupVariableRows:()=>[{...original,usl:'.31'}],setupJobDataFieldRows:()=>[],setupMaterialRows:()=>[],
    validateVariablePhases:()=>'',inspectionSetupBaseRequest:()=>base,newRequestId:()=> 'id',
    setupVariableHasEdits:()=>true,setupVariableEditFields:()=>({characteristicName:'Dimension',usl:'.31'}),
    api:async(url,options)=>{requests.push({url,body:JSON.parse(options.body)});if(rejected)throw Error('Rejected test batch');},
    loadSnapshot:async()=>{refreshed=true;},setupInspectionSets:()=>[],readableError:e=>e.message});
  vm.runInContext(save,c);
  await c.saveInspectionSetup({preventDefault(){}});
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,'/setup/part-inspection');
  assert.equal(requests[0].body.inspections.length,3);
  assert.equal(requests[0].body.partNum,'A');
  assert(requests[0].body.inspections.every(row=>row.partNum==='A'));
  assert.equal(refreshed,!rejected);
  assert.equal(state.setupSaving,false);assert.equal(button.disabled,false);assert.equal(form.inert,false);
  assert.match(message.textContent,rejected?/Rejected test batch/:/Changes saved for A/);
});
