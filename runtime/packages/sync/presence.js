/**
 * 在场状态（三状态）与连接状态（两状态）。
 * 两个维度必须分开：连接由心跳判定，在场由人决定。
 */
import { EV } from '../protocol/events.js';
                                                                                        

export const PRESENCE = { AWAY: 'away', PRESENT: 'present', BUSY: 'busy' }         ;

/** 在线判定窗口：旧 Hub 兼容 10s 心跳、团队仓库 20s 心跳；统一放宽到 60s 以兼容两者。 */
export const HEARTBEAT_TIMEOUT_MS = 60_000;

export function isValidPresence(value         )                         {
  return value === 'away' || value === 'present' || value === 'busy';
}

/** 在线判定：只看最近心跳，与在场状态无关。 */
export function isOnline(lastSeen        , now = Date.now(), timeoutMs = HEARTBEAT_TIMEOUT_MS)          {
  return now - lastSeen <= timeoutMs;
}

export function presenceLabel(state               )         {
  if (state === 'away') return '离开';
  if (state === 'busy') return '忙碌';
  return '在场';
}

export function connectionLabel(state                 )         {
  return state === 'connected' ? '在线' : '离线';
}

                                      
                    
                   
                     
                       
  

/**
 * 本机在场追踪。
 * away 只能本人切；busy 可由 AI 自动开，但解除必须 AI 认可。
 */
export class PresenceTracker {
          projectId        ;
          memberId        ;
          stateValue                = 'present';
          connectionValue                  = 'disconnected';
          lastSeenValue        ;
          now              ;
           heartbeatMs        ;

  constructor(options                        ) {
    this.projectId = options.projectId;
    this.memberId = options.memberId;
    this.now = options.now ?? Date.now;
    this.heartbeatMs = options.heartbeatMs ?? 10_000;
    this.lastSeenValue = this.now();
  }

  get state()                {
    return this.stateValue;
  }

  get connection()                  {
    return this.connectionValue;
  }

  get lastSeen()         {
    return this.lastSeenValue;
  }

  /** 人手动切换；busy 也可由 AI 自动开（byAi）。 */
  setState(next               , options                     = {})       {
    if (next === this.stateValue) return;
    if (next === 'away' && options.byAi) {
      throw new Error('away 只能由本人手动切换');
    }
    this.stateValue = next;
  }

  /** 解除 busy 需要 AI 认可，防止电脑上还有进程时误取消。 */
  clearBusy(aiApproved         )          {
    if (this.stateValue !== 'busy') return true;
    if (!aiApproved) return false;
    this.stateValue = 'present';
    return true;
  }

  setConnection(next                 )       {
    this.connectionValue = next;
    this.lastSeenValue = this.now();
  }

  heartbeat()       {
    this.lastSeenValue = this.now();
  }

  online()          {
    return this.connectionValue === 'connected' && isOnline(this.lastSeenValue, this.now());
  }

  row()              {
    return {
      memberId: this.memberId,
      projectId: this.projectId,
      state: this.stateValue,
      connection: this.connectionValue,
      lastSeen: this.lastSeenValue,
    };
  }

  /** 供事件总线记录的软状态事件类型（不写永久日志）。 */
  static eventType()         {
    return EV.PRESENCE_CHANGED;
  }
}

/** 成员列表展示：显示名 + 角色 + 在线状态 + 队长标记。 */
export function describeMembers(
  members                                                                             ,
  presence               ,
  now = Date.now(),
)         {
  const map = new Map(presence.map((row) => [row.memberId, row]));
  return members
    .map((member) => {
      const row = map.get(member.memberId);
      const online = row !== undefined && isOnline(row.lastSeen, now);
      const state = row?.state ?? 'present';
      const label = online ? presenceLabel(state) : '离线';
      const leader = member.role === 'leader' ? '（队长）' : '';
      return ` - ${member.displayName}${leader} (${member.memberId}) — ${label}`;
    })
    .join('\n');
}
