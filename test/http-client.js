import { createServer } from 'node:http';
import { Duplex } from 'node:stream';
export function makeClient(app) {
  const server = createServer(app);

  return (method, path, { body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const chunks = [];
    class TestSocket extends Duplex {
      remoteAddress = '127.0.0.1';
      _read() {}
      _write(chunk, encoding, callback) {
        chunks.push(chunk);
        callback();
      }
      setTimeout() { return this; }
      setNoDelay() { return this; }
      setKeepAlive() { return this; }
    }

    const socket = new TestSocket();
    socket.once('error', reject);
    socket.once('finish', () => {
      const response = Buffer.concat(chunks);
      const end = response.indexOf('\r\n\r\n');
      const [statusLine, ...headerLines] = response.toString('utf8', 0, end).split('\r\n');
      const body = response.subarray(end + 4);
      socket.destroy();
      resolve({
        status: Number(statusLine.split(' ')[1]),
        headers: new Headers(headerLines.map((line) => {
          const colon = line.indexOf(':');
          return [line.slice(0, colon), line.slice(colon + 1).trim()];
        })),
        body,
        json: () => JSON.parse(body.toString()),
      });
    });

    const payload = body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const requestHeaders = {
      Host: 'localhost',
      Connection: 'close',
      ...(body === undefined ? {} : {
        'Content-Type': 'application/json',
        'Content-Length': payload.length,
      }),
      ...headers,
    };
    const head = [
      `${method} ${path} HTTP/1.1`,
      ...Object.entries(requestHeaders).map(([name, value]) => `${name}: ${value}`),
      '', '',
    ].join('\r\n');
    server.emit('connection', socket);
    socket.push(Buffer.concat([Buffer.from(head), payload]));
  });
}
