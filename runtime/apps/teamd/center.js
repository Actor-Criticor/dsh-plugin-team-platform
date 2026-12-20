/**
 * 消息中心（工作台右半屏的唯一数据源）。
 *
 * 设计取舍：
 *  - **不新增消息表**。消息全部由现有数据投影出来：待审批/冲突来自 `submissions`/`conflicts` 表，
 *    结果通知来自事件日志，算力请求/租约来自 `compute.*` 事件。这样不会出现"两份真相"。
 *  - 已读只用**水位**（每个成员记最后一次读到的 lamport），不值得为每条消息存已读标记。
 *  - 算力协商也走事件：请求 → 决策 → 租约，天然跨机复制；核心层对 `compute.*` 只存不解释。
 *
 * @module teamd/center
 */
import { EV } from '../../packages/protocol/events.js';
                                                                  
             
           
                  
         
              
                
          
             
             
            
                                          

/** 工作台顶部展示的一行状态。 */
                         
                      
                    
                   
                   
                 
                
                                                               
  

/** 我的状态（顶部右侧与"设离线"按钮用）。 */
                        
                   
                      
                          
                              
  

/** 提交区一行。 */
                                                                                      

/** 消息中心卡片上的一个可选操作。 */
                            
                                                                        
             
                
                                                    
                                        
                                                       
                                          
  

/** 一条消息卡片。 */
                             
             
                                                       
                
                 
                    
                  
                  
                              
                          
                                                                       
                                   
  

                             
                   
                         
                              
                
                                
                    
                                      
                
                                   
  

                                
                  
                          
                   
              
                   
                  
                    
                      
                   
                  
  

                                  
                    
               
                   
                    
              
                   
                  
                    
                                                                       
                         
  

                              
           
              
                 
               
                  
                     
                        
                 
                            
                                
                    
                  
     
                                                    
                         
                            
                 
                            
                  
                     
                                                          
                        
                      
                        
                           
  

/* ------------------------------ 事件 payload ------------------------------ */

/** 算力征集（广播或定向）。 */
                                     
                    
               
                   
                     
                    
              
                   
                  
                    
  

/** 出借方的决策：同意/拒绝（同意必须带时长，具体资源量沿用请求里的值）。 */
                                      
                    
             
                 
                  
                         
                    
  

/** 租约建立（出借方盖章）。 */
                                          
                  
                    
                       
                         
                     
                       
              
                   
                  
                    
                    
                           
                   
  

                          
                     
               
                     
                                 
                                                 
                            
                              
                                               
                   
                                                                  
                          
                                                                           
                                          
                           
  

/** 已读水位存在 meta 表（键前缀固定，避免与业务 meta 冲突）。 */
const SEEN_KEY = (memberId        )         => `center.seen.${memberId}`;

/** SqliteStore 有 getMeta/setMeta，但不在通用 Store 契约里（内部能力），这里按需断言。 */
                                                                                                              

function readMeta(store       , key        )                {
  const container = store             ;
  return typeof container.getMeta === 'function' ? container.getMeta(key) : null;
}

function writeMeta(store       , key        , value        )       {
  const container = store             ;
  if (typeof container.setMeta === 'function') container.setMeta(key, value);
}

