import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const context = vm.createContext({});
for (const name of ['formatChartNumber', 'chartDisplayBounds']) {
  const start = source.indexOf(`function ${name}(`);
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
}

test('chart labels remove floating-point noise without changing stored readings or exact spec formatting', () => {
  for (const [value, label] of [[-1.9000000000000004, '-1.9'], [0.1 + 0.2, '0.3'],
    [32.9, '32.9'], [.057, '0.057'], [.00001, '0.00001'], [100555004, '100555004'], [-0, '0']]) {
    assert.equal(context.formatChartNumber(value), label);
  }
  for (const value of [null, undefined, '', NaN, Infinity]) assert.equal(context.formatChartNumber(value), '-');
  assert.ok(Number(context.formatChartNumber(.00000000000003)) > 0);
  assert.match(source, /formatSpecificationNumber\(lowerSpecLimit, plan, "lsl"\)/);
  assert.match(source, /fillText\(formatNumber\(point.value\)/);
});

test('Box, Tote and Serial axes have nonnegative whole-number bounds and ticks', () => {
  for (const [min, max] of [[1, 30], [1, 1], [0, 0], [41, 52], [1000, 1050]]) {
    const { low, high } = context.chartDisplayBounds(min, max, true);
    assert.ok(low >= 0 && low <= min && high >= max && high > low);
    for (let i = 0; i <= 4; i++) assert.ok(Number.isInteger(high - (high - low) * i / 4));
  }
});

test('measurement chart bounds still include negative values and retain small measurement ranges', () => {
  const negative = context.chartDisplayBounds(-.030, .010);
  assert.ok(negative.low < -.030);
  assert.ok(negative.high > .010);
  const small = context.chartDisplayBounds(.057, .067);
  assert.ok(small.low < .057 && small.high > .067 && small.high < .1);
});

test('Trend and report axes, histogram boundaries and computed ranges use chart-only formatting', () => {
  assert.match(source, /fillText\(formatChartNumber\(low\)/);
  assert.match(source, /fillText\(formatChartNumber\(high\)/);
  assert.match(source, /fillText\(formatChartNumber\(value\)/);
  assert.match(source, /formatChartNumber\(bin.low\)/);
  assert.match(source, /fillText\(formatChartNumber\(range\)/);
});

test('report Mean and Std Dev use concise statistics formatting without changing data or exact readings', () => {
  const fields = Object.fromEntries(['reportPartNum','reportJobNum','reportCharacteristicName','reportInspectionPhase'].map(id => [id,{value:''}]));
  const c = vm.createContext({$:id=>fields[id],selectedReportOperation:()=>null,chartTypeLabel:()=> 'Control / Spec Limits',
    requiresFixedFourDecimalDisplay:()=>false,formatNumber:value=>String(value)});
  for (const name of ['formatStatisticNumber','standardDeviation','drawReportHeader']) {
    const start=source.indexOf(`function ${name}(`);
    const next=/\n(?:async )?function /.exec(source.slice(start+1));
    vm.runInContext(source.slice(start,next?start+1+next.index:source.length),c);
  }
  for (const [values,mean,expectedMean] of [
    [[324,354,341,342],341.593023256,'341.59302'],
    [[.177,.186,.184,.185],.18374122807,'0.18374'],
    [[1,1.000001],1.0000005,'1']
  ]) {
    const points=values.map(value=>({value})),data={mean};
    const before=JSON.stringify({points,data});const labels=[];
    c.drawReportHeader({fillText:text=>labels.push(text)},940,points,data,'ControlLimits','Measurement');
    const summary=labels.find(text=>text.startsWith('Count '));
    assert.ok(summary.includes(`Mean ${expectedMean}   Std Dev `));
    assert.ok(summary.endsWith(`Std Dev ${c.formatStatisticNumber(c.standardDeviation(values))}`));
    assert.ok(summary.includes(`Min ${Math.min(...values)}   Max ${Math.max(...values)}`));
    assert.doesNotMatch(summary.slice(summary.indexOf('Mean ')),/\d+\.\d{6,}/);
    assert.equal(JSON.stringify({points,data}),before);
  }
  assert.equal(c.formatStatisticNumber(6.19249598924),'6.1925');
  assert.equal(c.formatStatisticNumber(.002953418),'0.00295');
  assert.equal(c.formatStatisticNumber(.00000003),'<0.00001');
});
