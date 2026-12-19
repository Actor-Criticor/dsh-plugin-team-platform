/**
 * 编码归一：NFC、UTF-8、行尾识别、稳定 JSON。
 * 换行只识别不转换——文件一律按二进制存取。
 */
import { createHash } from 'node:crypto';

export function toNFC(input        )         {
  return String(input).normalize('NFC');
}

export function toNFD(input        )         {
  return String(input).normalize('NFD');
}

export function utf8(input        )         {
  return Buffer.from(String(input), 'utf8');
}

export function fromUtf8(buffer                     )         {
  return Buffer.from(buffer).toString('utf8');
}

export function isBinary(buffer        )          {
  const limit = Math.min(buffer.length, 8000);
  for (let i = 0; i < limit; i += 1) {
    if (buffer[i] === 0) return true;
  }
  return false;
}

                                                       

export function detectEol(text        )          {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const lf = (text.match(/(?<!\r)\n/g) ?? []).length;
  if (crlf === 0 && lf === 0) return 'none';
  if (crlf > 0 && lf > 0) return 'mixed';
  return crlf > 0 ? 'crlf' : 'lf';
}

/** 按行切分并保留行尾，供行级合并使用（不改变原文）。 */
export function splitLinesKeepEol(text        )           {
  const lines = String(text).match(/[^\n]*\n|[^\n]+$/g);
  return lines ?? [];
}

/** 行内容（去掉行尾），用于比较。 */
export function lineBody(line        )         {
  return line.replace(/\n$/, '').replace(/\r$/, '');
}

export function sha256Hex(input                 )         {
  return createHash('sha256').update(input).digest('hex');
}

/** 键排序的稳定 JSON，用于哈希与事件指纹。 */
export function canonicalJson(value         )         {
  return JSON.stringify(sortValue(value));
}

function sortValue(value     )      {
  if (Array.isArray(value)) return value.map((item) => sortValue(item));
  if (value === null || typeof value !== 'object') return value;
  const out                          = {};
  for (const key of Object.keys(value).sort()) out[key] = sortValue(value[key]);
  return out;
}

/** 截断并按字符边界补省略号（用于展示层）。 */
export function clip(text        , max        )         {
  const value = String(text ?? '');
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 1))}…`;
}
