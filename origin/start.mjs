
import { fileURLToPath } from 'node:url';
import { createFolioServer, listenLocal } from './http.mjs';

const useBuild = process.argv.includes('--dist');
const argument = process.argv.find((item) => item.startsWith('--port='));
const port = argument ? Number(argument.slice('--port='.length)) : 4317;
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new RangeError('端口需要在 0 到 65535 之间');
}

const folioServer = await createFolioServer(useBuild ? {
  siteRoot: fileURLToPath(new URL('../dist/site/', import.meta.url)),
  dataRoot: fileURLToPath(new URL('../dist/data/', import.meta.url)),
} : undefined);
const rootAddress = await listenLocal(folioServer, port);
console.log('RangeFolio ' + rootAddress);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    folioServer.close(() => process.exit(0));
    folioServer.closeAllConnections();
  });
}
