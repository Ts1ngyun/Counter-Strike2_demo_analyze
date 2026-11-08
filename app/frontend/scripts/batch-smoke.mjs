import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
// Exercise queue orchestration without a DOM; React hook state is held across renders.
let source = fs.readFileSync(new URL('../src/app/BatchImport.tsx', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '');
source = source.replace('export default function BatchImport', 'function BatchImport');
const js = ts.transpileModule(source, {compilerOptions:{jsx:ts.JsxEmit.React, target:ts.ScriptTarget.ES2022}}).outputText;
const hooks = []; let cursor = 0; const cleanups=[]; let initial=true;
const useState = initialValue => { const index=cursor++; if (!(index in hooks)) hooks[index]=initialValue; return [hooks[index], value => {hooks[index]=typeof value==='function' ? value(hooks[index]) : value;}]; };
const useRef = value => {const index=cursor++; if (!(index in hooks)) hooks[index]={current:value}; return hooks[index];};
const useEffect = effect => {if(initial) cleanups.push(effect());};
const React = {createElement(type, props, ...children) {return {type, props:{...props, children}};}};
const requests=[];
const uploadDemo = (file, config, progress, options) => new Promise((resolve,reject) => {
  requests.push({file,config,progress,options,resolve,reject});
  options.signal.addEventListener('abort', () => reject(Error('aborted')), {once:true});
});
const useI18n = () => ({lang: 'zh', t: key => key, setLang: () => {}});
const Batch = new Function('React','useState','useRef','useEffect','uploadDemo','Icon','Badge','useI18n', js+'; return BatchImport;')(React,useState,useRef,useEffect,uploadDemo,()=>{},()=>{},useI18n);
const config={modules:['basic_stats'],parameters:{basic_stats:{threshold:5}},players:[]};
const created=[]; const props={config,jobs:[],onConfig(){},onCreated:id=>created.push(id),onCancelJob(){},onRetryJob(){}};
function render() {cursor=0;const tree=Batch(props);initial=false;return tree;}
function nodes(tree, predicate) {if(!tree || typeof tree!=='object')return [];if(Array.isArray(tree))return tree.flatMap(item=>nodes(item,predicate));return [...(predicate(tree)?[tree]:[]),...nodes(tree.props?.children,predicate)];}
function add(files) {const input=nodes(render(), n=>n.type==='input' && n.props.type==='file')[0];input.props.onChange({target:{files,value:'x'}});}
const flush=async()=>{for(let i=0;i<5;i++)await Promise.resolve();};
add([new File(['a'],'a.dem'),new File(['b'],'b.dem'),new File(['x'],'ignore.txt')]);
assert.equal(requests.length,1,'Uploads are sequential');
assert.equal(requests[0].file.name,'a.dem');
config.parameters.basic_stats.threshold=99;
requests[0].reject(Error('first failed')); await flush();
assert.equal(requests.length,2,'A failure must not stop the next file');
assert.equal(requests[1].config.parameters.basic_stats.threshold,5,'Configuration remains snapshotted');
requests[1].resolve({id:'second'}); await flush(); assert.deepEqual(created,['second']);
let tree=render();assert.equal(nodes(tree,n=>n.props?.className==='batch-warning').some(n=>JSON.stringify(n).includes('first failed')),true);
let retry=nodes(tree,n=>n.type==='button' && n.props.children.includes('重试'))[0];retry.props.onClick();
assert.equal(requests.length,3);assert.equal(requests[2].file.name,'a.dem');
let cancel=nodes(render(),n=>n.type==='button' && n.props.children.includes('取消'))[0];cancel.props.onClick();await flush();assert.equal(requests[2].options.signal.aborted,true);
add([new File(['c'],'c.dem')]);assert.equal(requests.length,4,'Input remains usable after cancellation');
cleanups.forEach(cleanup=>cleanup?.());assert.equal(requests[3].options.signal.aborted,true,'Unmount aborts active transport');await flush();
console.log('Batch queue checks passed: sequential, invalid-file skip, failure isolation, config snapshot, retry, cancel, reuse input, unmount cleanup.');