/** 读我上次读到的 lamport。 */
export function readSeenLamport(store       , memberId        )         {
  const raw = readMeta(store, SEEN_KEY(memberId));
  const value = Number(raw ?? '');
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** 标记已读到某条 lamport（只进不退）。 */
export function markRead(store       , memberId        , lamport        )         {
  const next = Math.max(readSeenLamport(store, memberId), Math.max(0, Math.floor(lamport)));
  writeMeta(store, SEEN_KEY(memberId), String(next));
  return next;
}

/* ------------------------------ 删除/已读 ------------------------------ */

const DISMISS_KEY = (memberId        )         => `center.dismissed.${memberId}`;
const DISMISS_LIMIT = 400;
const READ_KEY = (memberId        )         => `center.read.${memberId}`;
const READ_LIMIT = 600;

/** 被用户删掉（或已读即删）的消息 id 集合。 */
export function readDismissed(store       , memberId        )              {
  const raw = readMeta(store, DISMISS_KEY(memberId));
  if (raw === null || raw === '') return new Set();
  try {
    const list = JSON.parse(raw)           ;
    if (!Array.isArray(list)) return new Set();
    return new Set(list.filter((item)                 => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

/**
 * 把消息标记为「已读/删除」——已读的消息不再出现在消息中心。
 * 水位的方式不适合单条删除，所以这里直接记 id 列表（上限 400，久了自然淘汰最旧的）。
 */
export function dismissMessages(store       , memberId        , ids          )         {
  const current = readDismissed(store, memberId);
  for (const id of ids) {
    if (typeof id === 'string' && id !== '') current.add(id);
  }
  const trimmed = [...current].slice(-DISMISS_LIMIT);
  writeMeta(store, DISMISS_KEY(memberId), JSON.stringify(trimmed));
  return trimmed.length;
}

/** 已读（但还留着）的消息 id 集合。 */
export function readMarked(store       , memberId        )              {
  const raw = readMeta(store, READ_KEY(memberId));
  if (raw === null || raw === '') return new Set();
  try {
    const list = JSON.parse(raw)           ;
    if (!Array.isArray(list)) return new Set();
    return new Set(list.filter((item)                 => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

/** 标记一批消息为已读——**不删除**，只是不再计未读、显示上变暗。 */
export function markMessagesRead(store       , memberId        , ids          )         {
  const current = readMarked(store, memberId);
  for (const id of ids) if (typeof id === 'string' && id !== '') current.add(id);
  const trimmed = [...current].slice(-READ_LIMIT);
  writeMeta(store, READ_KEY(memberId), JSON.stringify(trimmed));
  return trimmed.length;
}

/* ----------------------------- 红点确认 ----------------------------- */

const ACK_KEY = (memberId        )         => `center.ack.${memberId}`;
const ACK_COUNT_KEY = (memberId        )         => `center.ackCount.${memberId}`;

/** 红点确认水位：最后一次"进入工作台看到消息"时的 lamport。 */
export function readAckLamport(store       , memberId        )         {
  const raw = readMeta(store, ACK_KEY(memberId));
  const value = Number(raw ?? '');
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** 红点确认的本地事件条数水位；比 lamport 可靠（不同节点的 lamport 可能交叉）。 */
export function readAckEventCount(store       , memberId        )         {
  const raw = readMeta(store, ACK_COUNT_KEY(memberId));
  const value = Number(raw ?? '');
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** 进入工作台时调用：把红点确认水位推进到当前最新（只进不退）。 */
export function ackCenter(store       , memberId        , lamport        , eventCount         )         {
  const next = Math.max(readAckLamport(store, memberId), Math.max(0, Math.floor(lamport)));
  writeMeta(store, ACK_KEY(memberId), String(next));
  if (eventCount !== undefined && Number.isFinite(eventCount)) {
    const nextCount = Math.max(readAckEventCount(store, memberId), Math.max(0, Math.floor(eventCount)));
    writeMeta(store, ACK_COUNT_KEY(memberId), String(nextCount));
  }
  return next;
}

/** 相对路径的人话描述：「a.txt」或「a.txt 等 3 个文件」。 */
export function describePaths(paths          )         {
  const list = paths.filter((item) => typeof item === 'string' && item !== '');
  if (list.length === 0) return '（无文件）';
  if (list.length === 1) return list[0] ;
  return `${list[0]} 等 ${list.length} 个文件`;
}

/* ------------------------------ 算力协商 ------------------------------ */

/** 征集算力：不指定目标 = 广播；资源量由发起方 AI 给出，人只在对方侧决定"借/不借 + 多久"。 */
export function postComputeRequest(
  deps            ,
  input                                                                                                       ,
)                        {
  const payload                        = {
    requestId: `cr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    from: input.from,
    fromName: input.fromName,
    to: input.to,
    cpu: Math.max(1, Math.round(input.cpu)),
    memoryMb: Math.max(64, Math.round(input.memoryMb)),
    purpose: String(input.purpose ?? '').trim() || '未说明',
    createdAt: (deps.now ?? Date.now)(),
  };
  deps.emit(EV.COMPUTE_PROBE_SENT, payload, [`request:${payload.requestId}`]);
  return payload;
}

/**
 * 出借方的决策。同意时立即签发租约（资源量沿用请求值，人只决定时长）。
 * @returns 租约（拒绝时为 null）
 */
export function decideComputeRequest(
  deps            ,
  input                                                                                                                               ,
)                                    {
  const now = (deps.now ?? Date.now)();
  const minutes = input.accept ? Math.max(1, Math.min(24 * 60, Math.round(input.minutes ?? 30))) : null;
  const decision                         = {
    requestId: input.request.requestId,
    by: input.by,
    byName: input.byName,
    accept: input.accept,
    minutes,
    createdAt: now,
  };
  deps.emit(EV.COMPUTE_PROBE_ANSWERED, decision, [`request:${decision.requestId}`]);
  if (!input.accept) return null;
  const lease                             = {
    leaseId: `lease_${now.toString(36)}_${input.request.requestId.slice(-4)}`,
    requestId: input.request.requestId,
    lenderMember: input.by,
    borrowerMember: input.request.from,
    lenderName: input.byName,
    borrowerName: input.borrowerName,
    cpu: input.request.cpu,
    memoryMb: input.request.memoryMb,
    minutes: minutes ,
    grantedAt: now,
    expiresAt: now + minutes  * 60_000,
    purpose: input.request.purpose,
  };
  deps.emit(EV.COMPUTE_LEASE_GRANTED, lease, [`request:${input.request.requestId}`, `lease:${lease.leaseId}`]);
  return lease;
}

/** 征集方撤回还没被回应的征集。 */
export function cancelComputeRequest(
  deps            ,
  input                                                   ,
)       {
  deps.emit(
    'compute.request.canceled',
    {
      requestId: input.requestId,
      by: input.by,
      byName: input.byName,
      createdAt: (deps.now ?? Date.now)(),
    },
    [`request:${input.requestId}`],
  );
}

/** 撤销/归还租约。 */
export function revokeComputeLease(
  deps            ,
  input   
                    
               
                   
                                              
                    
   ,
)       {
  const lease = input.lease ?? null;
  deps.emit(
    EV.COMPUTE_LEASE_REVOKED,
    {
      leaseId: input.leaseId,
      by: input.by,
      byName: input.byName ?? '',
      reason: input.reason,
      createdAt: (deps.now ?? Date.now)(),
      // 带上参与者与用途，收到通知的双方都能看懂发生了什么事
      requestId: lease?.requestId ?? null,
      lenderMember: lease?.lenderMember ?? null,
      borrowerMember: lease?.borrowerMember ?? null,
      lenderName: lease?.lenderName ?? '',
      borrowerName: lease?.borrowerName ?? '',
      purpose: lease?.purpose ?? '',
      minutes: lease?.minutes ?? null,
    },
    [`lease:${input.leaseId}`],
  );
}

/** 把算力相关事件折叠成当前视图（纯函数，便于测试）。 */
export function foldCompute(
  events             ,
  memberId        ,
  now        ,
)                                                                           {
  const requests = new Map                            ();
  const leases = new Map                                                                 ();

  // 先收集「已被撤销」的租约 id：撤销事件可能比建立事件先到，不能依赖事件顺序
  const revokedLeaseIds = new Set        ();
  for (const event of events) {
    if (event.type !== EV.COMPUTE_LEASE_REVOKED) continue;
    const payload = event.payload                                  ;
    const leaseId = String(payload?.leaseId ?? '');
    if (leaseId !== '') revokedLeaseIds.add(leaseId);
  }

  for (const event of events) {
    const payload = event.payload                                  ;
    if (payload === null || typeof payload !== 'object') continue;
    if (event.type === EV.COMPUTE_PROBE_SENT) {
      const request = payload                                    ;
      if (typeof request.requestId !== 'string') continue;
      requests.set(request.requestId, {
        requestId: request.requestId,
        from: request.from,
        fromName: request.fromName,
        to: request.to ?? null,
        cpu: Number(request.cpu) || 0,
        memoryMb: Number(request.memoryMb) || 0,
        purpose: String(request.purpose ?? ''),
        createdAt: Number(request.createdAt) || event.createdAt,
        status: 'pending',
        minutes: null,
      });
      continue;
    }
    if (event.type === 'compute.request.canceled') {
      const request = requests.get(String(payload.requestId ?? ''));
      if (request !== undefined && request.status === 'pending') request.status = 'canceled';
      continue;
    }
    if (event.type === EV.COMPUTE_PROBE_ANSWERED) {
      const decision = payload                                     ;
      const request = requests.get(decision.requestId);
      if (request === undefined) continue;
      request.status = decision.accept ? 'accepted' : 'declined';
      request.minutes = decision.minutes;
      continue;
    }
    if (event.type === EV.COMPUTE_LEASE_GRANTED) {
      const lease = payload                                         ;
      if (typeof lease.leaseId !== 'string') continue;
      leases.set(lease.leaseId, { lease, revoked: revokedLeaseIds.has(lease.leaseId) });
      continue;
    }
  }

  const activeLeases = [...leases.values()]
    .filter((item) => !item.revoked && item.lease.expiresAt > now)
    .map((item) => item.lease)
    .filter((lease) => lease.lenderMember === memberId || lease.borrowerMember === memberId);

  const views = [...requests.values()]
    .filter((request) => request.from === memberId || request.to === memberId || request.to === null)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 20)
    .map((request) => (request.status === 'pending' && request.createdAt < now - 24 * 3600_000 ? { ...request, status: 'expired'          } : request));

  return { requests: views, leases: activeLeases };
}

/* ------------------------------ 快照 ------------------------------ */

/** 构造一次完整的工作台状态。 */
export function buildCenter(deps            , memberId        )                 {
  const now = (deps.now ?? Date.now)();
  const project = currentProject(deps);
  const config = deps.config;
  const members = deps.store.listMembers(project?.projectId ?? '');
  const presence = project === null ? [] : deps.store.listPresence(project.projectId);
  const events = deps.recentEvents(600);
  const seen = readSeenLamport(deps.store, memberId);
  const latestLamport = events.length === 0 ? 0 : Math.max(...events.map((event) => event.lamport));
  const latestEventCount = project === null ? 0 : deps.store.eventCount(project.projectId);

  const presenceOf = (id        )                          => presence.find((row) => row.memberId === id);
  const isOnline = (row                         )          =>
    row !== undefined && now - row.lastSeen <= 60_000 && row.connection === 'connected';
  const meRow = presenceOf(memberId);
  const meMember = members.find((member) => member.memberId === memberId);

  const online = members.filter((member) => member.status === 'active' && isOnline(presenceOf(member.memberId))).length;
  const total = members.filter((member) => member.status === 'active').length;

  const changes = deps.listChanges(300);
  const computeFold = foldCompute(events, memberId, now);
  const { messages } = buildMessages(deps, {
    memberId,
    project,
    members,
    presenceOf,
    events,
    seen,
    now,
    computeFold,
  });

  // 删除的消息不再出现；已读的消息保留但不再算未读
  const dismissed = readDismissed(deps.store, memberId);
  const readIds = readMarked(deps.store, memberId);
  const visible = messages
    .filter((message) => !dismissed.has(message.id))
    .map((message) => ({ ...message, unread: message.unread && !readIds.has(message.id) }));
  const unread = visible.filter((message) => message.unread).length;

  return {
    ok: true,
    now,
    top: {
      projectName: project?.name ?? '未加入项目',
      projectId: project?.projectId ?? '',
      leaderId: project?.leaderId ?? '',
      online,
      total,
      sync: deps.syncStatus(),
    },
    me: {
      memberId,
      displayName: meMember?.displayName ?? config.displayName,
      // 算力未启用时不存在"忙碌/离线"的概念，状态恒为正常
      presence: deps.computeEnabled ? (meRow?.state ?? 'present') : 'present',
      connection: isOnline(meRow) ? 'connected' : 'disconnected',
    },
    members: members
      .filter((member) => member.status === 'active')
      .map((member) => {
        const row = presenceOf(member.memberId);
        return {
          memberId: member.memberId,
          displayName: member.displayName,
          role: member.role,
          presence: row?.state ?? 'present',
          connection: isOnline(row) ? 'connected' : 'disconnected',
          online: isOnline(row),
          isMe: member.memberId === memberId,
        };
      })
      .sort((a, b) => Number(b.online) - Number(a.online) || a.displayName.localeCompare(b.displayName)),
    changes: { total: deps.changeCount(), items: changes },
    compute: {
      enabled: deps.computeEnabled,
      lending: computeFold.leases
        .filter((lease) => lease.lenderMember === memberId)
        .map((lease) => leaseView(lease, 'lend', lease.borrowerName, now)),
      borrowing: computeFold.leases
        .filter((lease) => lease.borrowerMember === memberId)
        .map((lease) => leaseView(lease, 'borrow', lease.lenderName, now)),
      requestsForMe: computeFold.requests.filter(
        (request) => (request.to === memberId || request.to === null) && request.from !== memberId,
      ),
      myRequests: computeFold.requests.filter((request) => request.from === memberId),
    },
    messages: visible,
    unread,
    hasNew:
      latestLamport > readAckLamport(deps.store, memberId) ||
      latestEventCount > readAckEventCount(deps.store, memberId),
    ackLamport: readAckLamport(deps.store, memberId),
    ackEventCount: readAckEventCount(deps.store, memberId),
    seenLamport: seen,
    latestLamport,
    latestEventCount,
  };
}

function leaseView(lease                            , role                   , peerName        , now        )                   {
  return {
    leaseId: lease.leaseId,
    role,
    peerName,
    cpu: lease.cpu,
    memoryMb: lease.memoryMb,
    minutes: lease.minutes,
    expiresAt: lease.expiresAt,
    remainingMs: Math.max(0, lease.expiresAt - now),
    expired: lease.expiresAt <= now,
    purpose: lease.purpose ?? '',
  };
}

function currentProject(deps            )                 {
  const id = deps.config.projectId;
  if (id === '') return null;
  return deps.store.getProject(id);
}

/* ------------------------------ 消息推导 ------------------------------ */

                     
                   
                          
                    
                                                      
                      
               
              
                                                                                        
  

/** 把"待我处理的事"和"发给我的通知"统一成消息卡片。 */
function buildMessages(
  deps            ,
  input              ,
)                                {
  const { memberId, project, events, seen } = input;
  if (project === null) return { messages: [] };
  const nameOf = (id               )         => {
    if (id === null) return '未知';
    const found = input.members.find((member) => member.memberId === id);
    return found?.displayName ?? id;
  };
  const messages                  = [];
  const eventOf = (type        )              => events.filter((event) => event.type === type);

  /* ---- 1. 待我审批 ---- */
  for (const submission of deps.store.listSubmissions(project.projectId, 'pending')) {
    if (submission.memberId === memberId) continue;
    const mine =
      submission.reviewers.includes(memberId) || approverFor(deps, project, memberId, submission.paths);
    if (!mine) continue;
    messages.push({
      id: `approval:${submission.submissionId}`,
      kind: 'approval',
      title: `${submission.author} 请求合并 ${submission.paths.length} 个文件`,
      detail: `${submission.message}｜${submission.paths.slice(0, 4).join('、')}${submission.paths.length > 4 ? '…' : ''}`,
      createdAt: submission.createdAt,
      lamport: lamportOfEvent(events, (event) => (event.payload       )?.submissionId === submission.submissionId) ?? 0,
      unread: true,
      actions: [
        { id: 'accept', label: '接受', style: 'primary' },
        { id: 'reject', label: '退回', style: 'danger', needs: 'reason' },
      ],
      payload: { submissionId: submission.submissionId },
    });
  }

  /* ---- 2. 待我裁决的冲突 ---- */
  for (const conflict of deps.store.listConflicts(project.projectId, 'open')) {
    const stewardId = conflict.stewardId ?? project.leaderId;
    if (stewardId !== memberId) continue;
    const submission = deps.store.getSubmission(conflict.submissionId);
    const laterName = submission?.author ?? nameOf(submission?.memberId ?? null);
    const earlierName = nameOflatestAuthor(deps, conflict, nameOf);
    messages.push({
      id: `conflict:${conflict.conflictId}`,
      kind: 'conflict',
      title: `提交冲突待裁决：${conflict.paths.length} 个文件（${earlierName} vs ${laterName}）`,
      detail: `${conflict.paths
        .slice(0, 4)
        .map((item) => item.path)
        .join('、')}｜先提交版：${earlierName}｜后提交版：${laterName}`,
      createdAt: conflict.createdAt,
      lamport: lamportOfEvent(events, (event) => (event.payload       )?.conflictId === conflict.conflictId) ?? 0,
      unread: true,
      actions: [
        { id: 'merge', label: '合并', style: 'normal' },
        { id: 'return', label: '退回', style: 'normal' },
        { id: 'accept', label: '接受', style: 'normal' },
      ],
      payload: {
        conflictId: conflict.conflictId,
        earlierName,
        laterName,
        earlierMemberId: earlierAuthorId(deps, conflict),
        laterMemberId: submission?.memberId ?? null,
      },
    });
  }

  /* ---- 3. 别人向我征集算力 ---- */
  for (const request of input.computeFold.requests) {
    if (request.status !== 'pending') continue;
    if (request.from === memberId) continue;
    if (request.to !== null && request.to !== memberId) continue;
    messages.push({
      id: `compute:${request.requestId}`,
      kind: 'compute',
      title: `${request.fromName} 请求借用算力`,
      detail: `用途：${request.purpose}｜需要 ${request.cpu} 核 / ${request.memoryMb} MB`,
      createdAt: request.createdAt,
      lamport: lamportOfEvent(events, (event) => (event.payload       )?.requestId === request.requestId) ?? 0,
      unread: true,
      actions: [
        { id: 'agree', label: '同意', style: 'primary', needs: 'minutes' },
        { id: 'decline', label: '拒绝', style: 'ghost' },
      ],
      payload: { requestId: request.requestId, fromName: request.fromName },
    });
  }

  /* ---- 4. 结果通知（不需要处理，只需已读） ---- */
  const notice = (
    type        ,
    filter                                               ,
    title                                              ,
    detail                                              ,
  )       => {
    for (const event of eventOf(type)) {
      const payload = (event.payload ?? {})                           ;
      if (!filter(payload)) continue;
      messages.push({
        id: `notice:${event.eventId}`,
        kind: 'notice',
        title: title(payload),
        detail: detail(payload),
        createdAt: event.createdAt,
        lamport: event.lamport,
        unread: event.lamport > seen,
        actions: [],
        payload: {},
      });
    }
  };

  const mySubmissions = new Set(
    deps.store
      .listSubmissions(project.projectId)
      .filter((submission) => submission.memberId === memberId)
      .map((submission) => submission.submissionId),
  );

  notice(
    EV.SUBMIT_ACCEPTED,
    (payload) => mySubmissions.has(String(payload.submissionId ?? '')),
    () => '你的提交已合入主干',
    (payload) =>
      `提交了 ${describePaths(asPaths(payload.paths).map((item) => `${deps.pathPrefix()}${item}`))}`,
  );
  notice(
    EV.SUBMIT_REJECTED,
    (payload) => mySubmissions.has(String(payload.submissionId ?? '')),
    () => '你的提交被退回',
    (payload) =>
      `提交了 ${describePaths(asPaths(payload.paths).map((item) => `${deps.pathPrefix()}${item}`))}｜理由：${String(payload.reason ?? '') || '（未填写）'}`,
  );
  notice(
    EV.CONFLICT_RESOLVED,
    (payload) => mySubmissions.has(String(payload.submissionId ?? '')),
    () => '提交冲突已由负责人处理',
    (payload) => `处理方式：${String(payload.action ?? '')}`,
  );
  notice(
    EV.MESSAGE_POSTED,
    (payload) => Array.isArray(payload.mention) && (payload.mention            ).includes(memberId),
    (payload) => String(payload.text ?? '新消息').slice(0, 40),
    (payload) => String(payload.text ?? ''),
  );
  notice(
    EV.COMPUTE_PROBE_ANSWERED,
    (payload) =>
      input.computeFold.requests.some(
        (request) => request.requestId === String(payload.requestId ?? '') && request.from === memberId,
      ),
    (payload) => (payload.accept === true ? '算力征集已被接受' : '算力征集被拒绝'),
    (payload) =>
      payload.accept === true ? `借出时长 ${String(payload.minutes ?? '?')} 分钟` : `${String(payload.byName ?? '')} 拒绝了本次征集`,
  );
  // 征集被撤回：通知被征集的一方
  notice(
    'compute.request.canceled',
    (payload) => {
      const request = input.computeFold.requests.find(
        (item) => item.requestId === String(payload.requestId ?? ''),
      );
      return request !== undefined && (request.to === memberId || request.to === null) && request.from !== memberId;
    },
    (payload) => `${String(payload.byName ?? '对方')} 撤回了算力征集`,
    () => '不需要再处理这条征集',
  );

  // 租约被中止：借方（我租的）和贷方（我借出的）各自收到有主语的通知
  notice(
    EV.COMPUTE_LEASE_REVOKED,
    (payload) => String(payload.borrowerMember ?? '') === memberId,
    (payload) => `算力租约被 ${String(payload.byName ?? payload.by ?? '对方')} 中止`,
    (payload) =>
      `用途：${String(payload.purpose ?? '未说明')}${payload.minutes === null || payload.minutes === undefined ? '' : `｜时长 ${String(payload.minutes)} 分钟`}｜原因：${String(payload.reason ?? '') || '（未填写）'}`,
  );
  notice(
    EV.COMPUTE_LEASE_REVOKED,
    (payload) => String(payload.lenderMember ?? '') === memberId,
    (payload) => `已中止给 ${String(payload.borrowerName ?? '对方')} 的算力租约`,
    (payload) => `用途：${String(payload.purpose ?? '未说明')}｜原因：${String(payload.reason ?? '') || '（未填写）'}`,
  );

  // 冲突刚发生时给负责人一条"已上报"的通知（无动作，真正的处理卡由上方冲突卡承担）
  notice(
    EV.CONFLICT_DETECTED,
    (payload) => String(payload.stewardId ?? '') === memberId,
    () => '有新的提交冲突上报给你',
    (payload) => String(payload.message ?? ''),
  );

  messages.sort((a, b) => b.createdAt - a.createdAt);
  return { messages: messages.slice(0, 60) };
}

function lamportOfEvent(events             , match                               )                {
  const hits = events.filter(match);
  return hits.length === 0 ? null : Math.max(...hits.map((event) => event.lamport));
}

function approverFor(deps            , project         , memberId        , paths          )          {
  return project.settings.approvalDirs.some(
    (rule) => rule.approverId === memberId && paths.some((item) => item === rule.path || item.startsWith(`${rule.path}/`)),
  );
}

function earlierAuthorId(deps            , conflict          )                {
  const head = deps.store.latestSnapshot(conflict.projectId);
  if (head === null) return null;
  const members = deps.store.listMembers(conflict.projectId);
  const byName = members.find((member) => member.displayName === head.author);
  return byName?.memberId ?? null;
}

function nameOflatestAuthor(
  deps            ,
  conflict          ,
  nameOf                               ,
)         {
  const head = deps.store.latestSnapshot(conflict.projectId);
  if (head !== null) return head.author;
  const id = earlierAuthorId(deps, conflict);
  return id === null ? '未知' : nameOf(id);
}

/** 事件 payload 里的 paths 可能是任意类型，统一收敛成 string[]。 */
function asPaths(value         )           {
  if (!Array.isArray(value)) return [];
  return value.filter((item)                 => typeof item === 'string' && item !== '');
}