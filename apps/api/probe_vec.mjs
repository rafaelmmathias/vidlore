import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';

const db = new Database(':memory:');
sqliteVec.load(db);

db.exec(`
  CREATE VIRTUAL TABLE chunk_vec USING vec0(
    chunk_id INTEGER PRIMARY KEY,
    embedding FLOAT[3]
  );
`);

const buf = Buffer.from(new Float32Array([1.0, 2.0, 3.0]).buffer);

const insertVec = db.prepare('INSERT INTO chunk_vec (chunk_id, embedding) VALUES (?, ?)');

// Test 1: plain number
try {
  insertVec.run(1, buf);
  console.log('Test 1 (number 1): OK');
} catch (e) { console.log('Test 1 FAILED:', e.message); }

// Test 2: Number(bigint)
try {
  insertVec.run(Number(2n), buf);
  console.log('Test 2 (Number(2n)): OK');
} catch (e) { console.log('Test 2 FAILED:', e.message); }

// Test 3: bigint direct
try {
  insertVec.run(3n, buf);
  console.log('Test 3 (3n bigint): OK');
} catch (e) { console.log('Test 3 FAILED:', e.message); }

// Test 4: 0
try {
  insertVec.run(0, buf);
  console.log('Test 4 (0): OK');
} catch (e) { console.log('Test 4 FAILED:', e.message); }

// Test 5: float
try {
  insertVec.run(5.5, buf);
  console.log('Test 5 (5.5): OK');
} catch (e) { console.log('Test 5 FAILED:', e.message); }

// Test 6: undefined (this might be our problem!)
try {
  insertVec.run(undefined, buf);
  console.log('Test 6 (undefined): OK');
} catch (e) { console.log('Test 6 FAILED:', e.message); }

// Test 7: NaN
try {
  insertVec.run(NaN, buf);
  console.log('Test 7 (NaN): OK');
} catch (e) { console.log('Test 7 FAILED:', e.message); }

db.close();
