/**
 * 进程管理：启动、进程树终止、挂起（仅 macOS）。
 * Windows 无 SIGSTOP，挂起必须抛明确错误，由上层退化为 checkpoint 重跑。
 */
import { spawn, spawnSync,                   } from 'node:child_process';

export class PlatformError extends Error {
           code        ;

  constructor(code        , message        ) {
    super(message);
    this.name = 'PlatformError';
    this.code = code;
  }
}

                         
                  
                  
               
                               
                                     
                                     
  

                             
              
                      
                                                                
                       
  

export function isWindows()          {
  return process.platform === 'win32';
}

export function isMacos()          {
  return process.platform === 'darwin';
}

export function spawnProcess(spec           )                {
  const args = spec.args ?? [];
  const child = spawn(spec.command, args, {
    cwd: spec.cwd,
    env: { ...process.env, ...(spec.env ?? {}) },
    windowsHide: true,
    // POSIX 上单独进程组，方便整组终止
    detached: !isWindows(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  if (spec.onStdout) child.stdout?.on('data', (chunk        ) => spec.onStdout (chunk));
  if (spec.onStderr) child.stderr?.on('data', (chunk        ) => spec.onStderr (chunk));

  const done = new Promise                                                ((resolve) => {
    child.on('close', (code, signal) => resolve({ code, signal }));
    child.on('error', () => resolve({ code: null, signal: null }));
  });

  const pid = child.pid ?? -1;
  return {
    pid,
    child,
    done,
    killTree: () => killTree(pid),
  };
}

/**
 * 终止进程树。
 * Windows：taskkill /T /F（否则子进程会成孤儿）。
 * POSIX：优先杀进程组，扩展失败时回落到单进程 kill。
 */
export function killTree(pid        , force = true)       {
  if (pid <= 0) return;
  if (isWindows()) {
    const args = ['/PID', String(pid), '/T'];
    if (force) args.push('/F');
    spawnSync('taskkill', args, { windowsHide: true, stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-pid, force ? 'SIGKILL' : 'SIGTERM');
  } catch {
    try {
      process.kill(pid, force ? 'SIGKILL' : 'SIGTERM');
    } catch {
      // 进程可能已退出，这里不是错误
    }
  }
}

/**
 * 挂起进程。Windows 无 SIGSTOP，必须报错而不是假装成功。
 */
export function suspendProcess(pid        )       {
  if (isWindows()) {
    throw new PlatformError(
      'SUSPEND_UNSUPPORTED',
      'Windows 无法挂起进程（没有 SIGSTOP）；只能依靠任务自身 checkpoint 后重跑',
    );
  }
  process.kill(pid, 'SIGSTOP');
}

export function resumeProcess(pid        )       {
  if (isWindows()) {
    throw new PlatformError('RESUME_UNSUPPORTED', 'Windows 无法恢复被挂起的进程');
  }
  process.kill(pid, 'SIGCONT');
}

export function canSuspendProcess()          {
  return !isWindows();
}

/** 判断 pid 是否还活着（不发送实际信号）。 */
export function isProcessAlive(pid        )          {
  if (pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 本进程可用并行度提示，供算力模块估算，不用于抢占。 */
export function cpuCount()         {
  return Math.max(1, Number(process.env.NUMBER_OF_PROCESSORS ?? 1));
}
