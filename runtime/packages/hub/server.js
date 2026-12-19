/**
 * 汇聚点（Hub）：只转发、只缓存，不裁决、不持有唯一副本。
 * 事件按 eventId 幂等缓存，SSE 广播增量；blob 按哈希中转。
 */
import http from 'node:http';
                                            
import { validateEvent } from '../protocol/validate.js';
import { createLogger, silentLogger } from '../core/log.js';
                                                       
                                                                   
import { orderEvents } from '../sync/lamport.js';

                          
                  
                
                
               
                               
                          
                  
                      
                                                   
             
                        
                                      
    
  

                  
             
                    
                          
                           
  

                   
                      
                                                  
                        
                
                                                                                                   
                                     
                                                                       
                       
                                                                                  
                                               
  

const MAX_BODY = 64 * 1024 * 1024;

export function createHub(options             = {})      {
  const log = options.log ?? createLogger('hub');
  const nodeId = options.nodeId ?? `node_${Math.random().toString(36).slice(2, 10)}`;
  const host = options.host ?? '0.0.0.0';
  const blobLimit = options.blobLimitBytes ?? 512 * 1024 * 1024;
  const eventLimit = options.eventLimit ?? 200_000;

  const events = new Map                   ();
  const order           = [];

  // 启动时回灌持久化事件（去重，保持 lamport 顺序由 eventsOf 排序保证）
  if (options.persist !== undefined) {
    try {
      const restored = options.persist.load();
      for (const event of restored) {
        if (typeof event?.eventId !== 'string' || events.has(event.eventId)) continue;
        events.set(event.eventId, event);
        order.push(event.eventId);
      }
      log.info('Hub 事件已回灌', { count: events.size });
    } catch (error) {
      log.warn('Hub 事件回灌失败', { error: (error         ).message });
    }
  }
  const blobs = new Map                                      ();
  let blobBytes = 0;
  const clients = new Map                   ();
  const presence = new Map                     ();
  let clientSeq = 0;

  function relay(incoming             )   
                     
                          
                                                             
                       
    {
    let accepted = 0;
    const fresh              = [];
    const acceptedIds           = [];
    const rejected                                                 = [];
    for (const event of incoming) {
      const check = validateEvent(event);
      if (!check.ok) {
        log.warn('拒绝非法事件', { errors: check.errors, eventId: (event       )?.eventId });
        rejected.push({ eventId: typeof event?.eventId === 'string' ? event.eventId : null, errors: check.errors });
        continue;
      }
      if (events.has(event.eventId)) {
        // 已收过也算「落地」，发送方可以安全标记已推送
        acceptedIds.push(event.eventId);
        continue;
      }
      events.set(event.eventId, event);
      order.push(event.eventId);
      fresh.push(event);
      accepted += 1;
      acceptedIds.push(event.eventId);
    }
    // 容量保护：只淘汰最旧，且不影响正在传播的尾部
    while (order.length > eventLimit) {
      const dropped = order.shift();
      if (dropped !== undefined) events.delete(dropped);
    }
    if (fresh.length > 0) {
      try {
        options.persist?.append(fresh);
      } catch (error) {
        log.warn('Hub 事件落盘失败', { error: (error         ).message });
      }
      broadcast(fresh);
    }
    return { accepted, acceptedIds, rejected, maxLamport: maxLamport() };
  }

  function maxLamport()         {
    let value = 0;
    for (const event of events.values()) if (event.lamport > value) value = event.lamport;
    return value;
  }

  function eventsOf(projectId        , sinceLamport = 0, limit = 500)              {
    const list              = [];
    for (const event of events.values()) {
      if (event.projectId !== projectId) continue;
      if (event.lamport <= sinceLamport) continue;
      list.push(event);
    }
    return orderEvents(list).slice(0, Math.max(1, limit));
  }

  function broadcast(fresh             )       {
    for (const event of fresh) {
      const payload = `data: ${JSON.stringify(event)}\n\n`;
      for (const client of clients.values()) {
        if (client.projectId !== event.projectId) continue;
        try {
          client.res.write(payload);
        } catch {
          clients.delete(client.id);
        }
      }
    }
  }

  function sendJson(res                     , status        , body         )       {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(text),
      'cache-control': 'no-store',
    });
    res.end(text);
  }

  async function readBody(req                      )                  {
    const chunks           = [];
    let size = 0;
    for await (const chunk of req) {
      const buffer = chunk          ;
      size += buffer.length;
      if (size > MAX_BODY) throw new Error('请求体过大');
      chunks.push(buffer);
    }
    return Buffer.concat(chunks);
  }

  function rememberBlob(hash        , data        )       {
    if (!/^[0-9a-f]{64}$/.test(hash)) return;
    if (blobs.has(hash)) return;
    blobs.set(hash, { data, at: Date.now() });
    blobBytes += data.length;
    while (blobBytes > blobLimit && blobs.size > 1) {
      const oldest = Array.from(blobs.entries()).sort((a, b) => a[1].at - b[1].at)[0];
      if (oldest === undefined) break;
      blobs.delete(oldest[0]);
      blobBytes -= oldest[1].data.length;
    }
  }

  const server = http.createServer((req, res) => {
    void handle(req, res).catch((error         ) => {
      log.error('hub 处理失败', { error: (error         ).message, url: req.url });
      if (!res.headersSent) sendJson(res, 500, { error: '内部错误' });
      else res.end();
    });
  });

  async function handle(req                      , res                     )                {
    const url = new URL(req.url ?? '/', 'http://hub.local');
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    if (method === 'GET' && (pathname === '/health' || pathname === '/relay/health')) {
      sendJson(res, 200, {
        ok: true,
        nodeId,
        ...stats(),
      });
      return;
    }

    if (pathname === '/relay/events' && method === 'POST') {
      const body = await readBody(req);
      let parsed         ;
      try {
        parsed = JSON.parse(body.toString('utf8'));
      } catch {
        sendJson(res, 400, { error: 'JSON 解析失败' });
        return;
      }
      const list = Array.isArray(parsed)
        ? (parsed               )
        : ((parsed                            ).events ?? []);
      const result = relay(list);
      sendJson(res, 200, result);
      return;
    }

    if (pathname === '/relay/events' && method === 'GET') {
      const projectId = url.searchParams.get('projectId') ?? '';
      const since = Number(url.searchParams.get('since') ?? '0');
      const limit = Number(url.searchParams.get('limit') ?? '500');
      if (projectId === '') {
        sendJson(res, 400, { error: '缺少 projectId' });
        return;
      }
      const list = eventsOf(projectId, Number.isFinite(since) ? since : 0, Number.isFinite(limit) ? limit : 500);
      sendJson(res, 200, { events: list, maxLamport: maxLamport() });
      return;
    }

    if (pathname === '/relay/stream' && method === 'GET') {
      const projectId = url.searchParams.get('projectId') ?? '';
      if (projectId === '') {
        sendJson(res, 400, { error: '缺少 projectId' });
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      res.write(': connected\n\n');
      const id = ++clientSeq;
      const client            = {
        id,
        projectId,
        memberId: url.searchParams.get('memberId'),
        res,
      };
      clients.set(id, client);
      const timer = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(timer);
          clients.delete(id);
        }
      }, 15_000);
      if (typeof timer.unref === 'function') timer.unref();
      req.on('close', () => {
        clearInterval(timer);
        clients.delete(id);
      });
      log.info('SSE 客户端接入', { projectId, memberId: client.memberId, clients: clients.size });
      return;
    }

    if (pathname === '/relay/blobs' && method === 'GET') {
      const hashes = (url.searchParams.get('hashes') ?? '').split(',').filter(Boolean);
      sendJson(res, 200, { have: hashes.filter((hash) => blobs.has(hash)) });
      return;
    }

    if (pathname.startsWith('/relay/blob/')) {
      const hash = pathname.slice('/relay/blob/'.length);
      if (method === 'GET') {
        const entry = blobs.get(hash);
        if (entry === undefined) {
          sendJson(res, 404, { error: '内容不存在' });
          return;
        }
        res.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-length': entry.data.length,
        });
        res.end(entry.data);
        return;
      }
      if (method === 'POST') {
        const data = await readBody(req);
        rememberBlob(hash, data);
        sendJson(res, 200, { ok: true, size: data.length });
        return;
      }
    }

    if (pathname === '/relay/presence' && method === 'POST') {
      const body = await readBody(req);
      try {
        const row = JSON.parse(body.toString('utf8'))               ;
        if (typeof row.memberId === 'string') {
          presence.set(row.memberId, { ...row, lastSeen: row.lastSeen ?? Date.now() });
        }
        sendJson(res, 200, { ok: true });
      } catch {
        sendJson(res, 400, { error: 'JSON 解析失败' });
      }
      return;
    }

    if (pathname === '/relay/presence' && method === 'GET') {
      const projectId = url.searchParams.get('projectId') ?? '';
      const rows = Array.from(presence.values()).filter((row) => projectId === '' || row.projectId === projectId);
      sendJson(res, 200, { presence: rows });
      return;
    }

    sendJson(res, 404, { error: '未知路径', path: pathname });
  }

  function stats()                                                                                          {
    return {
      events: events.size,
      blobs: blobs.size,
      blobBytes,
      clients: clients.size,
      presence: presence.size,
    };
  }

  const hub      = {
    server,
    url()         {
      const address = server.address()                      ;
      const port = address?.port ?? options.port ?? 7788;
      return `http://127.0.0.1:${port}`;
    },
    async start()                                         {
      await new Promise      ((resolve, reject) => {
        server.once('error', reject);
        server.listen(options.port ?? 7788, host, () => {
          server.removeListener('error', reject);
          resolve();
        });
      });
      const address = server.address()               ;
      log.info('Hub 已启动', { port: address.port, nodeId });
      return { port: address.port, url: hub.url() };
    },
    async stop()                {
      for (const client of clients.values()) {
        try {
          client.res.end();
        } catch {
          // 客户端已断开
        }
        try {
          client.res.socket?.destroy();
        } catch {
          // 套接字已关闭
        }
      }
      clients.clear();
      // 先断开 keep-alive 与残留连接，否则 close 会一直等下去
      server.closeIdleConnections?.();
      server.closeAllConnections?.();
      await new Promise      ((resolve) => {
        let settled = false;
        const done = ()       => {
          if (settled) return;
          settled = true;
          resolve();
        };
        server.close(() => done());
        const timer = setTimeout(done, 2_000);
        if (typeof timer.unref === 'function') timer.unref();
      });
    },
    stats,
    relay,
    eventsOf,
    presenceOf(projectId        )                {
      return Array.from(presence.values()).filter((row) => row.projectId === projectId);
    },
  };

  return hub;
}

/** 静默 hub：测试里用，避免日志噪音。 */
export function createSilentHub(options                          = {})      {
  return createHub({ ...options, log: silentLogger() });
}
