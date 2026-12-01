import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recoverAssetLoad, isAssetLoadError } from '../src/utils/assetRecovery';
test('stale module recovery reloads once, and prevents a reload loop', () => {
 const values=new Map<string,string>(); let reloads=0;
 const env={storage:{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);}},reload:()=>{reloads++;},now:100000};
 const error=new TypeError('Failed to fetch dynamically imported module: /assets/AdminSpace-old.js');
 assert.equal(recoverAssetLoad(error,env),true);
 assert.equal(recoverAssetLoad(error,{...env,now:100001}),false);
 assert.equal(reloads,1);
 assert.equal(recoverAssetLoad(error,{...env,now:160001}),true);
});
test('authentication failures never trigger module recovery', () => {
 assert.equal(isAssetLoadError(new Error('401 AUTH_REQUIRED')),false);
 assert.equal(isAssetLoadError(new Error('403 MFA_REQUIRED')),false);
 assert.equal(recoverAssetLoad(new Error('Failed to fetch dynamically imported module'),{storage:{getItem:()=>{throw Error('disabled');},setItem:()=>{}},reload:()=>assert.fail('must not reload without a loop guard'),now:100000}),false);
});
