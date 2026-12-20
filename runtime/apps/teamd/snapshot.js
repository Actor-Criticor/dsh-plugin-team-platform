/**
 * 主干 → 工作副本落地器。
 *
 * 语义（务必保持）：
 *  - **本地修改永不覆盖**：本地 hash 与基线不同，说明用户改过，保留本地版本，提交时走三方合并/冲突。
 *  - **未修改的旧基线文件更新到最新**：只有本地 hash == 基线 hash 才写入新版本。
 *  - **新文件补到工作副本**：基线没有、主干有、本地没有 → 写出来。
 *  - 本地删除（基线有、主干还有、本地没有）默认保留删除意图；显式「更新仓库」才恢复。
 *  - 主干删除的文件，本地未修改（hash == 基线）时删除；本地改过则保留。
 *
 * @module teamd/snapshot
 */
import path from 'node:path';
import { exists, hashFile, mkdirp, removeFile, writeFileAtomic } from '../../packages/platform/file.js';
import { resolveInside } from '../../packages/platform/path.js';
                                                               
                                                                
                                                                   
                                                                 

                               
                     
                    
                       
                           
              
                            
                         
                                                       
                           
                                
                         
  

/**
 * 把主干最新快照安全地同步到工作副本。
 * @param deps 依赖
 * @returns 写出/更新的文件数（删除不计入）
 */
export function materializeSnapshot(deps                 )         {
  const { store, cas, workspaceDir, projectId, log, base, restoreDeleted } = deps;
  if (projectId === null) return 0;
  const latest = store.latestSnapshot(projectId);
  if (latest === null) return 0;
  const restore = restoreDeleted !== false;
  let written = 0;
  let deleted = 0;
  let touched = false;

  const readBase = (relPath        ) => base?.files[relPath] ?? null;

  for (const relPath of Object.keys(latest.files)) {
    const entry = latest.files[relPath] ;
    let absolute        ;
    try {
      absolute = resolveInside(workspaceDir, relPath);
    } catch (error) {
      log.warn('跳过非法路径', { path: relPath, error: (error         ).message });
      continue;
    }
    const baseEntry = readBase(relPath);
    let localHash                = null;
    if (exists(absolute)) {
      try {
        localHash = hashFile(absolute).hash;
      } catch (error) {
        log.warn('读取本地文件失败，跳过同步', { path: relPath, error: (error         ).message });
        continue;
      }
      if (localHash === entry.hash) continue;
      const unchangedSinceBase = baseEntry !== null && localHash === baseEntry.hash;
      if (!unchangedSinceBase) {
        // 本地改过、或基线里没有的本地新增文件：绝不覆盖
        continue;
      }
    } else if (baseEntry !== null && !restore) {
      // 本地删除（基线有、本地没有）：保留删除意图，等用户显式更新仓库再恢复
      continue;
    }
    try {
      const data = cas.get(entry.hash);
      mkdirp(path.dirname(absolute));
      writeFileAtomic(absolute, data);
      written += 1;
      touched = true;
    } catch (error) {
      log.warn('落地文件失败', { path: relPath, error: (error         ).message });
    }
  }

  // 主干已删除的文件：只有本地内容仍等于基线（未被用户改过）才删除，改过就留给用户处理
  if (base !== undefined && base !== null) {
    for (const relPath of Object.keys(base.files)) {
      if (latest.files[relPath] !== undefined) continue;
      const baseEntry = base.files[relPath] ;
      let absolute        ;
      try {
        absolute = resolveInside(workspaceDir, relPath);
      } catch {
        continue;
      }
      if (!exists(absolute)) continue;
      try {
        if (hashFile(absolute).hash !== baseEntry.hash) continue;
        removeFile(absolute);
        deleted += 1;
        touched = true;
      } catch (error) {
        log.warn('删除旧文件失败', { path: relPath, error: (error         ).message });
      }
    }
  }

  if (touched) deps.onWritten?.();
  if (deleted > 0) log.info('已按主干删除本地未修改的旧文件', { deleted });
  return written;
}
