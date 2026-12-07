import type { ChildProcessWithoutNullStreams } from 'child_process';
import { augmentedPath, findExecutable, spawnCli } from '../../platform';
import { McpServerConfig } from '../../types';
import { MCP_PROTOCOL_VERSION, readHttpReply, reconnectDelay, splitLines, stderrTail } from '../../engine/mcpProtocol';

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const CLIENT_INFO = { name: 'orion-personal-assistant', version: '1.0.0' };
const REQUEST_TIMEOUT_MS = 30_000;

/**
 * One local MCP server. It is started on first use and started again when it has exited (a crash,
 * a sleep), with a growing pause between failed starts so a broken command doesn't spin.
 */
class StdioMcpClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private nextId = 1;
  private buffer = '';
  private stderr = '';
  private pending = new Map<number, PendingRpc>();
  private failures = 0;
  private lastFailureAt = 0;
  private disposed = false;

  constructor(private config: McpServerConfig) {}

  /** Starts the server if it isn't running. Safe to call before every request. */
  public connect(): Promise<void> {
    if (this.disposed) return Promise.reject(new Error('MCP server was removed'));
    if (this.ready) return this.ready;
    const wait = reconnectDelay(this.failures) - (Date.now() - this.lastFailureAt);
    if (wait > 0) {
      return Promise.reject(new Error(`${this.config.name} stopped; trying again in ${Math.ceil(wait / 1000)} s${this.stderr ? ` (${stderrTail(this.stderr)})` : ''}`));
    }
    this.ready = this.start().then(
      () => {
        this.failures = 0;
      },
      (err: Error) => {
        // An exit or spawn error may already have counted this failure
        if (this.ready) this.failed();
        throw err;
      }
    );
    return this.ready;
  }

  private failed(): void {
    this.failures += 1;
    this.lastFailureAt = Date.now();
    this.ready = null;
    const proc = this.proc;
    this.proc = null;
    if (proc && proc.exitCode === null) proc.kill();
  }

  private async start(): Promise<void> {
    if (!this.config.command) throw new Error('MCP stdio command is required');
    this.stderr = '';
    this.buffer = '';
    // `npx` and other npm tools are .cmd files on Windows: found and started through the helper
    const command = /[\\/]/.test(this.config.command) ? this.config.command : findExecutable(this.config.command) || this.config.command;
    const proc = spawnCli(command, this.config.args || [], {
      env: { ...process.env, PATH: augmentedPath(), ...(this.config.env || {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
    }) as ChildProcessWithoutNullStreams;
    this.proc = proc;
    // Without this, a missing command (ENOENT) is an unhandled 'error' event and takes the app down
    const spawned = new Promise<void>((resolve, reject) => {
      proc.once('spawn', resolve);
      proc.once('error', (err) => reject(new Error(`Could not start "${this.config.command}": ${err.message}`)));
    });
    proc.on('error', () => this.closed(proc, 'MCP server failed'));
    proc.stdout.setEncoding('utf-8');
    proc.stdout.on('data', (chunk: string) => this.handleChunk(chunk));
    proc.stderr.setEncoding('utf-8');
    proc.stderr.on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-4000);
    });
    proc.stdin.on('error', () => undefined); // EPIPE after the server died; 'exit' handles it
    proc.on('exit', (code) => this.closed(proc, `MCP server exited${code !== null ? ` (code ${code})` : ''}`));
    await spawned;
    await this.request('initialize', { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO });
    this.notify('notifications/initialized', {});
  }

  private closed(proc: ChildProcessWithoutNullStreams, reason: string): void {
    if (this.proc !== proc) return;
    const why = this.stderr ? `${reason}: ${stderrTail(this.stderr)}` : reason;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error(why));
    }
    this.pending.clear();
    this.failed();
  }

  private handleChunk(chunk: string): void {
    const { lines, rest } = splitLines(this.buffer, chunk);
    this.buffer = rest;
    for (const line of lines) {
      let msg: { id?: number; result?: unknown; error?: { message?: string } };
      try {
        msg = JSON.parse(line);
      } catch {
        continue; // log lines some servers print on stdout
      }
      if (typeof msg.id !== 'number' || !this.pending.has(msg.id)) continue;
      const entry = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) entry.reject(new Error(msg.error.message || 'MCP error'));
      else entry.resolve(msg.result);
    }
  }

  private notify(method: string, params: Record<string, unknown>): void {
    this.proc?.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  private request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const proc = this.proc;
    if (!proc) return Promise.reject(new Error('MCP client not connected'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out`));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  /** A request on a running server; started (again) first when it isn't. */
  public async call(method: string, params: Record<string, unknown>): Promise<unknown> {
    await this.connect();
    return this.request(method, params);
  }

  public dispose(): void {
    this.disposed = true;
    const proc = this.proc;
    this.proc = null;
    this.ready = null;
    if (proc) proc.kill();
  }
}

/**
 * One remote MCP server (Streamable HTTP): `initialize` first, then every request carries the
 * session id the server handed out, plus your own headers (an API key, usually).
 */
class HttpMcpClient {
  private session: string | null = null;
  private ready: Promise<void> | null = null;
  private nextId = 1;

  constructor(private config: McpServerConfig) {}

  private async post(body: Record<string, unknown>): Promise<{ text: string; type: string; status: number; session: string | null }> {
    if (!this.config.url) throw new Error('MCP HTTP URL is required');
    const res = await fetch(this.config.url, {
      method: 'POST',
      headers: {
        ...(this.config.headers || {}),
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': MCP_PROTOCOL_VERSION,
        ...(this.session ? { 'Mcp-Session-Id': this.session } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', ...body }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return { text: await res.text(), type: res.headers.get('content-type') || '', status: res.status, session: res.headers.get('mcp-session-id') };
  }

  private async rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.nextId++;
    const res = await this.post({ id, method, params });
    if (res.status === 401 || res.status === 403) throw new Error(`MCP HTTP ${res.status}: the server wants authorization (add a header such as Authorization)`);
    if (res.status === 404 && this.session) {
      const err = new Error('MCP session expired') as Error & { expired?: boolean };
      err.expired = true;
      throw err;
    }
    if (res.status < 200 || res.status >= 300) throw new Error(`MCP HTTP ${res.status}${res.text ? `: ${res.text.slice(0, 160)}` : ''}`);
    if (res.session) this.session = res.session;
    const reply = readHttpReply(res.text, res.type, id);
    if (!reply) throw new Error(`MCP server gave no reply to "${method}"`);
    if (reply.error) throw new Error(reply.error.message || 'MCP HTTP error');
    return reply.result;
  }

  private connect(): Promise<void> {
    this.ready ??= (async () => {
      this.session = null;
      await this.rpc('initialize', { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO });
      await this.post({ method: 'notifications/initialized', params: {} }).catch(() => undefined);
    })().catch((err) => {
      this.ready = null;
      throw err;
    });
    return this.ready;
  }

  public async call(method: string, params: Record<string, unknown>): Promise<unknown> {
    await this.connect();
    try {
      return await this.rpc(method, params);
    } catch (err) {
      if (!(err as { expired?: boolean }).expired) throw err;
      // The server restarted and forgot the session: start a new one once
      this.ready = null;
      await this.connect();
      return this.rpc(method, params);
    }
  }

  public dispose(): void {
    this.ready = null;
    this.session = null;
  }
}

type Client = StdioMcpClient | HttpMcpClient;

/** Settings that, when changed, mean a new connection */
const fingerprint = (s: McpServerConfig) => JSON.stringify([s.transport, s.command, s.args, s.env, s.url, s.headers]);

class McpBridgeManager {
  private clients = new Map<string, { client: Client; key: string }>();

  private clientFor(server: McpServerConfig): Client {
    const key = fingerprint(server);
    const have = this.clients.get(server.id);
    if (have && have.key === key) return have.client;
    have?.client.dispose();
    const client = server.transport === 'http' ? new HttpMcpClient(server) : new StdioMcpClient(server);
    this.clients.set(server.id, { client, key });
    return client;
  }

  public async discoverTools(server: McpServerConfig): Promise<McpServerConfig['tools']> {
    const result = (await this.clientFor(server).call('tools/list', {})) as { tools?: McpServerConfig['tools'] };
    return result?.tools || [];
  }

  public callTool(server: McpServerConfig, toolName: string, args: Record<string, unknown>): Promise<unknown> {
    return this.clientFor(server).call('tools/call', { name: toolName, arguments: args });
  }

  public disconnect(serverId: string): void {
    this.clients.get(serverId)?.client.dispose();
    this.clients.delete(serverId);
  }

  public disposeAll(): void {
    for (const { client } of this.clients.values()) client.dispose();
    this.clients.clear();
  }
}

export const mcpBridge = new McpBridgeManager();
