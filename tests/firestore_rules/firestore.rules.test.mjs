import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  getDocs,
  collection,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES_PATH = path.resolve(__dirname, '../../mobile/firestore.rules');
const PROJECT_ID = 'masar-rules-test';

let testEnv;

function googleCtx(uid, email = `${uid}@example.com`) {
  return testEnv.authenticatedContext(uid, {
    email,
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
  });
}

function passwordCtx(uid, email = `${uid}@example.com`) {
  return testEnv.authenticatedContext(uid, {
    email,
    email_verified: false,
    firebase: { sign_in_provider: 'password' },
  });
}

function anonCtx(uid) {
  return testEnv.authenticatedContext(uid, {
    firebase: { sign_in_provider: 'anonymous' },
  });
}

describe('Masar v43 Firestore Security Rules', () => {
  before(async () => {
    const rules = fs.readFileSync(RULES_PATH, 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules },
    });
  });

  after(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'config', 'admins'), {
        ownerUid: 'owner_uid',
        adminUids: ['admin2_uid'],
        updatedAt: '2027-01-01T00:00:00Z',
      });
      await setDoc(doc(db, 'config', 'claim_policy'), {
        requireClaimCode: false,
        updatedAt: '2027-01-01T00:00:00Z',
      });
      await setDoc(doc(db, 'public', 'catalog'), {
        payloadJson: '{"version":1,"courses":[]}',
        version: 1,
        updatedAt: '2027-01-01T00:00:00Z',
      });
      await setDoc(doc(db, 'public', 'leaderboard'), {
        payloadJson: '{"v":1,"s":{},"c":[],"overall":{}}',
        version: 1,
        updatedAt: '2027-01-01T00:00:00Z',
      });
      await setDoc(doc(db, 'student_grades', '2601001'), {
        universityId: '2601001',
        ownerUid: 'owner_uid',
        claimedUid: '',
        payloadJson: '{"ok":true,"courses":[]}',
        syncedAt: '2027-01-01T00:00:00Z',
      });
      await setDoc(doc(db, 'student_grades', '2601002'), {
        universityId: '2601002',
        ownerUid: 'owner_uid',
        claimedUid: 'student_b',
        payloadJson: '{"ok":true,"courses":[]}',
        syncedAt: '2027-01-01T00:00:00Z',
      });
      await setDoc(doc(db, 'student_grade_links', 'student_b'), {
        uid: 'student_b',
        universityId: '2601002',
        claimedAt: '2027-01-01T00:00:00Z',
      });
    });
  });

  it('denies unauthenticated visitor reading config/admins', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'config', 'admins')));
  });

  it('denies student reading another student grade doc', async () => {
    const db = googleCtx('student_a').firestore();
    await assertFails(getDoc(doc(db, 'student_grades', '2601002')));
  });

  it('denies student listing student_grades or student_grade_links', async () => {
    const db = googleCtx('student_a').firestore();
    await assertFails(getDocs(collection(db, 'student_grades')));
    await assertFails(getDocs(collection(db, 'student_grade_links')));
  });

  it('allows valid atomic claim by verified Google student and denies re-claim', async () => {
    const dbA = googleCtx('student_a').firestore();
    const batch = writeBatch(dbA);
    batch.set(doc(dbA, 'student_grade_links', 'student_a'), {
      uid: 'student_a',
      universityId: '2601001',
      claimedAt: serverTimestamp(),
    });
    batch.update(doc(dbA, 'student_grades', '2601001'), {
      claimedUid: 'student_a',
      claimedAt: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(dbA, 'student_grades', '2601001')));

    // Student C trying to claim already-claimed 2601001 -> DENIED
    const dbC = googleCtx('student_c').firestore();
    const badBatch = writeBatch(dbC);
    badBatch.set(doc(dbC, 'student_grade_links', 'student_c'), {
      uid: 'student_c',
      universityId: '2601001',
      claimedAt: serverTimestamp(),
    });
    badBatch.update(doc(dbC, 'student_grades', '2601001'), {
      claimedUid: 'student_c',
      claimedAt: serverTimestamp(),
    });
    await assertFails(badBatch.commit());
  });

  it('denies non-atomic claim or modifying grade payload during claim', async () => {
    const db = googleCtx('student_a').firestore();
    // Creating link alone without updating student_grades
    await assertFails(
      setDoc(doc(db, 'student_grade_links', 'student_a'), {
        uid: 'student_a',
        universityId: '2601001',
        claimedAt: serverTimestamp(),
      }),
    );
    // Modifying payloadJson during claim batch
    const badBatch = writeBatch(db);
    badBatch.set(doc(db, 'student_grade_links', 'student_a'), {
      uid: 'student_a',
      universityId: '2601001',
      claimedAt: serverTimestamp(),
    });
    badBatch.update(doc(db, 'student_grades', '2601001'), {
      claimedUid: 'student_a',
      claimedAt: serverTimestamp(),
      payloadJson: '{"hacked":true}',
    });
    await assertFails(badBatch.commit());
  });

  it('denies student update/delete on student_grade_links or creating link for wrong uid', async () => {
    const dbB = googleCtx('student_b').firestore();
    await assertFails(updateDoc(doc(dbB, 'student_grade_links', 'student_b'), { universityId: '2601001' }));
    await assertFails(deleteDoc(doc(dbB, 'student_grade_links', 'student_b')));

    const dbA = googleCtx('student_a').firestore();
    const badBatch = writeBatch(dbA);
    badBatch.set(doc(dbA, 'student_grade_links', 'student_x'), {
      uid: 'student_x',
      universityId: '2601001',
      claimedAt: serverTimestamp(),
    });
    badBatch.update(doc(dbA, 'student_grades', '2601001'), {
      claimedUid: 'student_a',
      claimedAt: serverTimestamp(),
    });
    await assertFails(badBatch.commit());
  });

  it('denies anonymous and email/password users from claiming a student ID', async () => {
    for (const [uid, ctx] of [['anon_u', anonCtx('anon_u')], ['pwd_u', passwordCtx('pwd_u')]]) {
      const db = ctx.firestore();
      const batch = writeBatch(db);
      batch.set(doc(db, 'student_grade_links', uid), {
        uid,
        universityId: '2601001',
        claimedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'student_grades', '2601001'), {
        claimedUid: uid,
        claimedAt: serverTimestamp(),
      });
      await assertFails(batch.commit());
    }
  });

  it('denies secondary admin modifying ownerUid or adding admins in config/admins', async () => {
    const dbAdm2 = googleCtx('admin2_uid').firestore();
    await assertSucceeds(getDoc(doc(dbAdm2, 'config', 'admins')));
    await assertFails(
      updateDoc(doc(dbAdm2, 'config', 'admins'), {
        ownerUid: 'admin2_uid',
        adminUids: ['admin2_uid'],
        updatedAt: '2027-01-01T01:00:00Z',
      }),
    );
    await assertFails(
      updateDoc(doc(dbAdm2, 'config', 'admins'), {
        ownerUid: 'owner_uid',
        adminUids: ['admin2_uid', 'attacker_uid'],
        updatedAt: '2027-01-01T01:00:00Z',
      }),
    );
  });

  it('allows owner/admin to read any student grade and delete stale link', async () => {
    const dbOwner = googleCtx('owner_uid').firestore();
    await assertSucceeds(getDoc(doc(dbOwner, 'student_grades', '2601002')));
    await assertSucceeds(deleteDoc(doc(dbOwner, 'student_grade_links', 'student_b')));
    const dbAdm2 = googleCtx('admin2_uid').firestore();
    await assertSucceeds(getDoc(doc(dbAdm2, 'student_grades', '2601001')));
  });

  it('enforces claim code atomically when requireClaimCode is true', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'config', 'claim_policy'), {
        requireClaimCode: true,
        updatedAt: '2027-01-01T00:00:00Z',
      });
      await setDoc(doc(db, 'student_claim_secrets', '2601001'), {
        universityId: '2601001',
        claimCode: 'AB12CD34',
        updatedAt: '2027-01-01T00:00:00Z',
      });
    });

    const dbA = googleCtx('student_a').firestore();
    // Reading claim secret directly -> DENIED
    await assertFails(getDoc(doc(dbA, 'student_claim_secrets', '2601001')));

    // Wrong code -> DENIED
    const wrongBatch = writeBatch(dbA);
    wrongBatch.set(doc(dbA, 'student_grade_links', 'student_a'), {
      uid: 'student_a',
      universityId: '2601001',
      claimedAt: serverTimestamp(),
    });
    wrongBatch.update(doc(dbA, 'student_grades', '2601001'), {
      claimedUid: 'student_a',
      claimedAt: serverTimestamp(),
    });
    wrongBatch.update(doc(dbA, 'student_claim_secrets', '2601001'), {
      verifiedCode: 'WRONG999',
      claimedByUid: 'student_a',
      claimedAt: serverTimestamp(),
    });
    await assertFails(wrongBatch.commit());

    // Correct code -> ALLOWED
    const okBatch = writeBatch(dbA);
    okBatch.set(doc(dbA, 'student_grade_links', 'student_a'), {
      uid: 'student_a',
      universityId: '2601001',
      claimedAt: serverTimestamp(),
    });
    okBatch.update(doc(dbA, 'student_grades', '2601001'), {
      claimedUid: 'student_a',
      claimedAt: serverTimestamp(),
    });
    okBatch.update(doc(dbA, 'student_claim_secrets', '2601001'), {
      verifiedCode: 'AB12CD34',
      claimedByUid: 'student_a',
      claimedAt: serverTimestamp(),
    });
    await assertSucceeds(okBatch.commit());
  });

  it('allows signed-in get on public/leaderboard, denies unauth/list/student writes, allows admin write', async () => {
    const dbUnauth = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(dbUnauth, 'public', 'leaderboard')));

    const dbStudent = googleCtx('student_a').firestore();
    await assertSucceeds(getDoc(doc(dbStudent, 'public', 'leaderboard')));
    await assertFails(getDocs(collection(dbStudent, 'public')));
    await assertFails(setDoc(doc(dbStudent, 'public', 'leaderboard'), {
      payloadJson: '{}',
      version: 2,
      updatedAt: '2027-01-01T00:00:00Z',
    }));

    const dbAdmin = googleCtx('owner_uid').firestore();
    await assertSucceeds(setDoc(doc(dbAdmin, 'public', 'leaderboard'), {
      payloadJson: '{"v":1,"s":{},"c":[],"overall":{}}',
      version: 2,
      updatedAt: '2027-01-01T01:00:00Z',
    }));
  });
});
