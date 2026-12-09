import { createHash, randomUUID } from 'crypto';
import { createWriteStream } from 'fs';
import { unlink } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import type { IncomingMessage } from 'http';

const MAXIMO = 5 * 1024 * 1024 + 1;
const uploads = new WeakMap<IncomingMessage, Set<Readable>>();
function registrar(req: IncomingMessage, stream: Readable): () => void {
  let fluxos = uploads.get(req);
  if (!fluxos) {
    fluxos = new Set();
    uploads.set(req, fluxos);
    const ativos = fluxos;
    req.once('aborted', () => {
      for (const fluxo of ativos) fluxo.destroy(new Error('Upload cancelado'));
    });
  }
  fluxos.add(stream);
  return () => fluxos.delete(stream);
}
export const uploadStorage = {
  _handleFile(
    req: IncomingMessage,
    file: { stream: Readable; path?: string },
    cb: (
      erro: Error | null,
      resultado?: { path: string; hash: string },
    ) => void,
  ) {
    const path = join(tmpdir(), `praxis-contab-${randomUUID()}`);
    file.path = path;
    const remover = registrar(req, file.stream);
    const hash = createHash('sha256');
    let guardados = 0;
    const limitar = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        const parte = chunk.subarray(0, Math.max(0, MAXIMO - guardados));
        guardados += parte.length;
        callback(null, parte);
      },
    });
    void pipeline(
      file.stream,
      limitar,
      createWriteStream(path, { flags: 'wx', mode: 0o600 }),
    )
      .then(() => cb(null, { path, hash: hash.digest('hex') }))
      .catch(async (erro: Error) => {
        await unlink(path).catch(() => undefined);
        cb(erro);
      })
      .finally(remover);
  },
  _removeFile(
    _req: unknown,
    file: { path: string },
    cb: (erro: Error | null) => void,
  ) {
    void unlink(file.path).then(
      () => cb(null),
      (erro: NodeJS.ErrnoException) => cb(erro.code === 'ENOENT' ? null : erro),
    );
  },
};
