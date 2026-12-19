/**
 * 内容寻址存储（CAS）：objects/ab/cd/<sha256>。
 * 写入去重；大文件分块写临时文件再 rename；读取后校验哈希。
 */
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  copyChunked,
  exists,
  hashFile,
  mkdirp,
  readFileBuffer,
  readDirSafe,
  removeFile,
  statSafe,
  tempPathIn,
  writeFileAtomic,
  renameFile,
} from '../platform/file.js';
import { createLogger, silentLogger } from './log.js';
                                                            
                                                                

const HASH_RE = /^[0-9a-f]{64}$/;
/** 超过该阈值走分块写。 */
export const CHUNK_THRESHOLD = 4 * 1024 * 1024;
export const CHUNK_SIZE = 1024 * 1024;

export class ContentStore                {
           rootDir        ;
           objectsDir        ;
           tmpDir        ;
          log        ;

  constructor(rootDir        , options                   = {}) {
    this.rootDir = rootDir;
    this.objectsDir = path.join(rootDir, 'objects');
    this.tmpDir = path.join(rootDir, 'tmp');
    this.log = options.log ?? silentLogger();
    mkdirp(this.objectsDir);
    mkdirp(this.tmpDir);
  }

  path(hash        )         {
    assertHash(hash);
    return path.join(this.objectsDir, hash.slice(0, 2), hash.slice(2, 4), hash);
  }

  has(hash        )          {
    if (!HASH_RE.test(String(hash))) return false;
    const info = statSafe(this.path(hash));
    return info !== null && info.isFile;
  }

  size(hash        )                {
    if (!this.has(hash)) return null;
    return statSafe(this.path(hash))?.size ?? null;
  }

  put(data                 )         {
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    const hash = createHash('sha256').update(buffer).digest('hex');
    if (this.has(hash)) return hash;
    const target = this.path(hash);
    mkdirp(path.dirname(target));
    const tmp = tempPathIn(this.tmpDir, 'put');
    writeFileAtomic(tmp, buffer);
    renameFile(tmp, target);
    this.log.debug('cas put', { hash, size: buffer.length });
    return hash;
  }

  /** 从磁盘文件入库：流式哈希 + 分块拷贝，避免大文件进内存。 */
  putFile(absPath        )                                 {
    const { hash, size } = hashFile(absPath);
    if (this.has(hash)) return { hash, size };
    const target = this.path(hash);
    mkdirp(path.dirname(target));
    const tmp = tempPathIn(this.tmpDir, 'putfile');
    if (size >= CHUNK_THRESHOLD) {
      copyChunked(absPath, tmp, CHUNK_SIZE);
    } else {
      writeFileAtomic(tmp, readFileBuffer(absPath));
    }
    renameFile(tmp, target);
    return { hash, size };
  }

  get(hash        )         {
    if (!this.has(hash)) throw new Error(`CAS 中不存在该内容：${hash}`);
    const buffer = readFileBuffer(this.path(hash));
    const actual = createHash('sha256').update(buffer).digest('hex');
    if (actual !== hash) throw new Error(`CAS 内容校验失败：期望 ${hash} 实际 ${actual}`);
    return buffer;
  }

  /** 按需读取为文本；二进制返回 null，由上层决定展示方式。 */
  getText(hash        )                {
    const buffer = this.get(hash);
    if (buffer.includes(0)) return null;
    return buffer.toString('utf8');
  }

  /** 把内容写回工作区（原子写）。 */
  materialize(hash        , absPath        )       {
    writeFileAtomic(absPath, this.get(hash));
  }

  remove(hash        )       {
    if (!HASH_RE.test(String(hash))) return;
    const target = this.path(hash);
    if (exists(target)) removeFile(target);
  }

  /**
   * 写清单：清单也是内容，和文件块共用同一套对象地址，
   * 这样清单能像普通 blob 一样通过同步通道传给别人（不再单独一个目录）。
   */
  putManifest(manifest          )         {
    return this.put(canonicalManifestJson(manifest));
  }

  getManifest(hash        )                  {
    if (!HASH_RE.test(String(hash))) return null;
    if (!this.has(hash)) return null;
    try {
      return JSON.parse(this.get(hash).toString('utf8'))            ;
    } catch {
      return null;
    }
  }

  /** 粗略统计对象数量与占用，用于容量告警。 */
  stats()                                     {
    let objects = 0;
    let bytes = 0;
    for (const a of readDirSafe(this.objectsDir)) {
      for (const b of readDirSafe(path.join(this.objectsDir, a))) {
        for (const file of readDirSafe(path.join(this.objectsDir, a, b))) {
          const info = statSafe(path.join(this.objectsDir, a, b, file));
          if (info === null) continue;
          objects += 1;
          bytes += info.size;
        }
      }
    }
    return { objects, bytes };
  }
}

export function assertHash(hash        )       {
  if (!HASH_RE.test(String(hash))) throw new Error(`非法内容哈希：${hash}`);
}

/** 稳定序列化：路径排序、字段固定顺序。 */
export function canonicalManifestJson(manifest          )         {
  const paths = Object.keys(manifest.files).sort();
  const files                            = {};
  for (const relPath of paths) {
    const entry = manifest.files[relPath] ;
    files[relPath] = { hash: entry.hash, size: entry.size, mode: entry.mode };
  }
  return JSON.stringify({
    snapshotId: manifest.snapshotId,
    parent: manifest.parent,
    author: manifest.author,
    message: manifest.message,
    createdAt: manifest.createdAt,
    files,
  });
}

export function openCas(rootDir        , log         = createLogger('cas'))               {
  return new ContentStore(rootDir, { log });
}
