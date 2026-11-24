import {createServer} from 'node:http';
import {fridgeMiddleware, type FridgeOptions} from './fridge.js';

export function createApiServer(options: FridgeOptions = {}) {
  const inventory = fridgeMiddleware(options);
  const server = createServer((req, res) => {
    const pathname = req.url?.split('?')[0];
    if (req.method === 'GET' && pathname === '/api/health') {
      res.writeHead(200, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
      res.end(JSON.stringify({status: 'ok'}));
      return;
    }
    inventory.handle(req, res, () => {
      res.writeHead(404, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
      res.end(JSON.stringify({error: 'Unknown API endpoint.'}));
    });
  });
  server.once('close', inventory.close);
  return server;
}
