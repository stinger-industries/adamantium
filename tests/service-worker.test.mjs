import test from 'node:test';
import assert from 'node:assert/strict';

test('service worker uses the saved vault index only offline and discards it on authorization failures', async t => {
 const index = '/api/offline-index';
 const doc = {id:1,path:'Note.md',title:'Note',body:'Offline fixture text'};
 const snapshot = () => Response.json({docs:[doc]});
 const entries = new Map();
 const handlers = new Map();
 const cache = {
  match: async key => entries.get(key)?.clone(),
  put: async (key, response) => entries.set(key, response),
  delete: async key => entries.delete(key)
 };
 globalThis.self = {addEventListener: (type, handler) => handlers.set(type, handler)};
 globalThis.caches = {open: async () => cache, match: cache.match};
 t.after(() => {
  delete globalThis.self;
  delete globalThis.caches;
 });
 const network = t.mock.method(globalThis, 'fetch', async () => {
  throw new TypeError('Network unavailable');
 });
 await import('../dist/sw.js');

 function request(route) {
  let result;
  handlers.get('fetch')({
   request: new Request('http://localhost' + route),
   respondWith(response) { result = response; }
  });
  assert.ok(result, 'the service worker handled the request');
  return result;
 }

 const routes = ['/api/doc?id=1', '/api/search?q=fixture', index];
 entries.set(index, snapshot());
 assert.equal((await (await request(routes[0])).json()).body, doc.body);
 assert.equal((await (await request(routes[1])).json())[0].title, doc.title);
 assert.deepEqual(await (await request(index)).json(), {docs:[doc]});

 for (const route of routes) {
  for (const status of [401, 403, 404, 503]) {
   entries.set(index, snapshot());
   const response = Response.json({error:'Server response'}, {status});
   network.mock.mockImplementationOnce(async () => response);
   assert.equal(await request(route), response);
   if (status === 401 || status === 403) {
    assert.equal(entries.has(index), false);
    assert.equal((await request(routes[0])).status, 503);
   } else {
    assert.equal(entries.has(index), true);
   }
  }
 }

 entries.delete(index);
 network.mock.mockImplementationOnce(async () => snapshot());
 assert.equal((await request(index)).status, 200);
 assert.equal((await (await request(routes[0])).json()).body, doc.body);
});
