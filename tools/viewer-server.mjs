// Serve the Pages asset layout below a project prefix for local capture and QA.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';

const prefix = '/city-of-towers/';
const types = {html:'text/html', js:'text/javascript', css:'text/css', svg:'image/svg+xml', json:'application/json', jpg:'image/jpeg', webm:'video/webm'};
export async function serveViewer(root = new URL('../', import.meta.url)) {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    const asset = path.slice(prefix.length) || 'index.html';
    try {
      if (!path.startsWith(prefix) || !/^(index\.html$|LICENSE$|LICENSE-PLOTS$|NOTICE$|(src|thumbs|vendor|plots|shots)\/)/.test(asset)) throw Error();
      const bytes = await readFile(new URL(asset, root));
      res.writeHead(200, { 'Content-Type': types[asset.split('.').pop()] || 'text/plain' }).end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {server,url:'http://127.0.0.1:' + server.address().port + prefix};
}
