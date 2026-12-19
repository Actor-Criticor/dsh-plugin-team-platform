/**
 * Lamport 时钟原语。排序键 = (lamport, origin) 字典序升序；
 * 绝不用物理时间参与排序。
 */
                                                           

export function createClock(nodeId        , initial = 0)             {
  return { nodeId, value: Math.max(0, Math.floor(initial)) };
}

/** 本地产生事件前自增。 */
export function tickClock(clock            )         {
  clock.value += 1;
  return clock.value;
}

/** 收到远端事件：local = max(local, remote) + 1。 */
export function observeClock(clock            , remoteLamport        )         {
  clock.value = Math.max(clock.value, Math.floor(remoteLamport)) + 1;
  return clock.value;
}

                                                             

/** 稳定的全序比较：先 lamport，再 origin，最后 eventId 兜底。 */
export function compareLamport(a                                   , b                                   )         {
  if (a.lamport !== b.lamport) return a.lamport < b.lamport ? -1 : 1;
  if (a.origin !== b.origin) return a.origin < b.origin ? -1 : 1;
  const ae = a.eventId ?? '';
  const be = b.eventId ?? '';
  if (ae !== be) return ae < be ? -1 : 1;
  return 0;
}

/** 排序并返回新数组，不修改入参。 */
export function sortByLamport                                             (items     )      {
  return [...items].sort(compareLamport);
}

/** 单调推进的时钟包装，便于测试与复用。 */
export class LamportClock {
          nodeIdValue        ;
          valueNumber        ;

  constructor(nodeId        , initial = 0) {
    this.nodeIdValue = nodeId;
    this.valueNumber = Math.max(0, Math.floor(initial));
  }

  get nodeId()         {
    return this.nodeIdValue;
  }

  get value()         {
    return this.valueNumber;
  }

  tick()         {
    this.valueNumber += 1;
    return this.valueNumber;
  }

  observe(remoteLamport        )         {
    this.valueNumber = Math.max(this.valueNumber, Math.floor(remoteLamport)) + 1;
    return this.valueNumber;
  }

  peek()         {
    return this.valueNumber;
  }

  /** 用于持久化后续接。 */
  reset(value        )       {
    this.valueNumber = Math.max(0, Math.floor(value));
  }
}
