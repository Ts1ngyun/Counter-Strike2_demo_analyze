import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source = fs.readFileSync(new URL('../src/app/api.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.ES2022, target:ts.ScriptTarget.ES2022}}).outputText;
const {uploadDemo, ApiError} = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
const requests = [];
class XHR {
  upload = {}; status = 0; responseText = '';
  constructor() { requests.push(this); }
  open(method, url) { this.method = method; this.url = url; }
  send(form) { this.form = form; }
  abort() { this.onabort?.(); this.onloadend?.(); }
  finish(status, body) { this.status=status; this.responseText=typeof body==='string' ? body : JSON.stringify(body); this.onload?.(); this.onloadend?.(); }
}
globalThis.XMLHttpRequest = XHR;
const file = new File(['demo'], 'match.dem');
const config = {modules:['basic_stats'], parameters:{}, players:[]};
let progress = [];
const success = uploadDemo(file, config, p => progress.push(p), {duplicatePolicy:'reanalyze'});
let request = requests.at(-1);
assert.equal(request.method, 'POST'); assert.equal(request.url, '/api/upload');
assert.equal(request.form.get('duplicate_policy'), 'reanalyze');
assert.deepEqual(JSON.parse(request.form.get('config')), config);
request.upload.onprogress({lengthComputable:true, loaded:2, total:4});
request.finish(200, {id:'job-1', reused_job:true});
assert.equal((await success).id, 'job-1'); assert.deepEqual(progress, [.5, 1]);
const failure = uploadDemo(file, config, () => {});
request = requests.at(-1); request.finish(422, {detail:'bad demo'});
await assert.rejects(failure, error => error instanceof ApiError && error.message === 'bad demo');
const abort = new AbortController();
const cancelled = uploadDemo(file, config, () => {}, {signal:abort.signal});
abort.abort(); await assert.rejects(cancelled, /上传已取消/);
const alreadyAborted = new AbortController(); alreadyAborted.abort();
await assert.rejects(uploadDemo(file, config, () => {}, {signal:alreadyAborted.signal}), /上传已取消/);
const afterFailure = uploadDemo(file, config, () => {});
requests.at(-1).finish(200, {id:'job-2'});
assert.equal((await afterFailure).id, 'job-2');
console.log('Upload smoke checks passed: form/config/policy, progress, success, failure, abort, next upload.');
