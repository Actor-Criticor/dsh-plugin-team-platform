/**
 * 算力模块外壳（设备级可选模块）。
 *
 * 解耦要求：
 *  - core 不得 import 本目录；本目录只依赖 protocol / platform / core 的日志
 *  - 关闭时：不加载、不产生也不订阅 compute.* 事件、MCP 不注册算力工具、对外直接拒绝
 */
import { EV } from '../protocol/events.js';
import { createLogger } from '../core/log.js';
                                                                              
                                                          
import { ComputeStateMachine, DEFAULT_LIMITS,                    } from './state.js';
import { Executor } from './executor.js';
import { LeaseBook } from './lease.js';
import { Negotiator,                                          } from './negotiate.js';
import { matchGreedy,                               } from './match.js';

                                    
                 
                   
                                  
               
                                 
                              
                          
                                                                                                                                         
  

                             
                   
                       
                                     
                        
                 
                                           
                                           
                                                                 
  

                                      
                                       
                          
                                                                                                   
                                                                                   
                                             
                             
                              
  

export function createComputeModule(options                      )                {
  const log = options.log ?? createLogger('compute');
  const limits                = { ...DEFAULT_LIMITS, ...(options.limits ?? {}) };
  const stateMachine = new ComputeStateMachine('present');
  const leases = new LeaseBook();
  const executor = new Executor({ nodeId: options.nodeId, limits, log: log.child('executor') });
  const negotiator = new Negotiator({
    log: log.child('negotiate'),
    askHuman: options.askHuman ?? (async () => 'deny'),
  });

  let ctx                       = null;

  function targets()                {
    const peers = options.peers?.() ?? [];
    const self              = {
      nodeId: options.nodeId,
      memberId: options.memberId,
      displayName: '本机',
      state: stateMachine.state,
      hardLimit: {
        cpu: Math.max(1, Math.round(limits.maxCpuPercent / 100 * 8)),
        memoryMb: Math.round(limits.maxMemoryPercent / 100 * 8192),
      },
      leaseMinutes: limits.defaultLeaseMinutes,
    };
    return [self, ...peers.filter((peer) => peer.nodeId !== options.nodeId)];
  }

  const module                = {
    name: 'compute',
    eventPrefixes: ['compute.'],
    stateMachine,
    leases,
    executor,

    async onStart(moduleCtx               )                {
      ctx = moduleCtx;
      moduleCtx.tools.register({
        name: 'compute_status',
        description: '查看本机算力出借状态（在场状态、租约、任务、硬上限）',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        handler: async () => module.status(),
      });
      moduleCtx.tools.register({
        name: 'compute_set_state',
        description: '切换本机在场状态（away 只能本人切；busy 解除需 AI 认可）',
        inputSchema: {
          type: 'object',
          properties: {
            state: { type: 'string', enum: ['away', 'present', 'busy'] },
            aiApproved: { type: 'boolean', description: '解除 busy 时是否已由 AI 确认无残留任务' },
          },
          required: ['state'],
          additionalProperties: false,
        },
        handler: async (args) => {
          const next = String(args.state ?? '')                 ;
          if (next === 'present' && stateMachine.state === 'busy') {
            const cleared = stateMachine.clearBusy(args.aiApproved === true);
            if (!cleared) return { ok: false, error: 'busy 解除需要 AI 确认（aiApproved=true）' };
          } else {
            stateMachine.setState(next, 'human');
          }
          emitState();
          return { ok: true, ...module.status() };
        },
      });
      moduleCtx.tools.register({
        name: 'compute_request',
        description: '为本机任务征集算力：串行询问，超时按可借一部分处理',
        inputSchema: {
          type: 'object',
          properties: {
            cpu: { type: 'number' },
            memoryMb: { type: 'number' },
            purpose: { type: 'string' },
          },
          required: ['cpu', 'memoryMb', 'purpose'],
          additionalProperties: false,
        },
        handler: async (args) =>
          module.request({
            cpu: Number(args.cpu ?? 0),
            memoryMb: Number(args.memoryMb ?? 0),
            purpose: String(args.purpose ?? '未说明'),
          }),
      });
      log.info('算力模块已挂载', { nodeId: options.nodeId, limits });
    },

    async onStop()                {
      await executor.shutdown();
      ctx = null;
    },

    setState(next               )       {
      stateMachine.setState(next, 'human');
      emitState();
    },

    status()                {
      return {
        enabled: true,
        state: stateMachine.state,
        decision: stateMachine.probeDecision(),
        limits,
        leases: leases.active().length,
        usage: leases.usage(options.nodeId),
        jobs: { total: executor.status().jobs.length, running: executor.status().running },
        capabilities: { canSuspendProcess: process.platform !== 'win32', platform: process.platform },
      };
    },

    async request(input                                                    )                             {
      if (stateMachine.probeDecision() === 'deny') {
        return {
          ok: false,
          granted: { cpu: 0, memoryMb: 0 },
          records: [],
          chosen: null,
          reason: '本机处于 busy，直接拒绝',
        };
      }
      return negotiator.negotiate(targets(), input);
    },

    allocate(needs                , offers         )                                 {
      return matchGreedy(needs, offers);
    },
  };

  function emitState()       {
    if (ctx === null) return;
    ctx.bus.emit(
      EV.COMPUTE_STATE_CHANGED,
      { nodeId: options.nodeId, state: stateMachine.state, decision: stateMachine.probeDecision() },
      [`node:${options.nodeId}`],
      { kind: 'system', memberId: null, agentId: null },
    );
  }

  return module;
}
