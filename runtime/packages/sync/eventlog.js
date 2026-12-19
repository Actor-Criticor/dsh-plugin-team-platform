/**
 * 本地事件日志：产生本地事件（哈希链 + Lamport）、幂等接收远端事件。
 * eventId = 规范化 body 的 sha256，重复即忽略。
 */
import { canonicalJson, sha256Hex } from '../platform/encoding.js';
import { LamportClock } from '../platform/clock.js';
import { EV } from '../protocol/events.js';
import { eventBodyOf, validateEvent } from '../protocol/validate.js';
import { createLogger, silentLogger } from '../core/log.js';
                                                              
                                                             

                               
               
                 
                       
               
                                   
                          
  

export class EventLogError extends Error {
  constructor(message        ) {
    super(message);
    this.name = 'EventLogError';
  }
}

export class EventLog {
          store       ;
          nodeId        ;
          clock              ;
          log        ;
          enqueueOutbox         ;

  constructor(options                 ) {
    this.store = options.store;
    this.nodeId = options.nodeId;
    this.clock = options.clock ?? new LamportClock(options.nodeId, 0);
    this.log = options.log ?? silentLogger();
    this.enqueueOutbox = options.enqueueOutbox ?? true;
  }

  get lamport()               {
    return this.clock;
  }

  /** 启动时用本地最大 lamport 校准时钟。 */
  restore(projectId        )       {
    const max = this.store.maxLamport(projectId);
    if (max > this.clock.peek()) this.clock.reset(max);
  }

  computeId(event                            )         {
    return sha256Hex(canonicalJson(eventBodyOf({ ...event, eventId: '' }             )));
  }

  /** 生成一条本地事件（尚未落库）。 */
  createLocal(input   
                      
                 
                     
                 
                    
                       
   )            {
    const lamport = this.clock.tick();
    const prevHash = this.store.lastEventHashByOrigin(input.projectId, this.nodeId);
    const draft                             = {
      projectId: input.projectId,
      lamport,
      origin: this.nodeId,
      type: input.type,
      actor: input.actor,
      payload: input.payload ?? null,
      refs: input.refs ?? [],
      createdAt: input.createdAt ?? Date.now(),
      prevHash,
    };
    return { eventId: this.computeId(draft), ...draft };
  }

  /** 落库并（可选）入 outbox；返回该事件是否为新事件。 */
  append(event           )          {
    const check = validateEvent(event);
    if (!check.ok) throw new EventLogError(`事件不合法：${check.errors.join('；')}`);
    const expected = this.computeId(event);
    if (expected !== event.eventId) {
      throw new EventLogError(`事件指纹不匹配：声明 ${event.eventId} 实际 ${expected}`);
    }
    const before = this.store.eventCount(event.projectId);
    this.store.appendEvent(event);
    const after = this.store.eventCount(event.projectId);
    const isNew = after > before;
    if (isNew) {
      // 只对远端事件推进时钟；本地事件在 createLocal 时已经 tick 过
      if (event.origin !== this.nodeId) this.clock.observe(event.lamport);
      if (this.enqueueOutbox && event.origin === this.nodeId) this.store.enqueueOutbox(event.eventId);
    }
    return isNew;
  }

  /** 接收远端事件（幂等）。 */
  appendRemote(event           )          {
    return this.append(event);
  }

  listSince(projectId        , lamport        , limit = 500)              {
    return this.store.eventsSince(projectId, lamport, limit);
  }

  list(projectId        , limit = 1000)              {
    return this.store.latestEvents(projectId, limit);
  }

  outbox(limit = 200)              {
    const ids = this.store.listOutbox(limit);
    return (this.store       ).getEventsByIds(ids)               ;
  }

  markSent(eventIds          )       {
    this.store.markOutboxSent(eventIds);
  }

  /** 校验某 origin 的哈希链（分叉检测）。 */
  verifyChain(projectId        )                                     {
    const events = this.list(projectId, 10000);
    const byOrigin = new Map                     ();
    for (const event of events) {
      const list = byOrigin.get(event.origin) ?? [];
      list.push(event);
      byOrigin.set(event.origin, list);
    }
    for (const [origin, list] of byOrigin) {
      const sorted = list.slice().sort((a, b) => a.lamport - b.lamport);
      for (let i = 1; i < sorted.length; i += 1) {
        if (sorted[i] .prevHash !== sorted[i - 1] .eventId) {
          return { ok: false, brokenAt: `${origin}#${sorted[i] .lamport}` };
        }
      }
    }
    return { ok: true };
  }

  /** 便捷：发一条消息（#human / #agents / #pool）。 */
  postMessage(input   
                      
                 
                                         
                 
                   
                  
   )            {
    if (input.channel === 'agents' && input.refs.length === 0) {
      throw new EventLogError('#agents 频道的消息必须带引用（快照/文件/任务），否则只是提议');
    }
    const event = this.createLocal({
      projectId: input.projectId,
      type: EV.MESSAGE_POSTED,
      actor: input.actor,
      refs: input.refs,
      payload: {
        channel: input.channel,
        text: input.text,
        kind: input.kind ?? 'note',
        refs: input.refs,
      },
    });
    this.append(event);
    this.log.debug('message posted', { channel: input.channel, eventId: event.eventId });
    return event;
  }
}
