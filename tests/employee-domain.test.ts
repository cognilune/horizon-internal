import test from 'node:test';import assert from 'node:assert/strict';import {staffEmail,signSession,authorizeSession} from '../lib/session';import {normalizeOtpEmail} from '../lib/internal-otp';
test('employee domain is necessary in addition to approved administrator access',async()=>{
 for(const email of ['a@occaza.com','A@COGNILUNE.COM'])assert.equal(staffEmail(email),true);
 for(const email of ['a@gmail.com','a@occaza.com.evil.test','a@sub.occaza.com','a@b@occaza.com']){assert.equal(staffEmail(email),false);assert.equal(normalizeOtpEmail(email),null);}
 const session={userId:'fixture',email:'a@occaza.com',name:'Fixture',role:'admin',issuedAt:100,expiresAt:200},secret='fixture-signing-secret-'.repeat(3),token=signSession(session,secret);
 await assert.rejects(async()=>signSession({...session,email:'a@gmail.com'},secret),/Employee/);
 assert.equal(await authorizeSession(token,secret,async()=>({...session,email:'a@gmail.com',status:'active'}),150),null);
});
