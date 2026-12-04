import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/styles.css', import.meta.url), 'utf8');
function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  return source.slice(start, source.indexOf('\nfunction ', start + 1));
}

test('history event descriptions span the full row below top-aligned metadata', () => {
  const selector = '.review-measurement-table .review-history-event-row > span:nth-child(5)';
  const block = css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));
  assert.match(block, /grid-column:\s*1\s*\/\s*-1/);
  assert.match(block, /grid-row:\s*2/);
  assert.match(block, /line-height:\s*1\.5/);
  assert.match(block, /white-space:\s*pre-wrap/);
  assert.match(css, /\.review-history-event-row > span\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere/s);
});

test('history events show their phase and operation rather than placeholder dashes', () => {
  const rows = [];
  const context = vm.createContext({
    document: {createElement:()=>({querySelector:()=>null})},
    inspectionCompletionMeasurements:()=>[],inspectionCompletionJobData:()=>[],
    inspectionCompletionMaterials:()=>[],inspectionCompletionMetadata:()=>[],
    failedInspectionHistoryText:()=> 'Operator ended the inspection. Reason: Check fixture.',
    historyEntryTitle:()=> 'Setup inspection 3 ended by operator',historyEntryUser:()=> 'QA',
    formatDateTime:String,escapeHtml:String
  });
  vm.runInContext(extract('operationDisplayForLedgerItem'),context);
  vm.runInContext(extract('renderReviewHistoryEvent'),context);
  context.renderReviewHistoryEvent({appendChild:row=>rows.push(row)}, {
    id:'test',entryType:'InspectionFailed',inspectionPhase:'Setup',processCode:'Needlemaking',operationSeq:10,resourceId:'ETH-1'
  });
  assert.match(rows[0].innerHTML, /<span>Setup<\/span>/);
  assert.match(rows[0].innerHTML, /<span>Needlemaking 10<\/span>/);
  assert.match(rows[0].innerHTML, /<span>Needlemaking 10<\/span>\s*<span>Setup<\/span>/);
  assert.match(rows[0].className, /measurement-out-spec/);
});

test('ledger headers put Operation immediately before Phase', () => {
  assert.match(extract('renderReviewMeasurements'), /<span>Latest<\/span><span>Operation<\/span><span>Phase<\/span><span>Inspection Item<\/span>/);
});

test('ledger rows reserve the same action width and gutter regardless of content or status', () => {
  const selector = '.review-measurement-table .data-row {';
  const start = css.indexOf(selector);
  const grid = css.slice(start, css.indexOf('}', start));
  assert.match(grid, /grid-template-columns:[^;]*88px;/);
  assert.doesNotMatch(grid, /\bauto\b/);
  assert.equal((grid.match(/minmax\(0,/g) || []).length, 7);
  const spacing = [...css.matchAll(/\.review-measurement-table \.data-row \{([^}]+)\}/g)]
    .map(match => match[1]).find(block => block.includes('padding-left:'));
  assert.ok(spacing);
  assert.match(spacing, /padding-left:\s*8px/);
  assert.match(spacing, /padding-right:\s*8px/);
  assert.match(spacing, /border-left:\s*4px solid transparent/);
  const rowStyles = css.slice(start, css.indexOf('.status-text.warn', start));
  assert.doesNotMatch(rowStyles, /padding-left:\s*(?:6|14)px/);
});

test('measurement groups, readings and linked details use the same operation/phase column order', () => {
  const rows = [];
  const c = vm.createContext({
    document:{createElement:()=>({dataset:{},querySelector:()=>({addEventListener(){}})})},
    formatDateTime:String,escapeHtml:String,historyEntryUser:()=> 'QA',
    canEditInspectionHistory:()=>false,reviewMeasurementValueControl:()=> '.0306',
    isMaterialLotJobDataField:()=>false
  });
  for(const name of ['operationDisplayForLedgerItem','renderReviewMeasurementGroup','renderReviewMeasurementDetail',
    'renderReviewCompletionMetadataDetail','renderReviewCompletionMaterialDetail','renderReviewJobDataDetail']) vm.runInContext(extract(name),c);
  const container={appendChild:row=>rows.push(row)};
  const reading={timestamp:'date',processCode:'Needlemaking',operationSeq:10,inspectionPhase:'Setup',
    resourceId:'ETH-1',characteristicName:'Raw *',operatorUserId:'QA'};
  c.renderReviewMeasurementGroup(container,{latest:reading,items:[],summary:'Summary'});
  c.renderReviewMeasurementDetail(container,'group',reading);
  c.renderReviewCompletionMetadataDetail(container,'group',{label:'Machine Counter',value:100000},reading);
  c.renderReviewCompletionMaterialDetail(container,'group',{materialName:'Raw Wire'},reading);
  c.renderReviewJobDataDetail(container,'group',{tagName:'Spool #',tagValue:'TEST'},reading);
  assert.equal(rows.length,5);
  for(const row of rows)assert.match(row.innerHTML,/<span>Needlemaking 10<\/span>\s*<span>\s*Setup\s*<\/span>/);
});
